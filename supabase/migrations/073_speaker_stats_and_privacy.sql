-- =============================================
-- Migration 073 : statistiques réelles des locuteurs et vie privée
-- =============================================
-- 1. total_recordings, total_validated, total_duration_seconds et
--    reliability_score n'étaient jamais calculés : tous les locuteurs
--    affichaient 0 prise et 100 % de fiabilité, et le tri comme le score de
--    compatibilité s'appuyaient sur ces valeurs. Un trigger sur recordings
--    les tient à jour ; l'existant est recalculé en fin de migration.
--      total_recordings       = prises envoyées
--      total_validated        = prises valides (is_valid, même règle que
--                               l'export et le paiement, voir 067)
--      total_duration_seconds = durée des prises valides
--      reliability_score      = valides / prises jugées (is_valid non NULL),
--                               NULL tant qu'aucune prise n'est jugée
-- 2. get_speaker_detail renvoyait la date de naissance à tout client (071
--    l'avait pourtant fermée côté PostgREST) : remplacée par une tranche
--    d'âge. Le compteur de projets partagés ne voyait que les projets dont
--    l'appelant est propriétaire : un gestionnaire lisait toujours 0.
-- =============================================


-- 1. Statistiques -------------------------------

ALTER TABLE public.speaker_profiles ALTER COLUMN reliability_score DROP DEFAULT;

CREATE OR REPLACE FUNCTION public._refresh_speaker_stats(p_speaker_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_speaker_id IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.speaker_profiles sp
  SET total_recordings       = st.n_total,
      total_validated        = st.n_valid,
      total_duration_seconds = st.valid_seconds,
      reliability_score      = CASE WHEN st.n_judged = 0 THEN NULL
                                    ELSE st.n_valid::FLOAT / st.n_judged END
  FROM (
    SELECT
      COUNT(r.id)::INT                                                    AS n_total,
      COUNT(r.id) FILTER (WHERE r.is_valid IS TRUE)::INT                  AS n_valid,
      COUNT(r.id) FILTER (WHERE r.is_valid IS NOT NULL)::INT              AS n_judged,
      COALESCE(SUM(r.duration_seconds) FILTER (WHERE r.is_valid IS TRUE), 0)::FLOAT AS valid_seconds
    FROM public.recording_sessions rs
    JOIN public.recordings r ON r.session_id = rs.id
    WHERE rs.speaker_id = p_speaker_id
  ) st
  WHERE sp.id = p_speaker_id
    AND (sp.total_recordings, sp.total_validated, sp.total_duration_seconds, sp.reliability_score)
        IS DISTINCT FROM (st.n_total, st.n_valid, st.valid_seconds,
                          CASE WHEN st.n_judged = 0 THEN NULL ELSE st.n_valid::FLOAT / st.n_judged END);
END;
$$;

CREATE OR REPLACE FUNCTION public.recordings_refresh_speaker_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM public._refresh_speaker_stats(
      (SELECT rs.speaker_id FROM public.recording_sessions rs WHERE rs.id = OLD.session_id));
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE')
     AND (TG_OP = 'INSERT' OR NEW.session_id IS DISTINCT FROM OLD.session_id) THEN
    PERFORM public._refresh_speaker_stats(
      (SELECT rs.speaker_id FROM public.recording_sessions rs WHERE rs.id = NEW.session_id));
  END IF;
  RETURN NULL;
END;
$$;

-- Fonctions internes : jamais appelées par l'application.
REVOKE EXECUTE ON FUNCTION public._refresh_speaker_stats(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.recordings_refresh_speaker_stats() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS recordings_speaker_stats_ins_del ON public.recordings;
CREATE TRIGGER recordings_speaker_stats_ins_del
  AFTER INSERT OR DELETE ON public.recordings
  FOR EACH ROW EXECUTE FUNCTION public.recordings_refresh_speaker_stats();

-- Le serveur Python met souvent la ligne à jour : on ne recalcule que si
-- une valeur qui compte a changé.
DROP TRIGGER IF EXISTS recordings_speaker_stats_upd ON public.recordings;
CREATE TRIGGER recordings_speaker_stats_upd
  AFTER UPDATE OF is_valid, duration_seconds, session_id ON public.recordings
  FOR EACH ROW
  WHEN (OLD.is_valid IS DISTINCT FROM NEW.is_valid
        OR OLD.duration_seconds IS DISTINCT FROM NEW.duration_seconds
        OR OLD.session_id IS DISTINCT FROM NEW.session_id)
  EXECUTE FUNCTION public.recordings_refresh_speaker_stats();

-- Un nouveau locuteur n'a aucune prise jugée : fiabilité inconnue (NULL),
-- plus 1.0. Reprise de 070, seule la ligne de reliability_score change.
CREATE OR REPLACE FUNCTION public.protect_speaker_profile_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public._is_trusted_caller() OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.reliability_score      := NULL;  -- aucune prise jugée
    NEW.total_recordings       := 0;
    NEW.total_validated        := 0;
    NEW.total_duration_seconds := 0;
    NEW.is_certified           := FALSE;
    NEW.certified_at           := NULL;
    NEW.certified_by           := NULL;
    NEW.wallet_balance_fcfa    := 0;
    NEW.total_earned_fcfa      := 0;
    NEW.total_withdrawn_fcfa   := 0;
    NEW.verification_status    := 'approved';  -- défaut depuis 024
    NEW.deleted_at             := NULL;
    RETURN NEW;
  END IF;

  NEW.id                     := OLD.id;
  NEW.reliability_score      := OLD.reliability_score;
  NEW.total_recordings       := OLD.total_recordings;
  NEW.total_validated        := OLD.total_validated;
  NEW.total_duration_seconds := OLD.total_duration_seconds;
  NEW.is_certified           := OLD.is_certified;
  NEW.certified_at           := OLD.certified_at;
  NEW.certified_by           := OLD.certified_by;
  NEW.wallet_balance_fcfa    := OLD.wallet_balance_fcfa;
  NEW.total_earned_fcfa      := OLD.total_earned_fcfa;
  NEW.total_withdrawn_fcfa   := OLD.total_withdrawn_fcfa;
  NEW.verification_status    := OLD.verification_status;
  NEW.deleted_at             := OLD.deleted_at;
  NEW.created_at             := OLD.created_at;
  RETURN NEW;
END;
$$;

-- Fiabilité inconnue (NULL) classée après les fiabilités mesurées.
CREATE OR REPLACE FUNCTION public.list_speakers(p_search text DEFAULT NULL::text, p_lang text DEFAULT NULL::text, p_gender text DEFAULT NULL::text, p_certified_only boolean DEFAULT false, p_favorites_only boolean DEFAULT false, p_limit integer DEFAULT 60, p_offset integer DEFAULT 0)
 RETURNS TABLE(speaker_id uuid, full_name text, avatar_url text, city text, gender text, languages text[], dialects jsonb, reliability_score double precision, is_certified boolean, total_recordings integer, total_validated integer, is_favorite boolean, sample_storage_path text, sample_duration_seconds double precision, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
BEGIN
  IF NOT public.is_client_or_admin() THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    sp.id AS speaker_id,
    pr.full_name,
    sp.avatar_url,
    sp.city,
    sp.gender,
    sp.languages,
    sp.dialects,
    sp.reliability_score,
    sp.is_certified,
    sp.total_recordings,
    sp.total_validated,
    EXISTS (
      SELECT 1 FROM public.client_favorite_speakers fav
      WHERE fav.client_id = auth.uid() AND fav.speaker_id = sp.id
    ) AS is_favorite,
    sp.sample_storage_path,
    sp.sample_duration_seconds,
    sp.created_at
  FROM public.speaker_profiles sp
  JOIN public.profiles pr ON pr.id = sp.id
  WHERE sp.is_available = TRUE
    AND (p_search IS NULL OR p_search = ''
         OR pr.full_name ILIKE '%' || p_search || '%'
         OR sp.city ILIKE '%' || p_search || '%')
    AND (p_lang IS NULL OR p_lang = '' OR p_lang = ANY(sp.languages))
    AND (p_gender IS NULL OR p_gender = '' OR sp.gender = p_gender)
    AND (p_certified_only IS FALSE OR sp.is_certified = TRUE)
    AND (
      p_favorites_only IS FALSE
      OR EXISTS (
        SELECT 1 FROM public.client_favorite_speakers fav
        WHERE fav.client_id = auth.uid() AND fav.speaker_id = sp.id
      )
    )
  ORDER BY sp.reliability_score DESC NULLS LAST, sp.total_validated DESC, sp.created_at DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$function$;

CREATE OR REPLACE FUNCTION public.match_speakers_for_project(p_project_id uuid, p_search text DEFAULT NULL::text, p_filter_gender text DEFAULT NULL::text, p_filter_certified boolean DEFAULT false)
 RETURNS TABLE(speaker_id uuid, full_name text, avatar_url text, city text, gender text, languages text[], dialects jsonb, reliability_score double precision, is_certified boolean, total_validated integer, match_score integer, invitation_status text, has_active_session boolean, sample_storage_path text, sample_duration_seconds double precision)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
DECLARE
  v_project RECORD;
BEGIN
  IF NOT public.can_manage_project(p_project_id) THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  SELECT
    p.required_languages,
    p.required_dialects,
    p.required_gender,
    p.owner_id
  INTO v_project
  FROM public.projects p
  WHERE p.id = p_project_id;

  IF v_project IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH speakers_filtered AS (
    SELECT
      sp.id,
      pr.full_name,
      sp.avatar_url,
      sp.city,
      sp.gender,
      sp.languages,
      sp.dialects,
      sp.reliability_score,
      sp.is_certified,
      sp.total_validated,
      sp.sample_storage_path,
      sp.sample_duration_seconds
    FROM public.speaker_profiles sp
    JOIN public.profiles pr ON pr.id = sp.id
    WHERE sp.is_available = TRUE
      AND (p_search IS NULL OR p_search = ''
           OR pr.full_name ILIKE '%' || p_search || '%'
           OR sp.city ILIKE '%' || p_search || '%')
      AND (p_filter_gender IS NULL OR p_filter_gender = ''
           OR sp.gender = p_filter_gender)
      AND (p_filter_certified IS FALSE OR sp.is_certified = TRUE)
  ),
  scored AS (
    SELECT
      sf.*,
      CASE
        WHEN v_project.required_languages IS NULL OR cardinality(v_project.required_languages) = 0 THEN 20
        WHEN sf.languages @> v_project.required_languages THEN 40
        WHEN sf.languages && v_project.required_languages THEN 20
        ELSE 0
      END AS lang_score,
      CASE
        WHEN v_project.required_gender IS NULL OR v_project.required_gender = 'any' THEN 10
        WHEN sf.gender = v_project.required_gender THEN 10
        ELSE 0
      END AS gender_score,
      CASE
        WHEN v_project.required_dialects IS NULL OR cardinality(v_project.required_dialects) = 0 THEN 10
        WHEN sf.dialects IS NOT NULL AND sf.dialects != '{}'::jsonb THEN 20
        ELSE 0
      END AS dialect_score,
      -- Sans prise jugée : note neutre (10/20), ni bonus ni pénalité.
      LEAST(20, GREATEST(0, ROUND(COALESCE(sf.reliability_score, 0.5) * 20)::INT)) AS reliability_pts,
      CASE
        WHEN EXISTS (
          SELECT 1 FROM public.recordings r
          JOIN public.recording_sessions rs ON rs.id = r.session_id
          WHERE rs.speaker_id = sf.id
            AND r.is_valid = TRUE
            AND r.uploaded_at >= now() - interval '30 days'
        ) THEN 10
        ELSE 0
      END AS recent_activity_score
    FROM speakers_filtered sf
  )
  SELECT
    s.id AS speaker_id,
    s.full_name,
    s.avatar_url,
    s.city,
    s.gender,
    s.languages,
    s.dialects,
    s.reliability_score,
    s.is_certified,
    s.total_validated,
    (s.lang_score + s.gender_score + s.dialect_score + s.reliability_pts + s.recent_activity_score)::INT AS match_score,
    (
      SELECT pi.status
      FROM public.project_invitations pi
      WHERE pi.project_id = p_project_id AND pi.speaker_id = s.id
      ORDER BY pi.created_at DESC
      LIMIT 1
    ) AS invitation_status,
    EXISTS (
      SELECT 1 FROM public.recording_sessions rs
      WHERE rs.speaker_id = s.id
        AND rs.project_id = p_project_id
        AND rs.status IN ('pending', 'active')
    ) AS has_active_session,
    s.sample_storage_path,
    s.sample_duration_seconds
  FROM scored s
  ORDER BY match_score DESC, s.reliability_score DESC NULLS LAST;
END;
$function$;


-- 2. Fiche locuteur vue par un client ----------

-- Le type de retour change (date_of_birth → age_range) : DROP obligatoire.
DROP FUNCTION IF EXISTS public.get_speaker_detail(UUID);

CREATE FUNCTION public.get_speaker_detail(p_speaker_id UUID)
RETURNS TABLE(
  speaker_id UUID, full_name TEXT, avatar_url TEXT, city TEXT, country TEXT, gender TEXT,
  age_range TEXT, bio TEXT, languages TEXT[], dialects JSONB, reliability_score DOUBLE PRECISION,
  is_certified BOOLEAN, total_recordings INTEGER, total_validated INTEGER,
  total_duration_seconds DOUBLE PRECISION, is_favorite BOOLEAN, shared_projects_count INTEGER,
  sample_storage_path TEXT, sample_duration_seconds DOUBLE PRECISION,
  sample_recorded_at TIMESTAMPTZ, created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.is_client_or_admin() THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    sp.id,
    pr.full_name,
    sp.avatar_url,
    sp.city,
    sp.country,
    sp.gender,
    -- Tranche d'âge seulement : la date de naissance reste privée.
    CASE
      WHEN sp.date_of_birth IS NULL THEN NULL
      WHEN date_part('year', age(sp.date_of_birth)) < 18 THEN 'moins de 18 ans'
      WHEN date_part('year', age(sp.date_of_birth)) < 25 THEN '18-24 ans'
      WHEN date_part('year', age(sp.date_of_birth)) < 35 THEN '25-34 ans'
      WHEN date_part('year', age(sp.date_of_birth)) < 45 THEN '35-44 ans'
      WHEN date_part('year', age(sp.date_of_birth)) < 55 THEN '45-54 ans'
      ELSE '55 ans et plus'
    END,
    sp.bio,
    sp.languages,
    sp.dialects,
    sp.reliability_score,
    sp.is_certified,
    sp.total_recordings,
    sp.total_validated,
    sp.total_duration_seconds,
    EXISTS (
      SELECT 1 FROM public.client_favorite_speakers fav
      WHERE fav.client_id = auth.uid() AND fav.speaker_id = sp.id
    ),
    -- Projets que l'appelant gère (propriétaire, gestionnaire ou admin).
    (
      SELECT COUNT(DISTINCT rs.project_id)::INT
      FROM public.recording_sessions rs
      WHERE rs.speaker_id = sp.id
        AND public.can_manage_project(rs.project_id)
    ),
    sp.sample_storage_path,
    sp.sample_duration_seconds,
    sp.sample_recorded_at,
    sp.created_at
  FROM public.speaker_profiles sp
  JOIN public.profiles pr ON pr.id = sp.id
  WHERE sp.id = p_speaker_id
    AND sp.is_available = TRUE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_speaker_detail(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_speaker_detail(UUID) TO authenticated;


-- 3. Recalcul de l'existant ---------------------

SELECT public._refresh_speaker_stats(sp.id) FROM public.speaker_profiles sp;
-- Locuteurs sans aucune prise jugée : la valeur par défaut 1.0 disparaît.
UPDATE public.speaker_profiles sp
SET reliability_score = NULL
WHERE sp.reliability_score IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.recording_sessions rs
    JOIN public.recordings r ON r.session_id = rs.id
    WHERE rs.speaker_id = sp.id AND r.is_valid IS NOT NULL
  );
