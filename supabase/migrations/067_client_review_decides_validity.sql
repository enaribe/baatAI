-- =============================================
-- Migration 067 : l'avis du client décide de la validité
-- =============================================
-- Constat : « Approuver » remplissait seulement client_review. Or l'export,
-- les heures validées (my_project_hours, project_hours_stats) et le paiement
-- du locuteur (credit_speaker_on_validation) lisent tous is_valid = true.
-- Avec QC_ENFORCE=false (le QC mesure sans trancher) et la validation par les
-- pairs inopérante, plus rien ne passait jamais à « validé » : export vide,
-- « 0 s validées » pour le locuteur, aucun paiement.
--
-- Règle unique désormais :
--   - le client (propriétaire, gestionnaire ou admin) a donné son avis :
--     c'est lui qui décide — approuvé → is_valid = true, refusé → false ;
--   - sinon, is_valid garde la valeur du QC automatique (ou NULL).
--
-- La migration 059 avait gardé client_review séparé pour qu'un consensus de
-- pairs tardif n'écrase pas l'avis du client. On garde ce principe, mais par
-- l'autre bout : apply_peer_consensus ne touche plus une prise jugée par le
-- client, et le serveur Python ne réécrit plus is_valid dans ce cas.
-- client_review reste la trace de QUI a décidé.
-- =============================================

-- 1. review_recording : 060 + écriture de is_valid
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

  -- Propriétaire, gestionnaire ou admin (060).
  IF NOT public.can_manage_project(v_project_id) THEN
    RETURN jsonb_build_object('error', 'Accès refusé');
  END IF;

  IF p_review = 'rejected' AND v_feedback IS NULL THEN
    RETURN jsonb_build_object('error', 'Un motif est obligatoire pour refuser un enregistrement');
  END IF;

  -- is_valid suit l'avis du client : c'est ce que lisent l'export, les heures
  -- et le paiement (trigger on_recording_validated, déclenché ici).
  UPDATE public.recordings
    SET client_review      = p_review,
        client_feedback    = CASE WHEN p_review = 'rejected' THEN v_feedback ELSE NULL END,
        client_reviewed_at = now(),
        client_reviewed_by = auth.uid(),
        is_valid           = (p_review = 'approved')
    WHERE id = p_recording_id;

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

-- 2. Consensus des pairs : ne touche plus une prise déjà jugée par le client.
CREATE OR REPLACE FUNCTION public.apply_peer_consensus()
RETURNS TRIGGER AS $$
DECLARE
  v_count INT;
  v_votes INT;
BEGIN
  SELECT COUNT(*), SUM(CASE WHEN vote THEN 1 ELSE 0 END)
    INTO v_count, v_votes
    FROM public.peer_validations
    WHERE recording_id = NEW.recording_id;

  IF v_count >= 3 AND (v_votes = v_count OR v_votes = 0) THEN
    UPDATE public.recordings r
    SET is_valid = (v_votes = v_count)
    WHERE r.id = NEW.recording_id
      AND r.client_review IS NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 3. Paiement : une prise n'est créditée qu'une fois.
-- Avec l'avis client, is_valid peut maintenant faire vrai → faux → vrai
-- (approuvé, puis refusé, puis réapprouvé) : sans ce garde-fou, chaque
-- réapprobation créditerait à nouveau le locuteur.
-- Pas de reprise automatique si une prise payée est refusée ensuite : un
-- débit pourrait violer withdrawal_balance_check (036) ; à traiter à la main.
CREATE OR REPLACE FUNCTION public.credit_speaker_on_validation()
RETURNS TRIGGER AS $$
DECLARE
  v_speaker_id UUID;
  v_rate INT;
  v_amount INT;
BEGIN
  IF NEW.is_valid = TRUE AND (OLD.is_valid IS NULL OR OLD.is_valid = FALSE) THEN
    IF EXISTS (
      SELECT 1 FROM public.wallet_transactions wt
      WHERE wt.reference_table = 'recordings'
        AND wt.reference_id = NEW.id
        AND wt.type = 'recording_validated'
    ) THEN
      RETURN NEW;
    END IF;

    SELECT rs.speaker_id, p.rate_per_hour_fcfa
      INTO v_speaker_id, v_rate
      FROM public.recording_sessions rs
      JOIN public.projects p ON p.id = rs.project_id
      WHERE rs.id = NEW.session_id;

    IF v_speaker_id IS NOT NULL
       AND v_rate > 0
       AND NEW.duration_seconds IS NOT NULL
       AND NEW.duration_seconds > 0
    THEN
      v_amount := ROUND((NEW.duration_seconds / 3600.0) * v_rate);
      IF v_amount > 0 THEN
        INSERT INTO public.wallet_transactions (
          speaker_id, amount_fcfa, type, status,
          reference_table, reference_id, description
        ) VALUES (
          v_speaker_id,
          v_amount,
          'recording_validated',
          'confirmed',
          'recordings',
          NEW.id,
          'Recording validé (' || ROUND(NEW.duration_seconds)::text || 's)'
        );
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 4. Rattrapage : les avis déjà donnés prennent effet.
-- Sur un projet rémunéré, les approbations passées créditent maintenant le
-- locuteur (c'est le comportement attendu, qui ne se produisait pas).
UPDATE public.recordings r
   SET is_valid = (r.client_review = 'approved')
 WHERE r.client_review IS NOT NULL
   AND r.is_valid IS DISTINCT FROM (r.client_review = 'approved');
