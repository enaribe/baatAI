-- 058_fix_claim_next_phrases_ambiguity.sql
--
-- Corrige : « column reference "project_id" is ambiguous » à l'ouverture de la
-- page d'enregistrement locuteur (erreur "Session inaccessible").
--
-- CAUSE
-- claim_next_phrases (migration 057) déclare `project_id UUID` dans son
-- RETURNS TABLE. En PL/pgSQL, chaque colonne du RETURNS TABLE devient une
-- VARIABLE visible dans tout le corps de la fonction. À l'étape 2 :
--
--     DELETE FROM public.phrase_claims
--       WHERE project_id = v_project_id;
--
-- `project_id` peut désigner soit la colonne de phrase_claims, soit la variable
-- de sortie homonyme → Postgres refuse de trancher et lève une exception à
-- l'exécution. La fonction se créait sans erreur : le conflit n'apparaît qu'au
-- premier appel, donc en production, à la première ouverture de session.
--
-- CORRECTIF
-- Qualifier explicitement toutes les références de colonnes par leur alias de
-- table, et ajouter `#variable_conflict use_column` pour rendre le comportement
-- déterministe si une autre collision réapparaît.
--
-- La signature, le type de retour et la sémantique sont strictement identiques
-- à la 057 : seule la résolution des noms change. Aucune migration de données.

CREATE OR REPLACE FUNCTION public.claim_next_phrases(
  p_session_id UUID,
  p_batch_size INT DEFAULT 20
)
RETURNS TABLE (
  id UUID,
  project_id UUID,
  phrase_position INT,
  content TEXT,
  normalized_content TEXT,
  claim_expires_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
-- En cas d'homonymie entre une colonne et une variable, privilégier la colonne.
-- Les variables locales sont toutes préfixées v_/p_, donc jamais concernées.
#variable_conflict use_column
DECLARE
  v_project_id UUID;
  v_speaker_id UUID;
  v_active_own INT;
  v_to_claim INT;
BEGIN
  -- 1. Résolution session + contrôle d'accès
  SELECT s.project_id, s.speaker_id
    INTO v_project_id, v_speaker_id
    FROM public.recording_sessions s
    WHERE s.id = p_session_id;

  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'session_not_found' USING ERRCODE = '42704';
  END IF;

  -- Session liée à un speaker (cas authentifié) : l'appelant doit être ce
  -- speaker ou un admin. auth.uid() NULL = appel service_role (Edge Function
  -- pour les sessions anonymes) → toléré.
  IF v_speaker_id IS NOT NULL
     AND auth.uid() IS NOT NULL
     AND auth.uid() <> v_speaker_id
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  -- 2. Lazy cleanup : libère les claims expirés du projet (les rend à la file)
  --    ↓ ligne à l'origine du bug : project_id est désormais qualifié par pc.
  DELETE FROM public.phrase_claims pc
    WHERE pc.project_id = v_project_id
      AND pc.expires_at <= now();

  -- 3. Reconnexion : prolonge la fenêtre des claims actifs de CETTE session
  UPDATE public.phrase_claims pc
    SET expires_at = now() + interval '15 minutes'
    WHERE pc.session_id = p_session_id;

  SELECT count(*) INTO v_active_own
    FROM public.phrase_claims pc
    WHERE pc.session_id = p_session_id;

  v_to_claim := GREATEST(p_batch_size - v_active_own, 0);

  -- 4. Sélection atomique des prochaines phrases disponibles + réservation
  IF v_to_claim > 0 THEN
    INSERT INTO public.phrase_claims (phrase_id, project_id, session_id, expires_at)
    SELECT cand.id, cand.project_id, p_session_id, now() + interval '15 minutes'
    FROM (
      SELECT p.id, p.project_id, p.position
      FROM public.phrases p
      WHERE p.project_id = v_project_id
        AND NOT EXISTS (
          SELECT 1 FROM public.recordings r
          WHERE r.project_id = v_project_id AND r.phrase_id = p.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.phrase_claims c
          WHERE c.phrase_id = p.id
        )
      ORDER BY p.position
      LIMIT v_to_claim
      FOR UPDATE OF p SKIP LOCKED
    ) AS cand
    ON CONFLICT (phrase_id) DO NOTHING;
  END IF;

  -- 5. Retourne toute la file réservée par la session, triée par position
  RETURN QUERY
    SELECT p.id, p.project_id, p.position AS phrase_position,
           p.content, p.normalized_content, c.expires_at AS claim_expires_at
    FROM public.phrase_claims c
    JOIN public.phrases p ON p.id = c.phrase_id
    WHERE c.session_id = p_session_id
    ORDER BY p.position;
END;
$$;

GRANT EXECUTE ON FUNCTION public.claim_next_phrases(UUID, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_phrases(UUID, INT) TO service_role;

COMMENT ON FUNCTION public.claim_next_phrases(UUID, INT) IS
  'Réserve atomiquement les prochaines phrases non enregistrées et non réservées pour une session, puis renvoie toute la file de la session. Toutes les colonnes sont qualifiées par alias : les noms du RETURNS TABLE (project_id, id, content...) sont aussi des variables PL/pgSQL et créent une ambiguïté sinon.';
