-- =============================================
-- Migration 074 : score de suggestion des locuteurs
-- =============================================
-- L'ancien score (070) ne disait presque rien :
--   - aucun locuteur n'était écarté : un locuteur pulaar sortait à ~50/100
--     pour un projet wolof ;
--   - 20 points « dialecte » pour tout locuteur ayant déclaré un dialecte,
--     sans vérifier lequel ;
--   - 20 points de fiabilité pour tous (statistiques jamais calculées avant
--     073) ;
--   - rien sur la qualité réelle des prises.
--
-- Désormais :
--   Filtres (le locuteur n'apparaît pas s'il ne les remplit pas), alignés sur
--   ce que voit le locuteur dans get_available_projects :
--     - parle au moins une langue du projet (required_languages, à défaut
--       target_language) ;
--     - genre exigé par le projet, s'il y en a un.
--   Score sur 100 :
--     langues     20  toutes les langues du projet, 10 sinon
--     dialecte    15  dialecte demandé déclaré ; 15 si le projet n'en exige
--                     pas, 0 s'il en exige un autre
--     acceptation 25  part des prises jugées validées, lissée vers 50 % tant
--                     qu'il y a peu de prises : (validées + 1) / (jugées + 2)
--     voix        20  note DNSMOS moyenne (1 → 0 pt, 4 et plus → 20) ;
--                     10 sans mesure. Seuils non calibrés sur nos langues :
--                     poids volontairement limité.
--     échantillon 10  échantillon de voix publié
--     activité    10  une prise envoyée ces 30 derniers jours
--   Le détail est renvoyé pour que l'écran dise pourquoi le locuteur est
--   suggéré, plutôt qu'un chiffre seul.
-- =============================================

-- Le type de retour change : DROP obligatoire.
DROP FUNCTION IF EXISTS public.match_speakers_for_project(UUID, TEXT, TEXT, BOOLEAN);

CREATE FUNCTION public.match_speakers_for_project(
  p_project_id UUID,
  p_search TEXT DEFAULT NULL,
  p_filter_gender TEXT DEFAULT NULL,
  p_filter_certified BOOLEAN DEFAULT FALSE
)
RETURNS TABLE(
  speaker_id UUID, full_name TEXT, avatar_url TEXT, city TEXT, gender TEXT,
  languages TEXT[], dialects JSONB, reliability_score DOUBLE PRECISION,
  is_certified BOOLEAN, total_validated INTEGER, match_score INTEGER,
  invitation_status TEXT, has_active_session BOOLEAN,
  sample_storage_path TEXT, sample_duration_seconds DOUBLE PRECISION,
  speaks_all_languages BOOLEAN, dialect_match BOOLEAN,
  judged_count INTEGER, accepted_count INTEGER,
  avg_mos DOUBLE PRECISION, recently_active BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_langs    TEXT[];
  v_gender   TEXT;
  v_dialects TEXT[];
  v_search   TEXT;
BEGIN
  IF NOT public.can_manage_project(p_project_id) THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;

  SELECT
    CASE WHEN COALESCE(cardinality(p.required_languages), 0) > 0
         THEN p.required_languages ELSE ARRAY[p.target_language] END,
    NULLIF(p.required_gender, 'any'),
    COALESCE(p.required_dialects, '{}')
  INTO v_langs, v_gender, v_dialects
  FROM public.projects p
  WHERE p.id = p_project_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- La recherche est un texte, pas un motif : % et _ sont échappés.
  v_search := NULLIF(btrim(COALESCE(p_search, '')), '');
  IF v_search IS NOT NULL THEN
    v_search := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  RETURN QUERY
  WITH cand AS (
    SELECT sp.id, pr.full_name, sp.avatar_url, sp.city, sp.gender, sp.languages,
           sp.dialects, sp.reliability_score, sp.is_certified, sp.total_validated,
           sp.sample_storage_path, sp.sample_duration_seconds
    FROM public.speaker_profiles sp
    JOIN public.profiles pr ON pr.id = sp.id
    WHERE sp.is_available = TRUE
      AND sp.languages && v_langs
      AND (v_gender IS NULL OR sp.gender = v_gender)
      AND (v_search IS NULL OR pr.full_name ILIKE v_search OR sp.city ILIKE v_search)
      AND (NULLIF(p_filter_gender, '') IS NULL OR sp.gender = p_filter_gender)
      AND (p_filter_certified IS NOT TRUE OR sp.is_certified = TRUE)
  ),
  quality AS (
    SELECT rs.speaker_id AS sid,
           COUNT(r.id) FILTER (WHERE r.is_valid IS TRUE)::INT     AS n_valid,
           COUNT(r.id) FILTER (WHERE r.is_valid IS NOT NULL)::INT AS n_judged,
           AVG(r.mos_overall)                                     AS mos,
           COALESCE(BOOL_OR(r.uploaded_at >= now() - interval '30 days'), FALSE) AS recent
    FROM public.recording_sessions rs
    JOIN public.recordings r ON r.session_id = rs.id
    WHERE rs.speaker_id IN (SELECT c.id FROM cand c)
    GROUP BY rs.speaker_id
  ),
  scored AS (
    SELECT c.*,
           COALESCE(q.n_valid, 0)  AS n_valid,
           COALESCE(q.n_judged, 0) AS n_judged,
           q.mos,
           COALESCE(q.recent, FALSE) AS recent,
           (c.languages @> v_langs) AS all_langs,
           CASE
             WHEN cardinality(v_dialects) = 0 THEN NULL
             WHEN jsonb_typeof(c.dialects) <> 'object' THEN FALSE
             ELSE EXISTS (
               SELECT 1
               FROM jsonb_each(c.dialects) d
               CROSS JOIN LATERAL jsonb_array_elements_text(
                 CASE WHEN jsonb_typeof(d.value) = 'array' THEN d.value ELSE '[]'::jsonb END) x
               WHERE lower(x) IN (SELECT lower(rd) FROM unnest(v_dialects) rd)
             )
           END AS dial
    FROM cand c
    LEFT JOIN quality q ON q.sid = c.id
  )
  SELECT
    s.id,
    s.full_name,
    s.avatar_url,
    s.city,
    s.gender,
    s.languages,
    s.dialects,
    s.reliability_score,
    s.is_certified,
    s.total_validated,
    (
      CASE WHEN s.all_langs THEN 20 ELSE 10 END
      + CASE WHEN s.dial IS FALSE THEN 0 ELSE 15 END
      + ROUND(25.0 * (s.n_valid + 1) / (s.n_judged + 2))::INT
      + CASE WHEN s.mos IS NULL THEN 10
             ELSE LEAST(20, GREATEST(0, ROUND((s.mos - 1) / 3 * 20)))::INT END
      + CASE WHEN s.sample_storage_path IS NOT NULL THEN 10 ELSE 0 END
      + CASE WHEN s.recent THEN 10 ELSE 0 END
    )::INT,
    (
      SELECT pi.status
      FROM public.project_invitations pi
      WHERE pi.project_id = p_project_id AND pi.speaker_id = s.id
      ORDER BY pi.created_at DESC
      LIMIT 1
    ),
    EXISTS (
      SELECT 1 FROM public.recording_sessions rs
      WHERE rs.speaker_id = s.id
        AND rs.project_id = p_project_id
        AND rs.status IN ('pending', 'active')
    ),
    s.sample_storage_path,
    s.sample_duration_seconds,
    s.all_langs,
    s.dial,
    s.n_judged,
    s.n_valid,
    s.mos,
    s.recent
  FROM scored s
  ORDER BY 11 DESC, s.n_judged DESC, s.full_name;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.match_speakers_for_project(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_speakers_for_project(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;
