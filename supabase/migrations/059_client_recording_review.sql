-- 059_client_recording_review.sql
--
-- Permet au CLIENT (owner du projet) d'écouter un enregistrement, de le valider
-- ou de le refuser avec un motif écrit. Le motif remonte au locuteur via une
-- notification, et la phrase redevient enregistrable pour qu'il la refasse.
--
-- POURQUOI DE NOUVELLES COLONNES PLUTÔT QUE `is_valid`
-- `is_valid` est déjà écrit par deux acteurs :
--   1. le serveur Python (QC automatique : SNR, clipping, silence) ;
--   2. le consensus des pairs (migration 019), dont le trigger
--      apply_peer_consensus fait un UPDATE inconditionnel de is_valid dès que
--      3 votes unanimes tombent.
-- Réutiliser is_valid pour l'avis du client ferait donc écraser silencieusement
-- sa décision par trois votes de pairs arrivés après. La revue client est un
-- troisième axe, indépendant : elle a ses propres colonnes.

-- 1. Colonnes de revue client
ALTER TABLE public.recordings
  ADD COLUMN IF NOT EXISTS client_review TEXT
    CHECK (client_review IN ('approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS client_feedback TEXT,
  ADD COLUMN IF NOT EXISTS client_reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS client_reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.recordings.client_review IS
  'Avis du client owner du projet : NULL = pas encore écouté, approved, rejected. Indépendant de is_valid (QC auto + consensus pairs).';
COMMENT ON COLUMN public.recordings.client_feedback IS
  'Motif écrit du refus, transmis au locuteur pour qu''il sache quoi corriger. Obligatoire quand client_review = rejected.';

-- Les listes client filtrent « à refaire » et « non revus » sur ces colonnes.
CREATE INDEX IF NOT EXISTS idx_recordings_client_review
  ON public.recordings (project_id, client_review);

-- 2. RPC de revue.
--    recordings n'a aucune policy UPDATE (seulement SELECT : migrations 002 et
--    018), donc l'écriture passe obligatoirement par une fonction SECURITY
--    DEFINER qui vérifie elle-même l'appartenance — même contrat que
--    retry_recording / delete_recording (migration 040).
CREATE OR REPLACE FUNCTION public.review_recording(
  p_recording_id UUID,
  p_review TEXT,
  p_feedback TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_owner_id     UUID;
  v_project_id   UUID;
  v_project_name TEXT;
  v_speaker_id   UUID;
  v_phrase_id    UUID;
  v_feedback     TEXT;
BEGIN
  IF p_review NOT IN ('approved', 'rejected') THEN
    RETURN jsonb_build_object('error', 'Avis invalide');
  END IF;

  -- Trim ici : un feedback fait uniquement d'espaces ne doit pas passer le
  -- contrôle « non vide » plus bas.
  v_feedback := NULLIF(btrim(COALESCE(p_feedback, '')), '');

  SELECT pr.owner_id, r.project_id, pr.name, rs.speaker_id, r.phrase_id
    INTO v_owner_id, v_project_id, v_project_name, v_speaker_id, v_phrase_id
    FROM public.recordings r
    JOIN public.projects pr ON pr.id = r.project_id
    LEFT JOIN public.recording_sessions rs ON rs.id = r.session_id
    WHERE r.id = p_recording_id;

  IF v_owner_id IS NULL THEN
    RETURN jsonb_build_object('error', 'Enregistrement introuvable');
  END IF;

  -- Seul le propriétaire du projet juge ses propres enregistrements.
  IF v_owner_id <> auth.uid() AND NOT public.is_admin() THEN
    RETURN jsonb_build_object('error', 'Accès refusé');
  END IF;

  -- Un refus sans motif est inexploitable : le locuteur ne saurait pas quoi
  -- corriger et referait la même erreur.
  IF p_review = 'rejected' AND v_feedback IS NULL THEN
    RETURN jsonb_build_object('error', 'Un motif est obligatoire pour refuser un enregistrement');
  END IF;

  UPDATE public.recordings
    SET client_review      = p_review,
        client_feedback    = CASE WHEN p_review = 'rejected' THEN v_feedback ELSE NULL END,
        client_reviewed_at = now(),
        client_reviewed_by = auth.uid()
    WHERE id = p_recording_id;

  -- Notification au locuteur : type déjà déclaré côté front
  -- (NotificationType.recording_rejected) mais jamais émis jusqu'ici.
  -- Les sessions anonymes (/record/:token) n'ont pas de speaker_id : pas de
  -- destinataire, donc pas de notification.
  IF p_review = 'rejected' AND v_speaker_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, type, payload)
    VALUES (
      v_speaker_id,
      'recording_rejected',
      jsonb_build_object(
        'recording_id', p_recording_id,
        'project_id',   v_project_id,
        'project_name', v_project_name,
        'phrase_id',    v_phrase_id,
        'feedback',     v_feedback,
        'source',       'client'
      )
    );
  END IF;

  RETURN jsonb_build_object('success', true, 'client_review', p_review);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

GRANT EXECUTE ON FUNCTION public.review_recording(UUID, TEXT, TEXT) TO authenticated;

COMMENT ON FUNCTION public.review_recording(UUID, TEXT, TEXT) IS
  'Revue d''un enregistrement par le client owner du projet. Un refus exige un motif, qui est notifié au locuteur. N''écrit jamais is_valid : le QC automatique et le consensus des pairs restent seuls maîtres de cette colonne.';
