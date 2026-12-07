-- =============================================
-- Migration 070 : durcissement de la sécurité (audit de décembre 2026)
-- =============================================
-- Chaque section ferme une faille reproduite sur une base locale à jour.
-- La clé anon et l'URL Supabase sont publiques (bundle JS) : tout ce que
-- PostgREST autorise à `anon` ou `authenticated` est exploitable tel quel.
--
--   1. Colonnes protégées de profiles : un utilisateur se donnait le rôle admin.
--   2. Colonnes protégées de speaker_profiles : un locuteur écrivait son solde.
--   3. Retraits : écriture directe par le locuteur (sans débit, montant
--      modifiable), rejet sans remboursement, transitions non gardées.
--   4. Invitations : un locuteur détournait la sienne vers un projet privé ;
--      les gestionnaires écrivaient sans les contrôles des Edge Functions.
--   5. Storage : audio et exports lisibles (voire écrasables) par tous.
--   6. Fonctions RPC exposant les données personnelles des locuteurs.
--   7. Droits EXECUTE : fonctions internes (secret HMAC, anonymisation…)
--      appelables par un visiteur anonyme ; search_path manquant.
--
-- Conséquence produit : la page d'enregistrement anonyme /record/:token est
-- retirée (elle reposait sur l'écriture anonyme dans audio-raw).
-- =============================================


-- ---------------------------------------------
-- 0. Prédicats partagés
-- ---------------------------------------------

-- Appel « de confiance » : service_role (Edge Functions, serveur QC) ou code
-- SQL exécuté en tant que propriétaire (fonctions SECURITY DEFINER, cron,
-- migrations). Volontairement SECURITY INVOKER : current_user doit refléter
-- l'appelant réel.
CREATE OR REPLACE FUNCTION public._is_trusted_caller()
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
  SELECT current_user IN ('postgres', 'supabase_admin', 'service_role')
      OR coalesce(auth.role(), '') = 'service_role';
$$;

CREATE OR REPLACE FUNCTION public.is_client_or_admin()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles pr
    WHERE pr.id = auth.uid()
      AND pr.role IN ('client', 'admin')
      AND pr.status = 'active'
  );
$$;


-- ---------------------------------------------
-- 1. profiles : rôle et statut non modifiables par l'utilisateur
-- ---------------------------------------------
-- La policy « Users update own profile » laissait passer
-- `update profiles set role = 'admin'` : is_admin() et requireAdmin relisent
-- justement profiles.role. Un compte suspendu pouvait aussi se réactiver.
-- Les colonnes sensibles reprennent leur ancienne valeur sauf appel de
-- confiance ou admin (les Edge Functions admin passent par service_role).

CREATE OR REPLACE FUNCTION public.protect_profile_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public._is_trusted_caller() OR public.is_admin() THEN
    RETURN NEW;
  END IF;
  NEW.id               := OLD.id;
  NEW.role             := OLD.role;
  NEW.status           := OLD.status;
  NEW.suspended_reason := OLD.suspended_reason;
  NEW.suspended_at     := OLD.suspended_at;
  NEW.suspended_by     := OLD.suspended_by;
  NEW.deleted_at       := OLD.deleted_at;
  NEW.created_at       := OLD.created_at;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_columns ON public.profiles;
CREATE TRIGGER protect_profile_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_columns();

-- Aucun INSERT direct : la ligne est créée par handle_new_user.
REVOKE INSERT, DELETE ON public.profiles FROM anon, authenticated;


-- ---------------------------------------------
-- 2. speaker_profiles : solde, compteurs et certification protégés
-- ---------------------------------------------
-- `update speaker_profiles set wallet_balance_fcfa = 999999` passait, et
-- request-withdrawal acceptait ensuite le retrait. Ces colonnes ne bougent
-- que par les triggers et fonctions serveur (appels de confiance).

CREATE OR REPLACE FUNCTION public.protect_speaker_profile_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public._is_trusted_caller() OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.reliability_score      := 1.0;
    NEW.total_recordings       := 0;
    NEW.total_validated        := 0;
    NEW.total_duration_seconds := 0;
    NEW.is_certified           := FALSE;
    NEW.certified_at           := NULL;
    NEW.certified_by           := NULL;
    NEW.wallet_balance_fcfa    := 0;
    NEW.total_earned_fcfa      := 0;
    NEW.total_withdrawn_fcfa   := 0;
    NEW.verification_status    := 'approved';  -- défaut depuis 024
    NEW.deleted_at             := NULL;
    RETURN NEW;
  END IF;

  NEW.id                     := OLD.id;
  NEW.reliability_score      := OLD.reliability_score;
  NEW.total_recordings       := OLD.total_recordings;
  NEW.total_validated        := OLD.total_validated;
  NEW.total_duration_seconds := OLD.total_duration_seconds;
  NEW.is_certified           := OLD.is_certified;
  NEW.certified_at           := OLD.certified_at;
  NEW.certified_by           := OLD.certified_by;
  NEW.wallet_balance_fcfa    := OLD.wallet_balance_fcfa;
  NEW.total_earned_fcfa      := OLD.total_earned_fcfa;
  NEW.total_withdrawn_fcfa   := OLD.total_withdrawn_fcfa;
  NEW.verification_status    := OLD.verification_status;
  NEW.deleted_at             := OLD.deleted_at;
  NEW.created_at             := OLD.created_at;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_speaker_profile_columns ON public.speaker_profiles;
CREATE TRIGGER protect_speaker_profile_columns
  BEFORE INSERT OR UPDATE ON public.speaker_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_speaker_profile_columns();

REVOKE DELETE ON public.speaker_profiles FROM anon, authenticated;


-- ---------------------------------------------
-- 3. Retraits
-- ---------------------------------------------
-- Le locuteur avait tous les droits sur ses lignes withdrawals : créer un
-- retrait sans débit du wallet, ou augmenter le montant (voire le statut)
-- d'une demande déjà débitée. Il ne fait plus que lire.

DROP POLICY IF EXISTS "Speaker manages own withdrawals" ON public.withdrawals;
DROP POLICY IF EXISTS "Speaker reads own withdrawals" ON public.withdrawals;
CREATE POLICY "Speaker reads own withdrawals" ON public.withdrawals
  FOR SELECT USING (speaker_id = auth.uid());

-- L'admin lit tout ; il n'écrit plus que via admin_process_withdrawal, qui
-- garde les transitions et rembourse un rejet.
DROP POLICY IF EXISTS "Admin manages all withdrawals" ON public.withdrawals;
DROP POLICY IF EXISTS "Admin reads all withdrawals" ON public.withdrawals;
CREATE POLICY "Admin reads all withdrawals" ON public.withdrawals
  FOR SELECT USING (public.is_admin());

REVOKE INSERT, UPDATE, DELETE ON public.withdrawals FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.wallet_transactions FROM anon, authenticated;

-- Demande de retrait atomique : la ligne et le débit dans la même
-- transaction (avant : deux appels, et un « rollback » non vérifié pouvait
-- laisser un retrait sans débit). check_withdrawal_balance (036) verrouille
-- le profil et refuse un second retrait en cours.
-- Appelée par l'Edge Function request-withdrawal (service_role uniquement).
CREATE OR REPLACE FUNCTION public.request_withdrawal(
  p_speaker_id UUID,
  p_amount_fcfa INT,
  p_method TEXT,
  p_destination TEXT
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status TEXT;
  v_withdrawal_id UUID;
BEGIN
  SELECT pr.status INTO v_status FROM public.profiles pr WHERE pr.id = p_speaker_id;
  IF v_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Compte inactif' USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO public.withdrawals (speaker_id, amount_fcfa, method, destination, status)
  VALUES (p_speaker_id, p_amount_fcfa, p_method, btrim(p_destination), 'pending')
  RETURNING id INTO v_withdrawal_id;

  INSERT INTO public.wallet_transactions (
    speaker_id, amount_fcfa, type, status, reference_table, reference_id, description
  ) VALUES (
    p_speaker_id, -p_amount_fcfa, 'withdrawal_request', 'confirmed', 'withdrawals',
    v_withdrawal_id, 'Retrait ' || p_method || ' — ' || btrim(p_destination)
  );

  RETURN v_withdrawal_id;
END;
$$;

-- Traitement admin : approuver, marquer payé, rejeter (avec remboursement).
-- Chaque action exige l'état attendu, sous verrou : deux admins (ou un
-- onglet resté ouvert) ne peuvent plus payer puis rejeter le même retrait.
CREATE OR REPLACE FUNCTION public.admin_process_withdrawal(
  p_withdrawal_id UUID,
  p_action TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_w public.withdrawals%ROWTYPE;
  v_reason TEXT := NULLIF(btrim(coalesce(p_reason, '')), '');
BEGIN
  IF NOT public.is_admin() THEN
    RETURN jsonb_build_object('error', 'Accès refusé');
  END IF;

  SELECT * INTO v_w FROM public.withdrawals w WHERE w.id = p_withdrawal_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Retrait introuvable');
  END IF;

  IF p_action = 'approve' THEN
    IF v_w.status <> 'pending' THEN
      RETURN jsonb_build_object('error', 'Ce retrait n''est plus en attente');
    END IF;
    UPDATE public.withdrawals w
      SET status = 'approved', processed_by = auth.uid(), processed_at = now()
      WHERE w.id = p_withdrawal_id;

  ELSIF p_action = 'pay' THEN
    IF v_w.status NOT IN ('pending', 'approved') THEN
      RETURN jsonb_build_object('error', 'Ce retrait ne peut plus être marqué payé');
    END IF;
    UPDATE public.withdrawals w
      SET status = 'paid', processed_by = auth.uid(), processed_at = now()
      WHERE w.id = p_withdrawal_id;
    -- Le solde a été débité à la demande ; on ne tient ici que le cumul.
    UPDATE public.speaker_profiles sp
      SET total_withdrawn_fcfa = sp.total_withdrawn_fcfa + v_w.amount_fcfa, updated_at = now()
      WHERE sp.id = v_w.speaker_id;

  ELSIF p_action = 'reject' THEN
    IF v_w.status NOT IN ('pending', 'approved') THEN
      RETURN jsonb_build_object('error', 'Ce retrait ne peut plus être rejeté');
    END IF;
    IF v_reason IS NULL THEN
      RETURN jsonb_build_object('error', 'Un motif est obligatoire pour rejeter un retrait');
    END IF;
    UPDATE public.withdrawals w
      SET status = 'rejected', rejection_reason = v_reason,
          processed_by = auth.uid(), processed_at = now()
      WHERE w.id = p_withdrawal_id;
    -- Remboursement : avant, l'argent débité à la demande était perdu.
    INSERT INTO public.wallet_transactions (
      speaker_id, amount_fcfa, type, status, reference_table, reference_id, description
    ) VALUES (
      v_w.speaker_id, v_w.amount_fcfa, 'withdrawal_refund', 'confirmed', 'withdrawals',
      v_w.id, 'Retrait rejeté : ' || v_reason
    );

  ELSE
    RETURN jsonb_build_object('error', 'Action inconnue');
  END IF;

  RETURN jsonb_build_object('success', true);
END;
$$;


-- ---------------------------------------------
-- 4. Invitations
-- ---------------------------------------------
-- « Speaker responds to own invitations » ne contrôlait que speaker_id : un
-- locuteur changeait project_id vers un projet privé, passait en accepted et
-- repoussait expires_at (0 → 413 phrases lisibles en test). Réponse
-- désormais par RPC, sur le seul statut.
DROP POLICY IF EXISTS "Speaker responds to own invitations" ON public.project_invitations;

CREATE OR REPLACE FUNCTION public.respond_to_invitation(
  p_invitation_id UUID,
  p_accept BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inv public.project_invitations%ROWTYPE;
BEGIN
  SELECT * INTO v_inv FROM public.project_invitations pi
    WHERE pi.id = p_invitation_id AND pi.speaker_id = auth.uid()
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Invitation introuvable');
  END IF;

  IF v_inv.status = 'accepted' AND p_accept THEN
    RETURN jsonb_build_object('success', true, 'status', 'accepted');
  END IF;
  IF v_inv.status <> 'pending' THEN
    RETURN jsonb_build_object('error', 'Cette invitation n''est plus valable');
  END IF;
  IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at < now() THEN
    UPDATE public.project_invitations pi SET status = 'expired' WHERE pi.id = p_invitation_id;
    RETURN jsonb_build_object('error', 'Cette invitation a expiré');
  END IF;

  UPDATE public.project_invitations pi
    SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END,
        responded_at = now()
    WHERE pi.id = p_invitation_id;

  RETURN jsonb_build_object('success', true,
    'status', CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END);
END;
$$;

-- Les gestionnaires lisent les invitations ; ils les créent, annulent et
-- relancent via les Edge Functions (rate limit, max_speakers, tarif, délai de
-- relance). L'écriture directe contournait tous ces contrôles.
DROP POLICY IF EXISTS "Project managers manage invitations" ON public.project_invitations;
DROP POLICY IF EXISTS "Project managers read invitations" ON public.project_invitations;
CREATE POLICY "Project managers read invitations" ON public.project_invitations
  FOR SELECT USING (public.can_manage_project(project_id));

REVOKE INSERT, UPDATE, DELETE ON public.project_invitations FROM anon, authenticated;

-- Une invitation en attente périmée n'ouvre plus l'accès aux phrases.
CREATE OR REPLACE FUNCTION public.has_invitation_for_project(p_project_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.project_invitations pi
    WHERE pi.project_id = p_project_id
      AND pi.speaker_id = auth.uid()
      AND (
        pi.status = 'accepted'
        OR (pi.status = 'pending' AND (pi.expires_at IS NULL OR pi.expires_at > now()))
      )
  );
$$;


-- ---------------------------------------------
-- 5. Storage
-- ---------------------------------------------
-- Chemins :
--   audio-raw        <project_id>/<session_id>/<phrase_id>.webm
--   audio-processed  audio-processed/<project_id>/<recording_id>.wav
--   exports          exports/<project_id>/<export_id>_<format>[_partNN].zip
--   speaker-samples  <speaker_id>/sample.webm (public en lecture, assumé)
-- Comparaisons en texte (::text) : un nom mal formé ne doit pas faire
-- échouer la requête sur un cast UUID.

DROP POLICY IF EXISTS "Anon select audio-raw for TUS" ON storage.objects;
DROP POLICY IF EXISTS "Anon update audio-raw for TUS" ON storage.objects;
DROP POLICY IF EXISTS "Anonymous upload to audio-raw" ON storage.objects;
DROP POLICY IF EXISTS "Locuteurs anonymes upload audio-raw" ON storage.objects;
DROP POLICY IF EXISTS "Clients read raw audio" ON storage.objects;
DROP POLICY IF EXISTS "Clients read processed audio" ON storage.objects;
DROP POLICY IF EXISTS "Clients read exports" ON storage.objects;
DROP POLICY IF EXISTS "Speakers select own audio-raw" ON storage.objects;
DROP POLICY IF EXISTS "Speakers update own audio-raw" ON storage.objects;
DROP POLICY IF EXISTS "Speakers upload audio-raw" ON storage.objects;
DROP POLICY IF EXISTS "Speakers upload own sample" ON storage.objects;
DROP POLICY IF EXISTS "Speakers update own sample" ON storage.objects;
DROP POLICY IF EXISTS "Speakers delete own sample" ON storage.objects;

-- Le fichier appartient-il à une session du locuteur connecté, sur ce projet ?
CREATE OR REPLACE FUNCTION public.owns_raw_audio_path(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.recording_sessions rs
    WHERE rs.speaker_id = auth.uid()
      AND rs.project_id::text = (storage.foldername(p_name))[1]
      AND rs.id::text = (storage.foldername(p_name))[2]
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_project_path(p_project_text TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id::text = p_project_text AND public.can_manage_project(p.id)
  );
$$;

-- audio-raw : le locuteur dépose et relit ses prises ; l'équipe du projet lit.
CREATE POLICY "audio-raw : le locuteur écrit ses prises" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'audio-raw' AND public.owns_raw_audio_path(name));
CREATE POLICY "audio-raw : le locuteur reprend ses envois" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'audio-raw' AND public.owns_raw_audio_path(name))
  WITH CHECK (bucket_id = 'audio-raw' AND public.owns_raw_audio_path(name));
CREATE POLICY "audio-raw : lecture locuteur et équipe" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'audio-raw'
    AND (public.owns_raw_audio_path(name)
         OR public.can_manage_project_path((storage.foldername(name))[1]))
  );

-- audio-processed : écrit par le serveur QC (service_role) ; lu par l'équipe
-- du projet et par le locuteur pour ses propres prises.
CREATE POLICY "audio-processed : lecture locuteur et équipe" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'audio-processed'
    AND (
      public.can_manage_project_path((storage.foldername(name))[2])
      OR EXISTS (
        SELECT 1 FROM public.recordings r
        JOIN public.recording_sessions rs ON rs.id = r.session_id
        WHERE r.processed_storage_path = storage.objects.name
          AND rs.speaker_id = auth.uid()
      )
    )
  );

-- exports : propriétaire du projet et admin seulement (pas les gestionnaires,
-- règle de la migration 060). Passe par une fonction : dans une sous-requête
-- sur projects, `name` désignerait projects.name et non le chemin du fichier.
CREATE OR REPLACE FUNCTION public.owns_project_path(p_project_text TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id::text = p_project_text
      AND (p.owner_id = auth.uid() OR public.is_admin())
  );
$$;

CREATE POLICY "exports : lecture propriétaire" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'exports' AND public.owns_project_path((storage.foldername(name))[2]));

-- speaker-samples : chacun son dossier.
CREATE POLICY "speaker-samples : le locuteur dépose le sien" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'speaker-samples' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "speaker-samples : le locuteur remplace le sien" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'speaker-samples' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'speaker-samples' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "speaker-samples : le locuteur supprime le sien" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'speaker-samples' AND (storage.foldername(name))[1] = auth.uid()::text);


-- ---------------------------------------------
-- 6. Fonctions qui exposent les locuteurs : contrôle de l'appelant
-- ---------------------------------------------
-- Appelables jusqu'ici par un visiteur anonyme (droit EXECUTE par défaut) et
-- sans aucun contrôle : nom, date de naissance et ville de chaque locuteur.
-- Corps inchangés (repris de la base), seule une garde est ajoutée en tête,
-- avec un search_path fixé.

-- list_speakers
CREATE OR REPLACE FUNCTION public.list_speakers(p_search text DEFAULT NULL::text, p_lang text DEFAULT NULL::text, p_gender text DEFAULT NULL::text, p_certified_only boolean DEFAULT false, p_favorites_only boolean DEFAULT false, p_limit integer DEFAULT 60, p_offset integer DEFAULT 0)
 RETURNS TABLE(speaker_id uuid, full_name text, avatar_url text, city text, gender text, languages text[], dialects jsonb, reliability_score double precision, is_certified boolean, total_recordings integer, total_validated integer, is_favorite boolean, sample_storage_path text, sample_duration_seconds double precision, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
BEGIN
  IF NOT public.is_client_or_admin() THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    sp.id AS speaker_id,
    pr.full_name,
    sp.avatar_url,
    sp.city,
    sp.gender,
    sp.languages,
    sp.dialects,
    sp.reliability_score,
    sp.is_certified,
    sp.total_recordings,
    sp.total_validated,
    EXISTS (
      SELECT 1 FROM public.client_favorite_speakers fav
      WHERE fav.client_id = auth.uid() AND fav.speaker_id = sp.id
    ) AS is_favorite,
    sp.sample_storage_path,
    sp.sample_duration_seconds,
    sp.created_at
  FROM public.speaker_profiles sp
  JOIN public.profiles pr ON pr.id = sp.id
  WHERE sp.is_available = TRUE
    AND (p_search IS NULL OR p_search = ''
         OR pr.full_name ILIKE '%' || p_search || '%'
         OR sp.city ILIKE '%' || p_search || '%')
    AND (p_lang IS NULL OR p_lang = '' OR p_lang = ANY(sp.languages))
    AND (p_gender IS NULL OR p_gender = '' OR sp.gender = p_gender)
    AND (p_certified_only IS FALSE OR sp.is_certified = TRUE)
    AND (
      p_favorites_only IS FALSE
      OR EXISTS (
        SELECT 1 FROM public.client_favorite_speakers fav
        WHERE fav.client_id = auth.uid() AND fav.speaker_id = sp.id
      )
    )
  ORDER BY sp.reliability_score DESC, sp.total_validated DESC, sp.created_at DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$function$;

-- get_speaker_detail
CREATE OR REPLACE FUNCTION public.get_speaker_detail(p_speaker_id uuid)
 RETURNS TABLE(speaker_id uuid, full_name text, avatar_url text, city text, country text, gender text, date_of_birth date, bio text, languages text[], dialects jsonb, reliability_score double precision, is_certified boolean, total_recordings integer, total_validated integer, total_duration_seconds double precision, is_favorite boolean, shared_projects_count integer, sample_storage_path text, sample_duration_seconds double precision, sample_recorded_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
BEGIN
  IF NOT public.is_client_or_admin() THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    sp.id,
    pr.full_name,
    sp.avatar_url,
    sp.city,
    sp.country,
    sp.gender,
    sp.date_of_birth,
    sp.bio,
    sp.languages,
    sp.dialects,
    sp.reliability_score,
    sp.is_certified,
    sp.total_recordings,
    sp.total_validated,
    sp.total_duration_seconds,
    EXISTS (
      SELECT 1 FROM public.client_favorite_speakers fav
      WHERE fav.client_id = auth.uid() AND fav.speaker_id = sp.id
    ) AS is_favorite,
    (
      SELECT COUNT(DISTINCT rs.project_id)::INT
      FROM public.recording_sessions rs
      JOIN public.projects pj ON pj.id = rs.project_id
      WHERE rs.speaker_id = sp.id
        AND pj.owner_id = auth.uid()
    ) AS shared_projects_count,
    sp.sample_storage_path,
    sp.sample_duration_seconds,
    sp.sample_recorded_at,
    sp.created_at
  FROM public.speaker_profiles sp
  JOIN public.profiles pr ON pr.id = sp.id
  WHERE sp.id = p_speaker_id
    AND sp.is_available = TRUE;
END;
$function$;

-- match_speakers_for_project
CREATE OR REPLACE FUNCTION public.match_speakers_for_project(p_project_id uuid, p_search text DEFAULT NULL::text, p_filter_gender text DEFAULT NULL::text, p_filter_certified boolean DEFAULT false)
 RETURNS TABLE(speaker_id uuid, full_name text, avatar_url text, city text, gender text, languages text[], dialects jsonb, reliability_score double precision, is_certified boolean, total_validated integer, match_score integer, invitation_status text, has_active_session boolean, sample_storage_path text, sample_duration_seconds double precision)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
DECLARE
  v_project RECORD;
BEGIN
  IF NOT public.can_manage_project(p_project_id) THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  SELECT
    p.required_languages,
    p.required_dialects,
    p.required_gender,
    p.owner_id
  INTO v_project
  FROM public.projects p
  WHERE p.id = p_project_id;

  IF v_project IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH speakers_filtered AS (
    SELECT
      sp.id,
      pr.full_name,
      sp.avatar_url,
      sp.city,
      sp.gender,
      sp.languages,
      sp.dialects,
      sp.reliability_score,
      sp.is_certified,
      sp.total_validated,
      sp.sample_storage_path,
      sp.sample_duration_seconds
    FROM public.speaker_profiles sp
    JOIN public.profiles pr ON pr.id = sp.id
    WHERE sp.is_available = TRUE
      AND (p_search IS NULL OR p_search = ''
           OR pr.full_name ILIKE '%' || p_search || '%'
           OR sp.city ILIKE '%' || p_search || '%')
      AND (p_filter_gender IS NULL OR p_filter_gender = ''
           OR sp.gender = p_filter_gender)
      AND (p_filter_certified IS FALSE OR sp.is_certified = TRUE)
  ),
  scored AS (
    SELECT
      sf.*,
      CASE
        WHEN v_project.required_languages IS NULL OR cardinality(v_project.required_languages) = 0 THEN 20
        WHEN sf.languages @> v_project.required_languages THEN 40
        WHEN sf.languages && v_project.required_languages THEN 20
        ELSE 0
      END AS lang_score,
      CASE
        WHEN v_project.required_gender IS NULL OR v_project.required_gender = 'any' THEN 10
        WHEN sf.gender = v_project.required_gender THEN 10
        ELSE 0
      END AS gender_score,
      CASE
        WHEN v_project.required_dialects IS NULL OR cardinality(v_project.required_dialects) = 0 THEN 10
        WHEN sf.dialects IS NOT NULL AND sf.dialects != '{}'::jsonb THEN 20
        ELSE 0
      END AS dialect_score,
      LEAST(20, GREATEST(0, ROUND(sf.reliability_score * 20)::INT)) AS reliability_pts,
      CASE
        WHEN EXISTS (
          SELECT 1 FROM public.recordings r
          JOIN public.recording_sessions rs ON rs.id = r.session_id
          WHERE rs.speaker_id = sf.id
            AND r.is_valid = TRUE
            AND r.uploaded_at >= now() - interval '30 days'
        ) THEN 10
        ELSE 0
      END AS recent_activity_score
    FROM speakers_filtered sf
  )
  SELECT
    s.id AS speaker_id,
    s.full_name,
    s.avatar_url,
    s.city,
    s.gender,
    s.languages,
    s.dialects,
    s.reliability_score,
    s.is_certified,
    s.total_validated,
    (s.lang_score + s.gender_score + s.dialect_score + s.reliability_pts + s.recent_activity_score)::INT AS match_score,
    (
      SELECT pi.status
      FROM public.project_invitations pi
      WHERE pi.project_id = p_project_id AND pi.speaker_id = s.id
      ORDER BY pi.created_at DESC
      LIMIT 1
    ) AS invitation_status,
    EXISTS (
      SELECT 1 FROM public.recording_sessions rs
      WHERE rs.speaker_id = s.id
        AND rs.project_id = p_project_id
        AND rs.status IN ('pending', 'active')
    ) AS has_active_session,
    s.sample_storage_path,
    s.sample_duration_seconds
  FROM scored s
  ORDER BY match_score DESC, s.reliability_score DESC;
END;
$function$;

-- get_available_projects
CREATE OR REPLACE FUNCTION public.get_available_projects(p_speaker_id uuid)
 RETURNS TABLE(project_id uuid, project_name text, language_label text, target_language text, usage_type text, rate_per_hour_fcfa integer, is_public boolean, phrase_count bigint, funding_source text, invitation_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
BEGIN
  IF p_speaker_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    p.id AS project_id,
    p.name AS project_name,
    p.language_label,
    p.target_language,
    p.usage_type,
    p.rate_per_hour_fcfa,
    p.is_public,
    COUNT(DISTINCT ph.id) AS phrase_count,
    p.funding_source,
    pi.status AS invitation_status
  FROM public.projects p
  JOIN public.speaker_profiles sp ON sp.id = p_speaker_id
  LEFT JOIN public.phrases ph ON ph.project_id = p.id
  LEFT JOIN public.project_invitations pi
    ON pi.project_id = p.id AND pi.speaker_id = p_speaker_id
  WHERE p.status = 'active'
    AND (
      (
        p.is_public = TRUE
        AND (p.required_languages = '{}' OR sp.languages && p.required_languages)
        AND (p.required_gender IS NULL OR p.required_gender = 'any'
             OR p.required_gender = sp.gender)
      )
      OR (
        pi.speaker_id = p_speaker_id
        AND pi.status IN ('pending', 'accepted')
      )
    )
  GROUP BY p.id, p.name, p.language_label, p.target_language, p.usage_type,
           p.rate_per_hour_fcfa, p.is_public, p.funding_source, pi.status;
END;
$function$;


-- ---------------------------------------------
-- 7. Droits EXECUTE
-- ---------------------------------------------
-- Par défaut Postgres et Supabase donnent EXECUTE à PUBLIC/anon/authenticated
-- sur toute fonction. Un visiteur anonyme lisait ainsi le secret HMAC des
-- webhooks (_webhook_hmac_secret) et anonymisait n'importe quel locuteur
-- (anonymize_speaker). Principe désormais : rien n'est exécutable sauf liste
-- explicite. Les fonctions trigger n'ont pas besoin de ce droit.

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Prédicats lus par les policies RLS : la policy s'évalue avec les droits de
-- l'appelant, y compris anon (ils renvoient faux sans session).
GRANT EXECUTE ON FUNCTION
  public.is_admin(),
  public.is_client_or_admin(),
  public.is_approved_speaker(),
  public.can_manage_project(UUID),
  public.is_project_manager(UUID),
  public.owns_project(UUID),
  public.has_invitation_for_project(UUID),
  public.owns_raw_audio_path(TEXT),
  public.can_manage_project_path(TEXT),
  public.owns_project_path(TEXT),
  public._is_trusted_caller()
TO anon, authenticated;

-- Inscription (avant d'avoir un compte).
GRANT EXECUTE ON FUNCTION
  public.get_access_invitation(TEXT),
  public.is_email_whitelisted(TEXT)
TO anon, authenticated;

-- RPC appelées par l'application connectée. Chacune contrôle elle-même
-- l'appelant (can_manage_project, is_admin, auth.uid()…).
GRANT EXECUTE ON FUNCTION
  public.add_manual_subtopic(UUID, TEXT, TEXT, INTEGER),
  public.add_project_manager(UUID, TEXT, TEXT),
  public.remove_project_manager(UUID, UUID),
  public.list_project_managers(UUID),
  public.admin_list_users(TEXT, TEXT, TEXT, INTEGER, INTEGER),
  public.admin_user_detail(UUID),
  public.admin_process_withdrawal(UUID, TEXT, TEXT),
  public.cancel_subtopic_generation(UUID),
  public.validate_subtopic(UUID),
  public.unvalidate_subtopic(UUID),
  public.claim_next_phrases(UUID, INTEGER),
  public.release_phrase_claim(UUID, UUID),
  public.get_available_projects(UUID),
  public.get_speaker_detail(UUID),
  public.list_speakers(TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN, INTEGER, INTEGER),
  public.match_speakers_for_project(UUID, TEXT, TEXT, BOOLEAN),
  public.give_project_consent(UUID),
  public.respond_to_invitation(UUID, BOOLEAN),
  public.my_project_hours(),
  public.project_coverage(UUID),
  public.project_hours_stats(UUID),
  public.project_speaker_names(UUID),
  public.submit_feedback(TEXT, TEXT, TEXT, TEXT),
  public.retry_recording(UUID),
  public.delete_recording(UUID),
  public.review_recording(UUID, TEXT, TEXT)
TO authenticated;

-- Fonctions futures : plus d'EXECUTE automatique pour anon. (authenticated
-- garde le défaut Supabase ; une fonction interne doit être révoquée
-- explicitement — voir CLAUDE.md.)
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;


-- ---------------------------------------------
-- 8. search_path des fonctions SECURITY DEFINER qui n'en avaient pas
-- ---------------------------------------------
-- Sans search_path fixé, une fonction SECURITY DEFINER résout les noms non
-- qualifiés selon le search_path de l'appelant.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prosecdef
      AND p.proconfig IS NULL
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', r.sig);
  END LOOP;
END $$;
