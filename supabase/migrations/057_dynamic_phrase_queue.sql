-- 057_dynamic_phrase_queue.sql
--
-- File d'attente dynamique de phrases pour les locuteurs.
--
-- Avant : chaque session recevait TOUTES les phrases du projet et démarrait à
-- la position 1 → plusieurs locuteurs enregistraient les mêmes phrases.
--
-- Après : à la connexion et à chaque validation, on RÉSERVE atomiquement les
-- prochaines phrases ni enregistrées ni réservées par un autre. À N locuteurs,
-- les phrases sont couvertes sans doublon (1 voix par phrase).
--
-- Pièces :
--   - table phrase_claims (réservations, expiration 15 min)
--   - UNIQUE(project_id, phrase_id) sur recordings (blinde "1 voix/phrase")
--   - claim_next_phrases  : sélection atomique FOR UPDATE SKIP LOCKED
--   - release_phrase_claim : libère le claim d'une phrase enregistrée
--   - purge_expired_claims + cron : filet de secours
--   - project_coverage    : agrégat de couverture pour le dashboard owner

-- =====================
-- Table phrase_claims
-- =====================
-- Pas de colonne status : l'état "actif" = (expires_at > now()). Les claims
-- expirés sont purgés physiquement (lazy au claim + cron), donc l'unique index
-- TOTAL sur phrase_id reste cohérent (jamais 2 lignes pour une même phrase).
--
-- NB : on N'UTILISE PAS d'index partiel "WHERE expires_at > now()" car now()
-- n'est pas IMMUTABLE → interdit dans un prédicat d'index.
CREATE TABLE IF NOT EXISTS public.phrase_claims (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phrase_id   UUID NOT NULL REFERENCES public.phrases(id) ON DELETE CASCADE,
  project_id  UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  session_id  UUID NOT NULL REFERENCES public.recording_sessions(id) ON DELETE CASCADE,
  claimed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '15 minutes')
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_claim_per_phrase
  ON public.phrase_claims (phrase_id);
CREATE INDEX IF NOT EXISTS idx_phrase_claims_session
  ON public.phrase_claims (session_id);
CREATE INDEX IF NOT EXISTS idx_phrase_claims_project_expires
  ON public.phrase_claims (project_id, expires_at);

-- RLS : seul l'owner du projet peut LIRE (dashboard). Aucune policy
-- INSERT/UPDATE/DELETE pour authenticated → tout passe par les RPC DEFINER.
ALTER TABLE public.phrase_claims ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "phrase_claims_owner_select" ON public.phrase_claims;
CREATE POLICY "phrase_claims_owner_select" ON public.phrase_claims
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = phrase_claims.project_id AND p.owner_id = auth.uid()
    )
  );

-- =====================
-- UNIQUE(project_id, phrase_id) sur recordings
-- =====================
-- Dédup préalable obligatoire (sinon ADD CONSTRAINT échoue) : on garde le
-- recording le plus récent par (project_id, phrase_id).
DELETE FROM public.recordings r
  USING public.recordings r2
  WHERE r.project_id = r2.project_id
    AND r.phrase_id  = r2.phrase_id
    AND r.uploaded_at < r2.uploaded_at;

-- Cas d'égalité parfaite de uploaded_at (rare) : garder le plus petit id.
DELETE FROM public.recordings r
  USING public.recordings r2
  WHERE r.project_id = r2.project_id
    AND r.phrase_id  = r2.phrase_id
    AND r.uploaded_at = r2.uploaded_at
    AND r.id > r2.id;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uniq_recording_per_project_phrase'
  ) THEN
    ALTER TABLE public.recordings
      ADD CONSTRAINT uniq_recording_per_project_phrase
      UNIQUE (project_id, phrase_id);
  END IF;
END $$;

-- =====================
-- claim_next_phrases — pièce maîtresse
-- =====================
-- Réserve jusqu'à p_batch_size phrases pour la session, en sautant celles déjà
-- enregistrées (global projet) ou déjà réservées (claim actif). Renvoie TOUTE
-- la file actuelle de la session pour réalimenter le client sans round-trip.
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
  DELETE FROM public.phrase_claims
    WHERE project_id = v_project_id
      AND expires_at <= now();

  -- 3. Reconnexion : prolonge la fenêtre des claims actifs de CETTE session
  UPDATE public.phrase_claims
    SET expires_at = now() + interval '15 minutes'
    WHERE session_id = p_session_id;

  SELECT count(*) INTO v_active_own
    FROM public.phrase_claims
    WHERE session_id = p_session_id;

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

-- =====================
-- release_phrase_claim — libère le claim d'une phrase enregistrée
-- =====================
CREATE OR REPLACE FUNCTION public.release_phrase_claim(
  p_session_id UUID,
  p_phrase_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.phrase_claims
    WHERE session_id = p_session_id AND phrase_id = p_phrase_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.release_phrase_claim(UUID, UUID) TO service_role;

-- =====================
-- purge_expired_claims + cron (filet de secours)
-- =====================
CREATE OR REPLACE FUNCTION public.purge_expired_claims()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count INT;
BEGIN
  WITH d AS (
    DELETE FROM public.phrase_claims WHERE expires_at <= now() RETURNING 1
  )
  SELECT count(*) INTO v_count FROM d;
  RETURN v_count;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'purge_expired_claims') THEN
    PERFORM cron.schedule(
      'purge_expired_claims',
      '*/5 * * * *',
      $cron$SELECT public.purge_expired_claims();$cron$
    );
  END IF;
END $$;

-- =====================
-- project_coverage — métrique de couverture pour le dashboard owner
-- =====================
-- Agrégat côté serveur (évite de charger 20 000 recordings côté client).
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
  IF v_owner_id <> auth.uid() AND NOT public.is_admin() THEN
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

GRANT EXECUTE ON FUNCTION public.project_coverage(UUID) TO authenticated;

COMMENT ON TABLE public.phrase_claims IS
  'Réservations de phrases (file dynamique). Un claim actif (expires_at > now()) empêche une autre session de réserver la même phrase. Géré par claim_next_phrases / release_phrase_claim / purge_expired_claims.';
