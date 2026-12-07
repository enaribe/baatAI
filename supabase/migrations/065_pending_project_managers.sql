-- =============================================
-- Daandé — Migration 065 : inviter un gestionnaire qui n'a pas encore de compte
-- =============================================
-- add_project_manager (060) exigeait un compte client existant : l'association
-- devait demander un accès, attendre la validation admin, s'inscrire, puis le
-- propriétaire revenait l'ajouter. Le propriétaire se porte désormais garant :
-- l'Edge Function add-project-manager autorise l'email (allowed_emails, rôle
-- client), le met en attente ici et envoie un lien d'inscription pré-rempli
-- (jeton 062). À la création du profil client, l'attente devient un
-- project_members (manager) — même schéma que project_pending_speakers (061).
-- =============================================

CREATE TABLE IF NOT EXISTS public.project_pending_managers (
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  email      TEXT NOT NULL CHECK (email = lower(btrim(email)) AND email LIKE '%@%'),
  label      TEXT CHECK (label IS NULL OR length(label) <= 120),
  added_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, email)
);

CREATE INDEX IF NOT EXISTS idx_pending_managers_email ON public.project_pending_managers (email);

ALTER TABLE public.project_pending_managers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, DELETE ON public.project_pending_managers TO authenticated;
GRANT ALL ON public.project_pending_managers TO service_role;

-- Lecture : propriétaire, gestionnaires, admin. Retrait : comme pour un
-- gestionnaire actif, propriétaire ou admin uniquement (060).
DROP POLICY IF EXISTS pending_managers_select ON public.project_pending_managers;
CREATE POLICY pending_managers_select ON public.project_pending_managers
  FOR SELECT TO authenticated USING (public.can_manage_project(project_id));
DROP POLICY IF EXISTS pending_managers_delete ON public.project_pending_managers;
CREATE POLICY pending_managers_delete ON public.project_pending_managers
  FOR DELETE TO authenticated USING (public.owns_project(project_id) OR public.is_admin());
-- Insertion : Edge Function add-project-manager (service_role), après contrôle.

CREATE OR REPLACE FUNCTION public.convert_pending_manager_invitations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email TEXT;
BEGIN
  IF NEW.role IS DISTINCT FROM 'client' THEN
    RETURN NEW;
  END IF;

  SELECT lower(u.email) INTO v_email FROM auth.users u WHERE u.id = NEW.id;
  IF v_email IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.project_members (project_id, user_id, role, label, added_by)
  SELECT ppm.project_id, NEW.id, 'manager', ppm.label, ppm.added_by
    FROM public.project_pending_managers ppm
   WHERE ppm.email = v_email
     -- Jamais gestionnaire de son propre projet.
     AND NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = ppm.project_id AND p.owner_id = NEW.id)
  ON CONFLICT (project_id, user_id) DO NOTHING;

  DELETE FROM public.project_pending_managers ppm WHERE ppm.email = v_email;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Ne jamais bloquer une inscription : l'ajout pourra être refait à la main.
  RAISE WARNING 'convert_pending_manager_invitations: %', SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_convert_pending_managers ON public.profiles;
CREATE TRIGGER trg_convert_pending_managers
  AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.convert_pending_manager_invitations();

-- Inscription pré-remplie (062) : pour un gestionnaire invité sans demande
-- d'accès, l'organisation reprend le nom d'association saisi par le propriétaire.
CREATE OR REPLACE FUNCTION public.get_access_invitation(p_token TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
           'email',        ae.email,
           'role',         ae.role,
           'full_name',    ar.full_name,
           'organization', COALESCE(
                             ar.organization,
                             (SELECT ppm.label FROM public.project_pending_managers ppm
                               WHERE ppm.email = lower(ae.email) AND ppm.label IS NOT NULL
                               ORDER BY ppm.created_at DESC LIMIT 1)
                           ),
           'phone',        ar.phone,
           'city',         ar.speaker_city,
           'gender',       ar.speaker_gender,
           'languages',    COALESCE(to_jsonb(ar.speaker_languages), '[]'::jsonb)
         )
    FROM public.allowed_emails ae
    LEFT JOIN public.access_requests ar ON ar.id = ae.request_id
   WHERE p_token IS NOT NULL
     AND length(p_token) >= 32
     AND ae.invitation_token = p_token
     AND ae.used_at IS NULL
     AND (ae.expires_at IS NULL OR ae.expires_at > now())
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_access_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_access_invitation(TEXT) TO anon, authenticated;
