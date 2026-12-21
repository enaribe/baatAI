-- =============================================
-- Migration 075 : projets proposés au locuteur
-- =============================================
-- get_available_projects (070) :
--   - renvoyait le statut d'une invitation refusée, expirée ou annulée ; le
--     front cachant tout projet portant un statut, un projet PUBLIC devenait
--     invisible pour ce locuteur, pour toujours ;
--   - une invitation « pending » expirée restait proposée alors que
--     accept-project la refuse ;
--   - un projet public sans langue exigée était proposé à tous, quelle que
--     soit sa langue (target_language ignorée) ;
--   - un projet sans phrase à lire restait proposé (total des phrases au
--     lieu des phrases restantes) ;
--   - un locuteur déjà inscrit à un projet public n'était pas reconnu
--     (« Commencer » au lieu de « Continuer ») ;
--   - aucun ordre.
--
-- Règles désormais :
--   langues du projet = required_languages, à défaut target_language (même
--   règle que match_speakers_for_project, 074).
--   Proposé si le projet est actif, a encore des phrases à lire (ou si le
--   locuteur y est déjà inscrit) et :
--     - le locuteur y est déjà inscrit (session), ou
--     - il a une invitation acceptée, ou en attente et non expirée, ou
--     - le projet est public, dans une de ses langues, et le genre convient.
--   invitation_status ne vaut que 'pending' (valide) ou 'accepted', sinon NULL.
--   remaining_phrases = phrases sans aucune prise (une phrase n'est lue
--   qu'une fois par projet, voir claim_next_phrases).
-- =============================================

DROP FUNCTION IF EXISTS public.get_available_projects(UUID);

CREATE FUNCTION public.get_available_projects(p_speaker_id UUID)
RETURNS TABLE(
  project_id UUID, project_name TEXT, language_label TEXT, target_language TEXT,
  usage_type TEXT, rate_per_hour_fcfa INTEGER, is_public BOOLEAN,
  phrase_count BIGINT, funding_source TEXT, invitation_status TEXT,
  remaining_phrases BIGINT, session_id UUID, my_recordings INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF p_speaker_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH me AS (
    SELECT sp.languages, sp.gender
    FROM public.speaker_profiles sp
    WHERE sp.id = p_speaker_id
  ),
  base AS (
    SELECT
      p.id, p.name, p.language_label, p.target_language, p.usage_type,
      p.rate_per_hour_fcfa, p.is_public, p.funding_source,
      CASE WHEN COALESCE(cardinality(p.required_languages), 0) > 0
           THEN p.required_languages ELSE ARRAY[p.target_language] END AS langs,
      NULLIF(p.required_gender, 'any') AS req_gender,
      (
        SELECT pi.status
        FROM public.project_invitations pi
        WHERE pi.project_id = p.id
          AND pi.speaker_id = p_speaker_id
          AND (pi.status = 'accepted'
               OR (pi.status = 'pending' AND (pi.expires_at IS NULL OR pi.expires_at > now())))
        ORDER BY pi.created_at DESC
        LIMIT 1
      ) AS inv,
      (
        SELECT rs.id
        FROM public.recording_sessions rs
        WHERE rs.project_id = p.id AND rs.speaker_id = p_speaker_id
        ORDER BY rs.created_at DESC
        LIMIT 1
      ) AS sess
    FROM public.projects p
    WHERE p.status = 'active'
  ),
  visible AS (
    SELECT b.*
    FROM base b, me
    WHERE b.sess IS NOT NULL
       OR b.inv IS NOT NULL
       OR (b.is_public
           AND me.languages && b.langs
           AND (b.req_gender IS NULL OR b.req_gender = me.gender))
  ),
  counted AS (
    SELECT
      v.*,
      (SELECT COUNT(*) FROM public.phrases ph WHERE ph.project_id = v.id) AS n_total,
      (SELECT COUNT(*) FROM public.phrases ph
        WHERE ph.project_id = v.id
          AND NOT EXISTS (SELECT 1 FROM public.recordings r
                          WHERE r.project_id = v.id AND r.phrase_id = ph.id)) AS n_left,
      (SELECT COUNT(*)::INT FROM public.recordings r
        JOIN public.recording_sessions rs ON rs.id = r.session_id
        WHERE r.project_id = v.id AND rs.speaker_id = p_speaker_id) AS n_mine
    FROM visible v
  )
  SELECT
    c.id, c.name, c.language_label, c.target_language, c.usage_type,
    c.rate_per_hour_fcfa, c.is_public, c.n_total, c.funding_source, c.inv,
    c.n_left, c.sess, c.n_mine
  FROM counted c
  WHERE c.n_left > 0 OR c.sess IS NOT NULL
  -- COALESCE : sans lui, un statut NULL donnerait NULL, classé en tête en DESC.
  ORDER BY
    COALESCE(c.sess IS NOT NULL OR c.inv = 'accepted', FALSE) DESC,
    COALESCE(c.inv = 'pending', FALSE) DESC,
    c.rate_per_hour_fcfa DESC NULLS LAST,
    c.n_left DESC,
    c.name;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_available_projects(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_available_projects(UUID) TO authenticated;
