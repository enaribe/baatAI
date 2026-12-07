-- 060_project_members.sql
--
-- Gestionnaires de projet : un projet peut être géré par d'autres comptes que
-- son propriétaire. Premier usage : le projet BAAT, possédé par l'UNCHK et géré
-- au quotidien par des associations (une par langue) qui déposent le corpus,
-- ajoutent leurs locuteurs, suivent les heures et écoutent les enregistrements.
--
-- Rôles sur un projet :
--   owner   : projects.owner_id. Tout, y compris export, paramètres, suppression,
--             gestion des gestionnaires.
--   manager : ligne dans project_members. Corpus, locuteurs, revue.
--             PAS d'export, PAS de modification/suppression du projet.
--   admin   : profiles.role = 'admin', traité comme owner.
--
-- Une seule fonction décide de l'accès « gestion » : public.can_manage_project.
-- Les règles RLS et les fonctions SECURITY DEFINER qui vérifiaient
-- owner_id = auth.uid() passent par elle. Miroir côté Edge Functions :
-- supabase/functions/_shared/project-access.ts.

-- =====================================================================
-- 1. Table project_members
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.project_members (
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'manager' CHECK (role IN ('manager')),
  -- Nom affiché du gestionnaire (ex. nom de l'association).
  label      TEXT CHECK (label IS NULL OR char_length(label) <= 120),
  added_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_project_members_user ON public.project_members (user_id);

ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;

-- Droits explicites : les projets Supabase récents n'accordent plus SELECT/INSERT/
-- UPDATE/DELETE par défaut aux rôles de l'API. La RLS filtre ensuite les lignes.
GRANT SELECT ON public.project_members TO authenticated;
GRANT ALL ON public.project_members TO service_role;

-- =====================================================================
-- 2. Fonctions d'accès (SECURITY DEFINER : pas de récursion RLS, cf. 020)
-- =====================================================================
CREATE OR REPLACE FUNCTION public.is_project_manager(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.project_members pm
    WHERE pm.project_id = p_project_id
      AND pm.user_id = auth.uid()
      AND pm.role = 'manager'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_project(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_project_id IS NOT NULL AND (
    public.is_admin()
    OR public.owns_project(p_project_id)
    OR public.is_project_manager(p_project_id)
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_project_manager(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_project(UUID) TO authenticated;

-- Le propriétaire et l'admin voient les gestionnaires du projet ; un
-- gestionnaire voit ses propres lignes (pour lister ses projets).
-- Aucune écriture directe : uniquement via add_project_manager / remove_project_manager.
DROP POLICY IF EXISTS project_members_select ON public.project_members;
CREATE POLICY project_members_select ON public.project_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.owns_project(project_id)
    OR public.is_admin()
  );

-- =====================================================================
-- 3. Ajout / retrait d'un gestionnaire (propriétaire ou admin uniquement)
-- =====================================================================
CREATE OR REPLACE FUNCTION public.add_project_manager(
  p_project_id UUID,
  p_email TEXT,
  p_label TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_role    TEXT;
BEGIN
  IF NOT (public.owns_project(p_project_id) OR public.is_admin()) THEN
    RETURN jsonb_build_object('error', 'Seul le propriétaire du projet peut ajouter un gestionnaire');
  END IF;

  SELECT u.id INTO v_user_id
    FROM auth.users u
    WHERE lower(u.email) = lower(btrim(p_email));

  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('error', 'Aucun compte avec cet email. Le gestionnaire doit d''abord créer son compte client.');
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_user_id;
  IF v_role IS DISTINCT FROM 'client' THEN
    RETURN jsonb_build_object('error', 'Ce compte n''est pas un compte client : un locuteur ne peut pas gérer un projet.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.projects p WHERE p.id = p_project_id AND p.owner_id = v_user_id) THEN
    RETURN jsonb_build_object('error', 'Ce compte est déjà propriétaire du projet.');
  END IF;

  INSERT INTO public.project_members (project_id, user_id, role, label, added_by)
  VALUES (p_project_id, v_user_id, 'manager', NULLIF(btrim(p_label), ''), auth.uid())
  ON CONFLICT (project_id, user_id)
    DO UPDATE SET label = COALESCE(EXCLUDED.label, public.project_members.label);

  RETURN jsonb_build_object('success', true, 'user_id', v_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_project_manager(p_project_id UUID, p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT (public.owns_project(p_project_id) OR public.is_admin()) THEN
    RETURN jsonb_build_object('error', 'Seul le propriétaire du projet peut retirer un gestionnaire');
  END IF;

  DELETE FROM public.project_members pm
    WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.add_project_manager(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_project_manager(UUID, UUID) TO authenticated;

-- Liste des gestionnaires avec nom et email (auth.users n'est pas lisible
-- par le client). Propriétaire, gestionnaires du projet et admin.
CREATE OR REPLACE FUNCTION public.list_project_managers(p_project_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.can_manage_project(p_project_id) THEN
    RETURN jsonb_build_object('error', 'Accès refusé');
  END IF;

  RETURN jsonb_build_object('data', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'user_id',    pm.user_id,
             'label',      pm.label,
             'full_name',  pr.full_name,
             'email',      u.email,
             'created_at', pm.created_at
           ) ORDER BY pm.created_at)
      FROM public.project_members pm
      JOIN public.profiles pr ON pr.id = pm.user_id
      JOIN auth.users u ON u.id = pm.user_id
      WHERE pm.project_id = p_project_id
  ), '[]'::jsonb));
END;
$$;

GRANT EXECUTE ON FUNCTION public.list_project_managers(UUID) TO authenticated;

-- =====================================================================
-- 4. Règles RLS : « propriétaire » → « propriétaire, gestionnaire ou admin »
--    (état final de chaque règle relu dans les migrations 002, 020, 049, 057)
-- =====================================================================

-- projects : le propriétaire garde FOR ALL (002). Le gestionnaire lit seulement.
DROP POLICY IF EXISTS "Project managers read projects" ON public.projects;
CREATE POLICY "Project managers read projects" ON public.projects
  FOR SELECT TO authenticated
  USING (public.is_project_manager(id));

-- phrases (002)
DROP POLICY IF EXISTS "Project owners read phrases"   ON public.phrases;
DROP POLICY IF EXISTS "Project owners insert phrases" ON public.phrases;
DROP POLICY IF EXISTS "Project owners delete phrases" ON public.phrases;
CREATE POLICY "Project managers read phrases" ON public.phrases
  FOR SELECT USING (public.can_manage_project(project_id));
CREATE POLICY "Project managers insert phrases" ON public.phrases
  FOR INSERT WITH CHECK (public.can_manage_project(project_id));
CREATE POLICY "Project managers delete phrases" ON public.phrases
  FOR DELETE USING (public.can_manage_project(project_id));

-- subtopics (049) — can_manage_project inclut déjà is_admin()
DROP POLICY IF EXISTS subtopics_select ON public.subtopics;
DROP POLICY IF EXISTS subtopics_update ON public.subtopics;
DROP POLICY IF EXISTS subtopics_delete ON public.subtopics;
CREATE POLICY subtopics_select ON public.subtopics
  FOR SELECT TO authenticated USING (public.can_manage_project(project_id));
CREATE POLICY subtopics_update ON public.subtopics
  FOR UPDATE TO authenticated
  USING (public.can_manage_project(project_id))
  WITH CHECK (public.can_manage_project(project_id));
CREATE POLICY subtopics_delete ON public.subtopics
  FOR DELETE TO authenticated USING (public.can_manage_project(project_id));

-- phrase_drafts (049)
DROP POLICY IF EXISTS phrase_drafts_select ON public.phrase_drafts;
DROP POLICY IF EXISTS phrase_drafts_update ON public.phrase_drafts;
DROP POLICY IF EXISTS phrase_drafts_delete ON public.phrase_drafts;
CREATE POLICY phrase_drafts_select ON public.phrase_drafts
  FOR SELECT TO authenticated USING (public.can_manage_project(project_id));
CREATE POLICY phrase_drafts_update ON public.phrase_drafts
  FOR UPDATE TO authenticated
  USING (public.can_manage_project(project_id))
  WITH CHECK (public.can_manage_project(project_id));
CREATE POLICY phrase_drafts_delete ON public.phrase_drafts
  FOR DELETE TO authenticated USING (public.can_manage_project(project_id));

-- phrase_claims (057)
DROP POLICY IF EXISTS phrase_claims_owner_select ON public.phrase_claims;
CREATE POLICY phrase_claims_owner_select ON public.phrase_claims
  FOR SELECT TO authenticated USING (public.can_manage_project(project_id));

-- project_invitations (020) : le gestionnaire invite et suit les locuteurs.
DROP POLICY IF EXISTS "Project owner manages invitations" ON public.project_invitations;
CREATE POLICY "Project managers manage invitations" ON public.project_invitations
  FOR ALL USING (public.can_manage_project(project_id));

-- recording_sessions (002) : le propriétaire garde FOR ALL, le gestionnaire lit.
DROP POLICY IF EXISTS "Project managers read sessions" ON public.recording_sessions;
CREATE POLICY "Project managers read sessions" ON public.recording_sessions
  FOR SELECT USING (public.is_project_manager(project_id));

-- recordings (002) : lecture pour la revue et le suivi des heures.
DROP POLICY IF EXISTS "Owners read recordings" ON public.recordings;
CREATE POLICY "Project managers read recordings" ON public.recordings
  FOR SELECT USING (public.can_manage_project(project_id));

-- exports (002) : INCHANGÉ, réservé au propriétaire (l'UNCHK livre le dataset).

-- =====================================================================
-- 5. Fonctions SECURITY DEFINER qui vérifiaient owner_id
--    Copies exactes de leur dernière version ; seule la ligne
--    « IF v_owner_id <> auth.uid() AND NOT public.is_admin() THEN » change.
--    (match_speakers_for_project et get_speaker_detail ne contrôlent pas
--    l'accès par owner_id : inchangées.)
-- =====================================================================

-- add_manual_subtopic — copie exacte (056_raise_project_phrase_quota.sql), seul le contrôle d'accès change.
CREATE OR REPLACE FUNCTION public.add_manual_subtopic(
  p_project_id UUID,
  p_title TEXT,
  p_description TEXT,
  p_target_count INT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner_id UUID;
  v_existing_total INT;
  v_quota CONSTANT INT := 20000;
  v_next_position INT;
  v_new_id UUID;
BEGIN
  -- Validation basique
  IF p_title IS NULL OR length(trim(p_title)) < 3 OR length(trim(p_title)) > 200 THEN
    RAISE EXCEPTION 'title_invalid: le titre doit faire entre 3 et 200 caractères' USING ERRCODE = '22023';
  END IF;

  IF p_target_count < 50 OR p_target_count > 500 THEN
    RAISE EXCEPTION 'target_count_invalid: doit être entre 50 et 500' USING ERRCODE = '22023';
  END IF;

  -- Ownership
  SELECT owner_id INTO v_owner_id
    FROM public.projects WHERE id = p_project_id;

  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'project_not_found' USING ERRCODE = '42704';
  END IF;

  -- 060 : propriétaire, gestionnaire ou admin (avant : propriétaire ou admin).
  IF NOT public.can_manage_project(p_project_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  -- Quota cumulé
  SELECT COALESCE(SUM(target_count), 0) INTO v_existing_total
    FROM public.subtopics WHERE project_id = p_project_id;

  IF v_existing_total + p_target_count > v_quota THEN
    RAISE EXCEPTION
      'project_quota_exceeded: % phrases planifiées sur %', v_existing_total, v_quota
      USING ERRCODE = 'P0001';
  END IF;

  -- Position suivante (atomique grâce à la transaction implicite)
  SELECT COALESCE(MAX(position), 0) + 1 INTO v_next_position
    FROM public.subtopics WHERE project_id = p_project_id;

  INSERT INTO public.subtopics (
    project_id, position, title, description, target_count, source, status
  ) VALUES (
    p_project_id,
    v_next_position,
    trim(p_title),
    NULLIF(trim(COALESCE(p_description, '')), ''),
    p_target_count,
    'manual',
    'pending'
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$$;

-- cancel_subtopic_generation — copie exacte (055_cancel_subtopic_generation.sql), seul le contrôle d'accès change.
CREATE OR REPLACE FUNCTION public.cancel_subtopic_generation(p_subtopic_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner_id UUID;
  v_status TEXT;
BEGIN
  SELECT p.owner_id, s.status
    INTO v_owner_id, v_status
    FROM public.subtopics s
    JOIN public.projects p ON p.id = s.project_id
    WHERE s.id = p_subtopic_id;

  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'subtopic_not_found' USING ERRCODE = '42704';
  END IF;

  -- Owner ou admin uniquement
  -- 060 : propriétaire, gestionnaire ou admin (avant : propriétaire ou admin).
  IF NOT public.can_manage_project((SELECT s2.project_id FROM public.subtopics s2 WHERE s2.id = p_subtopic_id)) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  -- Ne fait rien si pas en generating (idempotent)
  IF v_status <> 'generating' THEN
    RETURN false;
  END IF;

  -- Marque comme failed avec raison explicite
  -- Le trigger protect_subtopics_columns autorise car SECURITY DEFINER tourne en superuser
  UPDATE public.subtopics
     SET status = 'failed',
         failed_reason = 'Annulée par l''utilisateur'
   WHERE id = p_subtopic_id;

  RETURN true;
END;
$$;

-- project_coverage — copie exacte (057_dynamic_phrase_queue.sql), seul le contrôle d'accès change.
CREATE OR REPLACE FUNCTION public.project_coverage(p_project_id UUID)
RETURNS TABLE (
  total_phrases INT,
  covered_phrases INT,
  valid_phrases INT,
  active_claims INT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner_id UUID;
BEGIN
  SELECT owner_id INTO v_owner_id FROM public.projects WHERE id = p_project_id;
  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'project_not_found' USING ERRCODE = '42704';
  END IF;
  -- 060 : propriétaire, gestionnaire ou admin (avant : propriétaire ou admin).
  IF NOT public.can_manage_project(p_project_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT
      (SELECT count(*)::int FROM public.phrases WHERE project_id = p_project_id),
      (SELECT count(DISTINCT phrase_id)::int FROM public.recordings WHERE project_id = p_project_id),
      (SELECT count(DISTINCT phrase_id)::int FROM public.recordings
         WHERE project_id = p_project_id AND is_valid = true),
      (SELECT count(*)::int FROM public.phrase_claims
         WHERE project_id = p_project_id AND expires_at > now());
END;
$$;

-- review_recording — copie exacte (059_client_recording_review.sql), seul le contrôle d'accès change.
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
  -- 060 : propriétaire, gestionnaire ou admin (avant : propriétaire ou admin).
  IF NOT public.can_manage_project(v_project_id) THEN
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

-- unvalidate_subtopic — copie exacte (050_phrases_subtopic_link.sql), seul le contrôle d'accès change.
CREATE OR REPLACE FUNCTION public.unvalidate_subtopic(p_subtopic_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_project_id UUID;
  v_owner_id UUID;
  v_status TEXT;
  v_recordings_count INT;
  v_deleted INT;
  v_orphan_count INT;
BEGIN
  SELECT s.project_id, p.owner_id, s.status
    INTO v_project_id, v_owner_id, v_status
    FROM public.subtopics s
    JOIN public.projects p ON p.id = s.project_id
    WHERE s.id = p_subtopic_id;

  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'subtopic_not_found' USING ERRCODE = '42704';
  END IF;

  -- 060 : propriétaire, gestionnaire ou admin (avant : propriétaire ou admin).
  IF NOT public.can_manage_project(v_project_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_status <> 'validated' THEN
    RAISE EXCEPTION 'subtopic_not_validated' USING ERRCODE = '22023';
  END IF;

  -- Garde-fou recordings : matching exact par FK
  SELECT COUNT(*) INTO v_recordings_count
    FROM public.recordings r
    JOIN public.phrases p ON p.id = r.phrase_id
    WHERE p.subtopic_id = p_subtopic_id;

  IF v_recordings_count > 0 THEN
    RAISE EXCEPTION
      'has_recordings: % enregistrement(s) existent déjà sur ce sous-thème. Contactez un admin pour intervenir.',
      v_recordings_count
      USING ERRCODE = 'P0001';
  END IF;

  -- Détecte les phrases ambiguës (anciennes, sans subtopic_id) qui matchent
  -- par content avec ce sous-thème. On refuse de les supprimer car on ne sait
  -- pas si elles sont vraiment de ce sous-thème.
  SELECT COUNT(*) INTO v_orphan_count
    FROM public.phrases p
   WHERE p.project_id = v_project_id
     AND p.subtopic_id IS NULL
     AND p.content IN (
       SELECT content FROM public.phrase_drafts WHERE subtopic_id = p_subtopic_id
     );

  IF v_orphan_count > 0 THEN
    RAISE EXCEPTION
      'orphan_phrases: % phrases anciennes ne peuvent être attribuées à ce sous-thème de manière fiable. Contactez un admin.',
      v_orphan_count
      USING ERRCODE = 'P0001';
  END IF;

  -- Suppression exacte par FK
  WITH deleted AS (
    DELETE FROM public.phrases
    WHERE subtopic_id = p_subtopic_id
    RETURNING 1
  )
  SELECT count(*) INTO v_deleted FROM deleted;

  UPDATE public.subtopics
    SET status = 'ready', validated_at = NULL
    WHERE id = p_subtopic_id;

  RETURN v_deleted;
END;
$$;

-- validate_subtopic — copie exacte (056_raise_project_phrase_quota.sql), seul le contrôle d'accès change.
CREATE OR REPLACE FUNCTION public.validate_subtopic(p_subtopic_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_project_id UUID;
  v_owner_id UUID;
  v_status TEXT;
  v_max_position INT;
  v_inserted INT;
  v_existing_phrases INT;
  v_drafts_count INT;
  v_total_after INT;
  v_quota CONSTANT INT := 20000;
BEGIN
  SELECT s.project_id, p.owner_id, s.status
    INTO v_project_id, v_owner_id, v_status
    FROM public.subtopics s
    JOIN public.projects p ON p.id = s.project_id
    WHERE s.id = p_subtopic_id;

  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'subtopic_not_found' USING ERRCODE = '42704';
  END IF;

  -- 060 : propriétaire, gestionnaire ou admin (avant : propriétaire ou admin).
  IF NOT public.can_manage_project(v_project_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_status <> 'ready' THEN
    RAISE EXCEPTION 'subtopic_not_ready' USING ERRCODE = '22023';
  END IF;

  SELECT count(*) INTO v_existing_phrases
    FROM public.phrases WHERE project_id = v_project_id;

  SELECT count(*) INTO v_drafts_count
    FROM public.phrase_drafts WHERE subtopic_id = p_subtopic_id;

  v_total_after := v_existing_phrases + v_drafts_count;

  IF v_total_after > v_quota THEN
    RAISE EXCEPTION
      'project_quota_exceeded: validation amènerait le projet à % phrases (limite %)',
      v_total_after, v_quota
      USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(MAX(position), 0) INTO v_max_position
    FROM public.phrases WHERE project_id = v_project_id;

  WITH inserted AS (
    INSERT INTO public.phrases (project_id, position, content, subtopic_id)
    SELECT
      v_project_id,
      v_max_position + ROW_NUMBER() OVER (ORDER BY position),
      content,
      p_subtopic_id
    FROM public.phrase_drafts
    WHERE subtopic_id = p_subtopic_id
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM inserted;

  UPDATE public.subtopics
    SET status = 'validated', validated_at = now()
    WHERE id = p_subtopic_id;

  RETURN v_inserted;
END;
$$;
