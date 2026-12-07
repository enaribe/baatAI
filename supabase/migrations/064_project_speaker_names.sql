-- =============================================
-- Daandé — Migration 064 : noms des locuteurs d'un projet, pour son équipe
-- =============================================
-- Un client ne lit que son propre `profiles` (002). Les hooks recrutement
-- (use-project-invitations, use-project-team) joignaient profiles!inner :
-- le nom revenait NULL, la jointure interne écartait la ligne, et les onglets
-- Invitations / Équipe restaient vides sans erreur.
--
-- Cette fonction rend le nom des seuls locuteurs liés au projet (invités ou
-- ayant une session), et seulement à qui peut gérer ce projet
-- (propriétaire, gestionnaire 060, admin).
-- =============================================

CREATE OR REPLACE FUNCTION public.project_speaker_names(p_project_id UUID)
RETURNS TABLE (speaker_id UUID, full_name TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.can_manage_project(p_project_id) THEN
    RAISE EXCEPTION 'Accès refusé à ce projet' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT pr.id, pr.full_name
    FROM public.profiles pr
   WHERE pr.id IN (
           SELECT pi.speaker_id FROM public.project_invitations pi WHERE pi.project_id = p_project_id
           UNION
           SELECT rs.speaker_id FROM public.recording_sessions rs
            WHERE rs.project_id = p_project_id AND rs.speaker_id IS NOT NULL
         );
END;
$$;

REVOKE ALL ON FUNCTION public.project_speaker_names(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_speaker_names(UUID) TO authenticated;
