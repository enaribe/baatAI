-- 056_raise_project_phrase_quota.sql
--
-- Augmente le quota de phrases planifiables par projet : 5000 → 20000.
--
-- Le quota est hardcodé dans deux fonctions SECURITY DEFINER :
--   - validate_subtopic   (dernière version : migration 050, avec subtopic_id)
--   - add_manual_subtopic (migration 049)
-- On les redéfinit À L'IDENTIQUE sauf v_quota, pour rester la source de vérité
-- côté DB. Les copies applicatives sont dans src/lib/quotas.ts et
-- supabase/functions/_shared/quotas.ts (PROJECT_PHRASE_QUOTA = 20000).
--
-- La borne PAR SOUS-THÈME (50..500) reste inchangée : 20000 phrases = jusqu'à
-- 40 sous-thèmes de 500. Seul le plafond cumulé du projet change.

-- =====================
-- validate_subtopic — copie exacte de la migration 050 avec v_quota = 20000
-- =====================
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

  IF v_owner_id <> auth.uid() AND NOT public.is_admin() THEN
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


-- =====================
-- add_manual_subtopic — copie exacte de la migration 049 avec v_quota = 20000
-- =====================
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

  IF v_owner_id <> auth.uid() AND NOT public.is_admin() THEN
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

GRANT EXECUTE ON FUNCTION public.add_manual_subtopic(UUID, TEXT, TEXT, INT) TO authenticated;
