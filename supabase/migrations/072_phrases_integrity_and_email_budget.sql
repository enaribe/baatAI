-- =============================================
-- Migration 072 : intégrité des phrases et budget d'emails (lot 3)
-- =============================================
-- 1. normalized_content n'était rempli que par l'ajout manuel et le serveur
--    Python : les phrases générées par l'IA (validate_subtopic) et l'import
--    de document l'avaient à NULL, donc échappaient à la détection de
--    doublons. Calculé désormais par trigger, quel que soit le chemin.
-- 2. validate_subtopic : deux validations simultanées lisaient le même
--    MAX(position) (collision UNIQUE) et un même sous-thème pouvait être
--    validé deux fois (phrases en double). Verrous sur le projet et le
--    sous-thème.
-- 3. Le quota de 20 000 phrases n'était vérifié que par validate_subtopic et
--    add_manual_subtopic : l'ajout manuel et l'import le contournaient.
--    Trigger d'instruction sur phrases.
--    ⚠ Quota hardcodé ici aussi : voir « Quotas » dans CLAUDE.md.
-- 4. Budget d'emails pondéré : add-project-speakers acceptait 300 emails par
--    appel et 20 appels par heure, soit 6 000 emails par heure et par client.
-- =============================================


-- 1. -------------------------------------------
CREATE OR REPLACE FUNCTION public.set_phrase_normalized_content()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Même règle que le front (phrase-list) et le serveur Python : minuscules,
  -- espaces de bord retirés.
  IF NEW.normalized_content IS NULL
     OR (TG_OP = 'UPDATE' AND NEW.content IS DISTINCT FROM OLD.content
         AND NEW.normalized_content IS NOT DISTINCT FROM OLD.normalized_content) THEN
    NEW.normalized_content := lower(btrim(NEW.content));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS phrases_set_normalized ON public.phrases;
CREATE TRIGGER phrases_set_normalized
  BEFORE INSERT OR UPDATE OF content, normalized_content ON public.phrases
  FOR EACH ROW EXECUTE FUNCTION public.set_phrase_normalized_content();

UPDATE public.phrases ph
   SET normalized_content = lower(btrim(ph.content))
 WHERE ph.normalized_content IS NULL;


-- 2. -------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_subtopic(p_subtopic_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_project_id UUID;
  v_status TEXT;
  v_max_position INT;
  v_inserted INT;
  v_existing_phrases INT;
  v_drafts_count INT;
  v_total_after INT;
  v_quota CONSTANT INT := 20000;
BEGIN
  SELECT s.project_id INTO v_project_id
    FROM public.subtopics s
    WHERE s.id = p_subtopic_id;

  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'subtopic_not_found' USING ERRCODE = '42704';
  END IF;

  -- 060 : propriétaire, gestionnaire ou admin.
  IF NOT public.can_manage_project(v_project_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  -- Verrou du projet : sérialise les validations concurrentes d'un même
  -- projet (MAX(position) et quota lus sans course).
  PERFORM 1 FROM public.projects p WHERE p.id = v_project_id FOR UPDATE;

  -- Statut relu sous verrou : la seconde validation d'un même sous-thème
  -- voit 'validated' et s'arrête.
  SELECT s.status INTO v_status
    FROM public.subtopics s
    WHERE s.id = p_subtopic_id
    FOR UPDATE;

  IF v_status <> 'ready' THEN
    RAISE EXCEPTION 'subtopic_not_ready' USING ERRCODE = '22023';
  END IF;

  SELECT count(*) INTO v_existing_phrases
    FROM public.phrases ph WHERE ph.project_id = v_project_id;

  SELECT count(*) INTO v_drafts_count
    FROM public.phrase_drafts d WHERE d.subtopic_id = p_subtopic_id;

  v_total_after := v_existing_phrases + v_drafts_count;

  IF v_total_after > v_quota THEN
    RAISE EXCEPTION
      'project_quota_exceeded: validation amènerait le projet à % phrases (limite %)',
      v_total_after, v_quota
      USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(MAX(ph.position), 0) INTO v_max_position
    FROM public.phrases ph WHERE ph.project_id = v_project_id;

  WITH inserted AS (
    INSERT INTO public.phrases (project_id, position, content, subtopic_id)
    SELECT
      v_project_id,
      v_max_position + ROW_NUMBER() OVER (ORDER BY d.position),
      d.content,
      p_subtopic_id
    FROM public.phrase_drafts d
    WHERE d.subtopic_id = p_subtopic_id
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM inserted;

  UPDATE public.subtopics s
    SET status = 'validated', validated_at = now()
    WHERE s.id = p_subtopic_id;

  RETURN v_inserted;
END;
$$;


-- 3. -------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_project_phrase_quota()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_quota CONSTANT INT := 20000;
  v_over RECORD;
BEGIN
  SELECT ph.project_id, count(*) AS total
    INTO v_over
    FROM public.phrases ph
    WHERE ph.project_id IN (SELECT DISTINCT n.project_id FROM new_phrases n)
    GROUP BY ph.project_id
    HAVING count(*) > v_quota
    LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Limite atteinte : un projet ne peut pas dépasser % phrases (il en aurait %).',
      v_quota, v_over.total
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS phrases_enforce_quota ON public.phrases;
CREATE TRIGGER phrases_enforce_quota
  AFTER INSERT ON public.phrases
  REFERENCING NEW TABLE AS new_phrases
  FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_project_phrase_quota();


-- 4. -------------------------------------------
-- Comme check_rate_limit, mais chaque appel consomme p_cost unités, et
-- seulement s'il reste assez de budget. Renvoie TRUE si refusé.
CREATE OR REPLACE FUNCTION public.consume_rate_budget(
  p_bucket TEXT,
  p_max INTEGER,
  p_window_sec INTEGER,
  p_cost INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_used INT;
BEGIN
  IF p_cost <= 0 THEN
    RETURN FALSE;
  END IF;

  -- Deux appels simultanés du même client ne dépassent pas le budget à deux.
  PERFORM pg_advisory_xact_lock(hashtext(p_bucket));

  SELECT count(*) INTO v_used
    FROM public.rate_limits rl
    WHERE rl.bucket = p_bucket
      AND rl.ts > now() - make_interval(secs => p_window_sec);

  IF v_used + p_cost > p_max THEN
    RETURN TRUE;
  END IF;

  INSERT INTO public.rate_limits (bucket, user_id, ts)
  SELECT p_bucket, auth.uid(), now() FROM generate_series(1, p_cost);

  RETURN FALSE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_rate_budget(TEXT, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_budget(TEXT, INTEGER, INTEGER, INTEGER) TO service_role;
REVOKE EXECUTE ON FUNCTION public.enforce_project_phrase_quota() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_phrase_normalized_content() FROM PUBLIC, anon, authenticated;
