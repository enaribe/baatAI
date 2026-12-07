-- Alignement texte ↔ audio (MMS_FA) calculé par le serveur Python quand
-- ALIGNMENT_ENABLED=true : la prise dit-elle bien la phrase attendue ?
-- Écrit uniquement par le service_role (recordings n'a pas de policy
-- d'écriture). NULL = non mesuré (alignement désactivé ou impossible).

ALTER TABLE public.recordings
  ADD COLUMN IF NOT EXISTS alignment_gap DOUBLE PRECISION
    CHECK (alignment_gap IS NULL OR alignment_gap >= 0);

COMMENT ON COLUMN public.recordings.alignment_gap IS
  'Écart d''alignement MMS_FA par trame : 0 = l''audio dit exactement la phrase. Premiers essais wolof : correct < 0,2, autre phrase ou phrase coupée > 0,45.';
