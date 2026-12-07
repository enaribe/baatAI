-- Scénarios de droits des migrations 060 (gestionnaires) et 061 (heures,
-- consentement, locuteurs en attente). Base LOCALE uniquement :
--   npx supabase start            (ou db reset pour repartir d'une base vierge)
--   docker exec -i supabase_db_baatAI psql -U postgres < supabase/tests/060_061_roles.sql 2>&1 | grep -E "ok|ÉCHEC|ERROR"
-- Chaque contrôle affiche « ok » ou « ÉCHEC ». Tout se passe dans une
-- transaction annulée à la fin : la base reste propre.

\set QUIET on
\pset tuples_only on
\pset format unaligned
\set ON_ERROR_ROLLBACK on
BEGIN;

-- Changement d'utilisateur : rôle authenticated + JWT simulé (auth.uid()).
\set as_admin   'RESET ROLE; SET LOCAL request.jwt.claims = ''{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}''; SET LOCAL ROLE authenticated;'
\set as_unchk   'RESET ROLE; SET LOCAL request.jwt.claims = ''{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}''; SET LOCAL ROLE authenticated;'
\set as_asso    'RESET ROLE; SET LOCAL request.jwt.claims = ''{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}''; SET LOCAL ROLE authenticated;'
\set as_inconnu 'RESET ROLE; SET LOCAL request.jwt.claims = ''{"sub":"00000000-0000-0000-0000-0000000000c3","role":"authenticated"}''; SET LOCAL ROLE authenticated;'
\set as_spk1    'RESET ROLE; SET LOCAL request.jwt.claims = ''{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}''; SET LOCAL ROLE authenticated;'
\set as_root    'RESET ROLE;'

-- ---------- Jeu de données ----------
INSERT INTO public.allowed_emails (email, role, source) VALUES
  ('admin@test.sn', 'admin', 'manual'), ('unchk@test.sn', 'client', 'manual'),
  ('asso@test.sn', 'client', 'manual'), ('inconnu@test.sn', 'client', 'manual'),
  ('spk1@test.sn', 'speaker', 'manual'), ('spk2@test.sn', 'speaker', 'manual');

INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@test.sn',   '{"full_name":"Admin"}', now(), now()),
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'unchk@test.sn',   '{"full_name":"UNCHK"}', now(), now()),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'asso@test.sn',    '{"full_name":"Asso Wolof"}', now(), now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inconnu@test.sn', '{"full_name":"Inconnu"}', now(), now()),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'spk1@test.sn',    '{"full_name":"Awa"}', now(), now());

SELECT CASE WHEN (SELECT count(*) FROM public.profiles WHERE id::text LIKE '00000000-0000-0000-0000-0000000000%') = 5
  THEN 'ok' ELSE 'ÉCHEC' END || ' — profils créés par handle_new_user (rôles de la whitelist)';

INSERT INTO public.speaker_profiles (id, gender, languages, dialects)
  VALUES ('00000000-0000-0000-0000-0000000000e1', 'female', '{wol}', '{"wol":["Cayor"]}');

INSERT INTO public.projects (id, owner_id, name, target_language, status, consent_required, consent_text)
  VALUES ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000c1',
          'BAAT wolof', 'wol', 'active', true, 'J''accepte la licence ouverte.');

INSERT INTO public.phrases (id, project_id, position, content) VALUES
  ('22222222-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 1, 'Naka nga def'),
  ('22222222-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 2, 'Maa ngi fi rekk'),
  ('22222222-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 3, 'Jërëjëf');

INSERT INTO public.recording_sessions (id, project_id, speaker_id)
  VALUES ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000e1');

-- r1 : 4 s validé · r2 : 6 s validé mais refusé par le client · r3 : 5 s pas encore traité
INSERT INTO public.recordings (id, session_id, project_id, phrase_id, raw_storage_path, duration_seconds, processing_status, is_valid, client_review) VALUES
  ('44444444-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', '22222222-0000-0000-0000-000000000001', 'a/1.webm', 4, 'completed', true, NULL),
  ('44444444-0000-0000-0000-000000000002', '33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', '22222222-0000-0000-0000-000000000002', 'a/2.webm', 6, 'completed', true, 'rejected'),
  ('44444444-0000-0000-0000-000000000003', '33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', '22222222-0000-0000-0000-000000000003', 'a/3.webm', 5, 'pending',   NULL, NULL);

-- ---------- Ajout du gestionnaire ----------
:as_asso
SELECT CASE WHEN public.add_project_manager('11111111-1111-1111-1111-111111111111', 'asso@test.sn', 'x') ? 'error'
  THEN 'ok' ELSE 'ÉCHEC' END || ' — un non-propriétaire ne peut pas se nommer gestionnaire';

:as_unchk
SELECT CASE WHEN public.add_project_manager('11111111-1111-1111-1111-111111111111', 'spk1@test.sn', 'x') ? 'error'
  THEN 'ok' ELSE 'ÉCHEC' END || ' — un locuteur ne peut pas devenir gestionnaire';
SELECT CASE WHEN (public.add_project_manager('11111111-1111-1111-1111-111111111111', 'ASSO@test.sn ', 'Asso Wolof') ->> 'success') = 'true'
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le propriétaire ajoute l''association (email insensible à la casse)';
SELECT CASE WHEN jsonb_array_length(public.list_project_managers('11111111-1111-1111-1111-111111111111') -> 'data') = 1
  THEN 'ok' ELSE 'ÉCHEC' END || ' — list_project_managers renvoie l''association';

-- ---------- Ce que voit l'association (gestionnaire) ----------
:as_asso
SELECT CASE WHEN public.can_manage_project('11111111-1111-1111-1111-111111111111') THEN 'ok' ELSE 'ÉCHEC' END
  || ' — can_manage_project vrai pour le gestionnaire';
SELECT CASE WHEN (SELECT count(*) FROM public.projects WHERE id = '11111111-1111-1111-1111-111111111111') = 1
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le gestionnaire lit le projet';
SELECT CASE WHEN (SELECT count(*) FROM public.recordings WHERE project_id = '11111111-1111-1111-1111-111111111111') = 3
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le gestionnaire lit les 3 enregistrements';
SELECT CASE WHEN (SELECT count(*) FROM public.recording_sessions WHERE project_id = '11111111-1111-1111-1111-111111111111') = 1
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le gestionnaire lit les sessions';
INSERT INTO public.phrases (project_id, position, content) VALUES ('11111111-1111-1111-1111-111111111111', 4, 'Ba beneen yoon');
SELECT CASE WHEN (SELECT count(*) FROM public.phrases WHERE project_id = '11111111-1111-1111-1111-111111111111') = 4
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le gestionnaire ajoute une phrase';

WITH s AS (SELECT public.project_hours_stats('11111111-1111-1111-1111-111111111111') AS j)
SELECT CASE WHEN (j #>> '{totals,recorded_seconds}')::numeric = 10
             AND (j #>> '{totals,validated_seconds}')::numeric = 4
             AND (j #>> '{totals,speakers}')::int = 1
             AND j #>> '{by_region,0,region}' = 'Cayor'
             AND j #>> '{by_gender,0,gender}' = 'female'
  THEN 'ok' ELSE 'ÉCHEC (' || j::text || ')' END
  || ' — heures : 10 s enregistrées, 4 s validées (le refus client compte pas), région et genre'
FROM s;

SELECT CASE WHEN (public.review_recording('44444444-0000-0000-0000-000000000001', 'approved', NULL) ->> 'error') IS NULL
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le gestionnaire peut valider un enregistrement (review_recording)';

-- Ce qui reste interdit au gestionnaire
DO $$ BEGIN
  INSERT INTO public.exports (project_id, format) VALUES ('11111111-1111-1111-1111-111111111111', 'ljspeech');
  RAISE NOTICE 'ÉCHEC — le gestionnaire a pu lancer un export';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok — le gestionnaire ne peut pas exporter';
END $$;
UPDATE public.projects SET name = 'piraté' WHERE id = '11111111-1111-1111-1111-111111111111';
DELETE FROM public.projects WHERE id = '11111111-1111-1111-1111-111111111111';
:as_root
SELECT CASE WHEN (SELECT name FROM public.projects WHERE id = '11111111-1111-1111-1111-111111111111') = 'BAAT wolof'
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le gestionnaire ne peut ni renommer ni supprimer le projet';
:as_asso
SELECT CASE WHEN public.add_project_manager('11111111-1111-1111-1111-111111111111', 'inconnu@test.sn', 'x') ? 'error'
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le gestionnaire ne peut pas nommer d''autres gestionnaires';

-- ---------- Un compte sans lien avec le projet ----------
:as_inconnu
SELECT CASE WHEN NOT public.can_manage_project('11111111-1111-1111-1111-111111111111') THEN 'ok' ELSE 'ÉCHEC' END
  || ' — can_manage_project faux pour un inconnu';
SELECT CASE WHEN (SELECT count(*) FROM public.projects WHERE id = '11111111-1111-1111-1111-111111111111') = 0
  THEN 'ok' ELSE 'ÉCHEC' END || ' — un inconnu ne voit pas le projet';
SELECT CASE WHEN (SELECT count(*) FROM public.recordings) = 0 THEN 'ok' ELSE 'ÉCHEC' END
  || ' — un inconnu ne voit aucun enregistrement';
SELECT CASE WHEN (SELECT count(*) FROM public.project_members) = 0 THEN 'ok' ELSE 'ÉCHEC' END
  || ' — un inconnu ne voit pas la liste des gestionnaires';
SELECT CASE WHEN public.project_hours_stats('11111111-1111-1111-1111-111111111111') ? 'error'
  THEN 'ok' ELSE 'ÉCHEC' END || ' — un inconnu n''a pas les heures';
SELECT CASE WHEN (public.review_recording('44444444-0000-0000-0000-000000000001', 'rejected', 'non') ->> 'error') IS NOT NULL
  THEN 'ok' ELSE 'ÉCHEC' END || ' — un inconnu ne peut pas juger un enregistrement';
DO $$ BEGIN
  INSERT INTO public.project_members (project_id, user_id, role)
    VALUES ('11111111-1111-1111-1111-111111111111', auth.uid(), 'manager');
  RAISE NOTICE 'ÉCHEC — un inconnu s''est inscrit lui-même gestionnaire';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok — impossible de s''ajouter soi-même dans project_members';
END $$;

-- ---------- Le propriétaire garde la main ----------
:as_unchk
DO $$ BEGIN
  INSERT INTO public.exports (project_id, format) VALUES ('11111111-1111-1111-1111-111111111111', 'ljspeech');
  RAISE NOTICE 'ok — le propriétaire peut exporter';
EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'ÉCHEC — export propriétaire refusé : %', SQLERRM;
END $$;

-- ---------- Locuteur : heures et consentement ----------
:as_spk1
WITH h AS (SELECT public.my_project_hours() AS j)
SELECT CASE WHEN (j #>> '{0,recorded_seconds}')::numeric = 10 AND (j #>> '{0,validated_seconds}')::numeric = 4
  THEN 'ok' ELSE 'ÉCHEC (' || j::text || ')' END || ' — my_project_hours du locuteur'
FROM h;
SELECT CASE WHEN (public.give_project_consent('11111111-1111-1111-1111-111111111111') ->> 'error') IS NULL
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le locuteur donne son consentement';
SELECT CASE WHEN (SELECT accepted_text FROM public.project_consents
                   WHERE project_id = '11111111-1111-1111-1111-111111111111') = 'J''accepte la licence ouverte.'
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le texte accepté est conservé';
:as_inconnu
SELECT CASE WHEN (public.give_project_consent('11111111-1111-1111-1111-111111111111') ->> 'error') IS NOT NULL
  THEN 'ok' ELSE 'ÉCHEC' END || ' — un non-locuteur ne peut pas consentir';

-- ---------- Locuteur en attente → invitation à l'inscription ----------
:as_root
INSERT INTO public.project_pending_speakers (project_id, email, added_by)
  VALUES ('11111111-1111-1111-1111-111111111111', 'spk2@test.sn', '00000000-0000-0000-0000-0000000000c2');
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'Spk2@Test.sn', '{"full_name":"Moussa"}', now(), now());
INSERT INTO public.speaker_profiles (id, languages) VALUES ('00000000-0000-0000-0000-0000000000e2', '{wol}');
SELECT CASE WHEN EXISTS (SELECT 1 FROM public.project_invitations
                          WHERE speaker_id = '00000000-0000-0000-0000-0000000000e2' AND status = 'pending')
             AND NOT EXISTS (SELECT 1 FROM public.project_pending_speakers WHERE email = 'spk2@test.sn')
  THEN 'ok' ELSE 'ÉCHEC' END || ' — l''email en attente devient une invitation à la création du profil locuteur';

-- ---------- Retrait du gestionnaire ----------
:as_unchk
SELECT CASE WHEN (public.remove_project_manager('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000c2') ->> 'error') IS NULL
  THEN 'ok' ELSE 'ÉCHEC' END || ' — le propriétaire retire l''association';
:as_asso
SELECT CASE WHEN (SELECT count(*) FROM public.projects WHERE id = '11111111-1111-1111-1111-111111111111') = 0
  THEN 'ok' ELSE 'ÉCHEC' END || ' — une fois retirée, l''association ne voit plus le projet';

:as_root
ROLLBACK;
