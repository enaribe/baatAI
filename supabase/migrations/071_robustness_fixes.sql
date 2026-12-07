-- =============================================
-- Migration 071 : correctifs de robustesse (lot 2)
-- =============================================
-- 1. delete_recording ne pouvait pas marcher (DELETE direct dans
--    storage.objects interdit) : remplacée par l'Edge Function delete-recording.
-- 2. Une invitation refusée / expirée / annulée peut être rouverte
--    (_shared/invitations.ts) : le locuteur doit alors être notifié.
-- 3. Supprimer un projet échouait sur la clé étrangère de recordings, avec
--    une erreur SQL brute. RPC delete_project : refus explicite si le projet
--    contient des enregistrements (on archive), suppression sinon.
-- 4. Les clients lisaient toutes les colonnes de speaker_profiles :
--    téléphone, date de naissance, solde. Droits par colonne ; le locuteur lit
--    son profil complet par my_speaker_profile().
-- =============================================


-- 1. -------------------------------------------
DROP FUNCTION IF EXISTS public.delete_recording(UUID);


-- 2. -------------------------------------------
-- notify_invitation_created ne lit que NEW : réutilisable tel quel.
DROP TRIGGER IF EXISTS invitation_notify_reopened ON public.project_invitations;
CREATE TRIGGER invitation_notify_reopened
  AFTER UPDATE OF status ON public.project_invitations
  FOR EACH ROW
  WHEN (NEW.status = 'pending' AND OLD.status IS DISTINCT FROM 'pending')
  EXECUTE FUNCTION public.notify_invitation_created();


-- 3. -------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_project(p_project_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_owner_id   UUID;
  v_recordings INT;
BEGIN
  SELECT p.owner_id INTO v_owner_id
    FROM public.projects p
    WHERE p.id = p_project_id
    FOR UPDATE;

  IF v_owner_id IS NULL THEN
    RETURN jsonb_build_object('error', 'Projet introuvable');
  END IF;

  -- Propriétaire ou admin : pas les gestionnaires (règle de la migration 060).
  IF v_owner_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RETURN jsonb_build_object('error', 'Seul le propriétaire du projet peut le supprimer');
  END IF;

  -- Des voix enregistrées (parfois payées) ne disparaissent pas d'un clic :
  -- on archive. Les fichiers resteraient de toute façon dans le stockage.
  SELECT COUNT(*) INTO v_recordings
    FROM public.recordings r
    WHERE r.project_id = p_project_id;

  IF v_recordings > 0 THEN
    RETURN jsonb_build_object(
      'error', 'has_recordings',
      'recordings', v_recordings
    );
  END IF;

  -- Sans enregistrement, un export ne contient rien : on retire les lignes.
  DELETE FROM public.exports e WHERE e.project_id = p_project_id;
  DELETE FROM public.projects p WHERE p.id = p_project_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_project(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_project(UUID) TO authenticated, service_role;


-- 4. -------------------------------------------
-- La RLS filtre les lignes, pas les colonnes : la policy « Authenticated
-- users browse speakers » laissait un client lire phone, date_of_birth et les
-- montants du portefeuille de tous les locuteurs. On retire ces colonnes du
-- droit SELECT ; les fonctions SECURITY DEFINER et le service_role ne sont
-- pas concernés.
REVOKE SELECT ON public.speaker_profiles FROM anon, authenticated;
GRANT SELECT (
  id, avatar_url, bio, gender, city, country, languages, dialects,
  reliability_score, total_recordings, total_validated, total_duration_seconds,
  is_certified, certified_at, certified_by, is_available, verification_status,
  created_at, updated_at, deleted_at,
  sample_storage_path, sample_duration_seconds, sample_recorded_at
) ON public.speaker_profiles TO authenticated;

-- Le locuteur lit sa propre ligne en entier (téléphone, solde…).
CREATE OR REPLACE FUNCTION public.my_speaker_profile()
RETURNS SETOF public.speaker_profiles
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT sp.* FROM public.speaker_profiles sp WHERE sp.id = auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.my_speaker_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_speaker_profile() TO authenticated, service_role;
