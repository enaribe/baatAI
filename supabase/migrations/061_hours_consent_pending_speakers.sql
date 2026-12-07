-- 061_hours_consent_pending_speakers.sql
--
-- Trois briques pour le projet BAAT (et tout projet géré par des partenaires) :
--   1. Suivi des heures enregistrées / validées, par projet et par locuteur.
--   2. Consentement par projet (ex. publication en licence ouverte), avec la
--      copie du texte accepté comme preuve.
--   3. Ajout de locuteurs par email : ceux qui n'ont pas encore de compte sont
--      mis en attente et reçoivent l'invitation automatiquement à l'inscription.
--
-- Dépend de 060 (can_manage_project). Toutes les fonctions renvoient du JSONB :
-- pas de RETURNS TABLE, donc pas de piège d'ambiguïté de colonnes (cf. 058).

-- =====================================================================
-- 1. Heures
-- =====================================================================
-- Règle unique, alignée sur l'export (serveur Python, export_data.py) :
--   enregistré = traité (processing_status = 'completed')
--   validé     = enregistré ET is_valid = TRUE ET client_review <> 'rejected'
-- Région = premier dialecte déclaré pour la langue du projet.

CREATE OR REPLACE FUNCTION public.project_hours_stats(p_project_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lang TEXT;
BEGIN
  IF NOT public.can_manage_project(p_project_id) THEN
    RETURN jsonb_build_object('error', 'Accès refusé');
  END IF;

  SELECT p.target_language INTO v_lang FROM public.projects p WHERE p.id = p_project_id;

  RETURN (
    WITH rec AS (
      SELECT
        rs.speaker_id,
        COALESCE(r.duration_seconds, 0) AS secs,
        (r.is_valid IS TRUE AND COALESCE(r.client_review, '') <> 'rejected') AS validated
      FROM public.recordings r
      JOIN public.recording_sessions rs ON rs.id = r.session_id
      WHERE r.project_id = p_project_id
        AND r.processing_status = 'completed'
    ),
    per_speaker AS (
      SELECT
        rec.speaker_id,
        SUM(rec.secs)                                   AS recorded_seconds,
        SUM(rec.secs) FILTER (WHERE rec.validated)      AS validated_seconds,
        COUNT(*)                                        AS recordings,
        COUNT(*) FILTER (WHERE rec.validated)           AS validated_recordings
      FROM rec
      GROUP BY rec.speaker_id
    ),
    enriched AS (
      SELECT
        ps.*,
        COALESCE(pr.full_name, 'Locuteur anonyme')               AS full_name,
        COALESCE(sp.gender, 'unknown')                           AS gender,
        COALESCE(sp.dialects -> v_lang ->> 0, 'Non renseignée')  AS region
      FROM per_speaker ps
      LEFT JOIN public.speaker_profiles sp ON sp.id = ps.speaker_id
      LEFT JOIN public.profiles pr         ON pr.id = ps.speaker_id
    )
    SELECT jsonb_build_object(
      'totals', jsonb_build_object(
        'recorded_seconds',     COALESCE((SELECT SUM(e.recorded_seconds) FROM enriched e), 0),
        'validated_seconds',    COALESCE((SELECT SUM(e.validated_seconds) FROM enriched e), 0),
        'recordings',           COALESCE((SELECT SUM(e.recordings) FROM enriched e), 0),
        'validated_recordings', COALESCE((SELECT SUM(e.validated_recordings) FROM enriched e), 0),
        'speakers',             (SELECT COUNT(*) FROM enriched e WHERE e.speaker_id IS NOT NULL)
      ),
      'by_speaker', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
                 'speaker_id',        e.speaker_id,
                 'full_name',         e.full_name,
                 'gender',            e.gender,
                 'region',            e.region,
                 'recorded_seconds',  e.recorded_seconds,
                 'validated_seconds', COALESCE(e.validated_seconds, 0),
                 'recordings',        e.recordings
               ) ORDER BY e.recorded_seconds DESC)
          FROM enriched e
      ), '[]'::jsonb),
      'by_gender', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
                 'gender', g.gender, 'speakers', g.speakers,
                 'recorded_seconds', g.recorded_seconds, 'validated_seconds', g.validated_seconds))
          FROM (
            SELECT e.gender, COUNT(*) AS speakers,
                   SUM(e.recorded_seconds) AS recorded_seconds,
                   COALESCE(SUM(e.validated_seconds), 0) AS validated_seconds
              FROM enriched e GROUP BY e.gender
          ) g
      ), '[]'::jsonb),
      'by_region', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
                 'region', g.region, 'speakers', g.speakers,
                 'recorded_seconds', g.recorded_seconds, 'validated_seconds', g.validated_seconds)
                 ORDER BY g.validated_seconds DESC)
          FROM (
            SELECT e.region, COUNT(*) AS speakers,
                   SUM(e.recorded_seconds) AS recorded_seconds,
                   COALESCE(SUM(e.validated_seconds), 0) AS validated_seconds
              FROM enriched e GROUP BY e.region
          ) g
      ), '[]'::jsonb)
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.project_hours_stats(UUID) TO authenticated;

-- Heures du locuteur connecté, par projet.
CREATE OR REPLACE FUNCTION public.my_project_hours()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'project_id',        x.project_id,
           'project_name',      x.project_name,
           'recorded_seconds',  x.recorded_seconds,
           'validated_seconds', x.validated_seconds,
           'recordings',        x.recordings
         ) ORDER BY x.recorded_seconds DESC), '[]'::jsonb)
    FROM (
      SELECT
        r.project_id,
        p.name AS project_name,
        SUM(COALESCE(r.duration_seconds, 0)) AS recorded_seconds,
        COALESCE(SUM(COALESCE(r.duration_seconds, 0)) FILTER (
          WHERE r.is_valid IS TRUE AND COALESCE(r.client_review, '') <> 'rejected'), 0) AS validated_seconds,
        COUNT(*) AS recordings
      FROM public.recordings r
      JOIN public.recording_sessions rs ON rs.id = r.session_id
      JOIN public.projects p ON p.id = r.project_id
      WHERE rs.speaker_id = auth.uid()
        AND r.processing_status = 'completed'
      GROUP BY r.project_id, p.name
    ) x;
$$;

GRANT EXECUTE ON FUNCTION public.my_project_hours() TO authenticated;

-- =====================================================================
-- 2. Consentement par projet
-- =====================================================================
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS consent_required BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS consent_text TEXT
    CHECK (consent_text IS NULL OR char_length(consent_text) <= 4000);

COMMENT ON COLUMN public.projects.consent_required IS
  'Si vrai, un locuteur doit accepter consent_text avant que submit-recording accepte ses enregistrements.';

CREATE TABLE IF NOT EXISTS public.project_consents (
  project_id    UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  speaker_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- Copie du texte accepté : preuve opposable même si le texte du projet change.
  accepted_text TEXT NOT NULL,
  accepted_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, speaker_id)
);

ALTER TABLE public.project_consents ENABLE ROW LEVEL SECURITY;

-- Droits explicites : les projets Supabase récents n'accordent plus SELECT/INSERT/
-- UPDATE/DELETE par défaut aux rôles de l'API. La RLS filtre ensuite les lignes.
GRANT SELECT ON public.project_consents TO authenticated;
GRANT ALL ON public.project_consents TO service_role;

DROP POLICY IF EXISTS project_consents_select ON public.project_consents;
CREATE POLICY project_consents_select ON public.project_consents
  FOR SELECT TO authenticated
  USING (speaker_id = auth.uid() OR public.can_manage_project(project_id));
-- Pas d'écriture directe : give_project_consent fixe la date et copie le texte.

CREATE OR REPLACE FUNCTION public.give_project_consent(p_project_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_text TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.speaker_profiles sp WHERE sp.id = auth.uid()) THEN
    RETURN jsonb_build_object('error', 'Réservé aux locuteurs');
  END IF;

  -- Le locuteur doit être invité au projet (ou y avoir une session).
  IF NOT (
    public.has_invitation_for_project(p_project_id)
    OR EXISTS (SELECT 1 FROM public.recording_sessions rs
                WHERE rs.project_id = p_project_id AND rs.speaker_id = auth.uid())
  ) THEN
    RETURN jsonb_build_object('error', 'Vous ne participez pas à ce projet');
  END IF;

  SELECT p.consent_text INTO v_text FROM public.projects p WHERE p.id = p_project_id;
  IF v_text IS NULL OR btrim(v_text) = '' THEN
    RETURN jsonb_build_object('error', 'Ce projet ne demande pas de consentement');
  END IF;

  INSERT INTO public.project_consents (project_id, speaker_id, accepted_text)
  VALUES (p_project_id, auth.uid(), v_text)
  ON CONFLICT (project_id, speaker_id)
    DO UPDATE SET accepted_text = EXCLUDED.accepted_text, accepted_at = now();

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.give_project_consent(UUID) TO authenticated;

-- =====================================================================
-- 3. Locuteurs ajoutés par email, en attente d'inscription
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.project_pending_speakers (
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  email      TEXT NOT NULL CHECK (email = lower(btrim(email)) AND email LIKE '%@%'),
  added_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, email)
);

CREATE INDEX IF NOT EXISTS idx_pending_speakers_email ON public.project_pending_speakers (email);

ALTER TABLE public.project_pending_speakers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, DELETE ON public.project_pending_speakers TO authenticated;
GRANT ALL ON public.project_pending_speakers TO service_role;

DROP POLICY IF EXISTS pending_speakers_select ON public.project_pending_speakers;
CREATE POLICY pending_speakers_select ON public.project_pending_speakers
  FOR SELECT TO authenticated USING (public.can_manage_project(project_id));
DROP POLICY IF EXISTS pending_speakers_delete ON public.project_pending_speakers;
CREATE POLICY pending_speakers_delete ON public.project_pending_speakers
  FOR DELETE TO authenticated USING (public.can_manage_project(project_id));
-- Insertion : Edge Function add-project-speakers (service_role), après contrôle d'accès.

-- À la création du profil locuteur, les ajouts en attente deviennent des
-- invitations (le trigger 022 envoie alors la notification habituelle).
CREATE OR REPLACE FUNCTION public.convert_pending_speaker_invitations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email TEXT;
BEGIN
  SELECT lower(u.email) INTO v_email FROM auth.users u WHERE u.id = NEW.id;
  IF v_email IS NULL THEN
    RETURN NEW;
  END IF;

  -- Ne jamais bloquer l'inscription : en cas d'échec, l'ajout reste en attente
  -- (visible par le gestionnaire, qui peut inviter à la main) et on journalise.
  BEGIN
    INSERT INTO public.project_invitations (project_id, speaker_id, invited_by, status)
    SELECT pps.project_id, NEW.id, pps.added_by, 'pending'
      FROM public.project_pending_speakers pps
      WHERE pps.email = v_email
    ON CONFLICT (project_id, speaker_id) DO NOTHING;

    DELETE FROM public.project_pending_speakers pps WHERE pps.email = v_email;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'convert_pending_speaker_invitations(%) : %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_convert_pending_speakers ON public.speaker_profiles;
CREATE TRIGGER trg_convert_pending_speakers
  AFTER INSERT ON public.speaker_profiles
  FOR EACH ROW EXECUTE FUNCTION public.convert_pending_speaker_invitations();
