# Daandé

Plateforme SaaS de création de datasets vocaux pour langues africaines (Wolof, Pulaar, Sereer, Bambara). Les clients (entreprises, chercheurs) créent des projets et fournissent des phrases — uploadées, importées-traduites, ou générées par IA. Des locuteurs rémunérés les lisent phrase par phrase depuis leur téléphone. La plateforme vérifie la qualité audio, fait valider par les pairs, et exporte des datasets prêts pour l'entraînement de modèles ASR/TTS.

**La plateforme est en accès beta contrôlé** : l'inscription passe par une demande d'accès validée par un admin, ou par une whitelist d'emails.

## Stack
- React 19, Vite 8, TypeScript strict
- TailwindCSS v4 (tokens custom dans `src/styles/design-tokens.css`)
- Supabase (auth, PostgreSQL, Storage S3, Edge Functions Deno, Database Webhooks, Realtime)
- tus-js-client pour les uploads resumable
- React Router v7 (lazy-loading par route)
- lucide-react pour les icônes
- Google Gemini (`gemini-flash-latest`) pour la génération de phrases et la traduction
- Déploiement : Vercel (front) + Supabase (backend) + Railway (serveur Python QC)

## Commands
- `npm run dev` : Serveur de dev (port 5173)
- `npm run build` : Build production (`tsc -b && vite build`) — **lancer après chaque implémentation**
- `npm run lint` : ESLint
- `npm test` : Suite Vitest — **lancer après toute modification des quotas, du wallet ou du parsing**
- `npm run test:watch` : Tests en mode watch
- `npx supabase db push` : Appliquer les migrations
- `npx supabase functions deploy <nom>` : Déployer une Edge Function
- `npx supabase functions serve` : Edge Functions en local

## Les trois espaces produit

Le produit se divise en trois espaces distincts, chacun avec son layout, ses routes et son rôle :

| Espace | Rôle | Layout | Préfixe de route |
|---|---|---|---|
| **Client** | Crée des projets, fournit les phrases, recrute des locuteurs, exporte les datasets | `AppLayout` | `/dashboard`, `/project/*`, `/speakers/*` |
| **Locuteur** | Enregistre des phrases, valide celles des pairs, gère son wallet et ses retraits | `SpeakerLayout` | `/speaker/*` |
| **Admin** | Gère les accès beta, les utilisateurs, les retraits, les feedbacks | `AdminLayout` | `/admin/*` |

Le rôle vit dans `profiles.role` (`client` / `speaker` / `admin`). `ProtectedRoute` filtre par `allowedRoles`.

**Rôles sur un projet** (migration 060) : `owner` (`projects.owner_id`, ex. l'UNCHK), `manager` (ligne dans `project_members`, ex. une association : corpus, locuteurs, revue, heures — **ni export, ni paramètres, ni suppression**) et `admin`. Une seule fonction SQL décide : `can_manage_project(project_id)` ; miroir Edge Functions `_shared/project-access.ts` ; miroir front `use-project-role.ts`. **Ne jamais réécrire un contrôle `owner_id = auth.uid()`** : passer par ces fonctions, sinon les gestionnaires perdent l'accès.

## Architecture

```
src/
├── components/
│   ├── ui/            # Génériques réutilisables, ZÉRO logique métier
│   │                  # button, input, card, badge, select, textarea, field, stepper,
│   │                  # progress-bar, skeleton, toast, confirm-modal, audio-player,
│   │                  # waveform, static-waveform, logo, theme-toggle
│   ├── layout/        # app-layout (client), speaker-layout, admin-layout, public-layout
│   ├── recruitment/   # Recrutement de locuteurs : recruitment-panel, invite-drawer
│   │                  # (suggestions, voir 074), sent-tab, team-tab
│   └── [métier]       # subtopics-panel, phrase-list, drafts-table, export-panel,
│                      # recording-list, project-card, stat-card, voice-sample-section...
├── pages/             # 1 fichier par route, kebab-case
│   └── admin/         # Pages admin regroupées
├── hooks/             # 34 hooks custom (voir section Hooks)
├── lib/
│   ├── supabase.ts    # Client Supabase singleton (NON typé — voir Types)
│   ├── upload.ts      # Upload TUS resumable (chunkSize 6MB)
│   ├── text-parser.ts # Parse fichier texte en phrases
│   ├── quotas.ts      # Limites génération IA (DUPLIQUÉ — voir Quotas)
│   ├── languages.ts   # Langues supportées (ISO 639-3)
│   ├── auth-errors.ts # Traduction FR des erreurs Supabase Auth
│   └── qc-translations.ts # Traduction FR des rejection_reasons du serveur Python
├── types/
│   ├── database.ts           # Types métier écrits à la main (union types stricts)
│   └── supabase-generated.ts # Types générés par la CLI Supabase
├── contexts/
│   ├── auth-context.tsx
│   └── toast-context.tsx
└── styles/
    ├── design-tokens.css
    └── animations.css

supabase/
├── migrations/        # 72 migrations SQL numérotées, append-only
└── functions/
    ├── _shared/       # Helpers partagés — TOUJOURS regarder ici avant d'écrire du neuf
    │   ├── admin-check.ts   # requireAdmin(req) — validation JWT + rôle
    │   ├── cors.ts          # buildCorsHeaders, handlePreflight
    │   ├── email.ts         # Envoi d'emails transactionnels
    │   ├── gemini.ts        # callGeminiJSON, callWithRetry, runWithConcurrency
    │   ├── quotas.ts        # Copie Deno de lib/quotas.ts
    │   ├── invitations.ts   # createOrReopenInvitation : crée ou rouvre une invitation
    │   └── rate-limit-db.ts # Rate limiting persisté en base (seul limiteur : l'ancien en mémoire repartait de zéro à chaque instance)
    └── [23 fonctions]/
```

## Conventions code
- Named exports uniquement, jamais de default export
- Fichiers en kebab-case, composants en PascalCase
- Tailwind uniquement pour le style, CSS custom réservé aux animations complexes et gradients
- Types TypeScript stricts, **jamais de `any`** (le codebase en compte actuellement zéro — garder ainsi)
- **Jamais de `console.log`** en production (zéro actuellement). `console.error` autorisé dans les Edge Functions
- Chaque composant dans son propre fichier, props typées par une `interface` (pas de `type` inline)
- Hooks custom préfixés par `use`
- Erreurs gérées explicitement (try/catch), jamais silencieuses. Seule exception tolérée : accès `localStorage`
- Les secrets sont dans `.env`, JAMAIS dans le code
- Git commits en français : "feat: ajout page dashboard", "fix: correction upload"
- Textes UI en français, y compris les messages d'erreur renvoyés par les Edge Functions

## Base de données — 24 tables

### Cœur métier
**profiles** : id (FK auth.users), full_name, organization, role (client/speaker/admin), status (active/suspended/revoked). Trigger auto-création à l'inscription (`handle_new_user`, migration 026).

**projects** : id, owner_id, name, description, target_language (ISO 639-3), language_label, usage_type (asr/tts/both), status (draft/active/processing/completed/archived), settings (JSONB).

**phrases** : id, project_id, subtopic_id (nullable, lien vers le sous-thème d'origine), position, content, normalized_content (calculé par trigger si absent : `lower(btrim(content))`, 072). UNIQUE(project_id, position). Une nouvelle position se lit en base (`MAX(position)`), jamais dans la liste chargée côté client, plafonnée à 1 000 lignes.

**recording_sessions** : id, project_id, speaker_id (nullable), token (UNIQUE, 32 bytes hex), speaker_name, speaker_metadata (JSONB), status, total_recorded, expires_at (+30j).

**recordings** : id, session_id, project_id, phrase_id, raw_storage_path, processed_storage_path, duration_seconds, file_size_bytes, processing_status (pending/processing/completed/failed), is_valid, snr_db, clipping_pct, silence_ratio, mos_signal / mos_noise / mos_overall (016, DNSMOS P.835 calculé par le serveur, 1-5), métriques d'énergie (015), rejection_reasons (TEXT[]), qc_profile_used.

**phrase_claims** : réservation d'une phrase par un locuteur pour éviter que deux locuteurs enregistrent la même (file d'attente dynamique, migration 057).

> **Une seule règle de validité (migration 067).** `is_valid` est la colonne que lisent l'export, les heures validées et le paiement. Si le client (propriétaire, gestionnaire ou admin) a donné son avis via `review_recording`, **c'est lui qui décide** : approuvé → `is_valid = true`, refusé → `false` ; `client_review` / `client_feedback` gardent la trace de qui a décidé et pourquoi. Sinon `is_valid` vient du QC automatique (NULL quand `QC_ENFORCE=false`). Une prise jugée par le client n'est plus réécrite ni par le consensus des pairs (`apply_peer_consensus`) ni par une nouvelle analyse du serveur Python. Le paiement (`credit_speaker_on_validation`) ne crédite qu'une fois par enregistrement ; une prise payée puis refusée n'est **pas** débitée automatiquement.

**exports** : id, project_id, format (ljspeech/huggingface/csv_wav), storage_path (première partie), parts (069 : `[{index, path, size_bytes}]`, parties ZIP d'~1 Gio — audios répartis, métadonnées dans la dernière ; décompressées dans un même dossier elles redonnent le format standard), total_segments, total_duration_seconds, file_size_bytes, filters_applied (JSONB), status (pending/generating/ready/failed).

### Génération de phrases par IA
**subtopics** : id, project_id, position, title, description, target_count (1–1000), source (ai/manual/imported), status (pending/generating/generated/validated/failed), generated_count, failed_reason, generated_at, validated_at.

**phrase_drafts** : id, subtopic_id, project_id, position, content, edited (bool). Brouillons éditables avant validation → promus en `phrases`. UNIQUE(subtopic_id, position) (migration 053).

### Comptes locuteurs
**speaker_profiles** : id (FK profiles), phone, avatar_url, bio, date_of_birth, gender, city, country (défaut 'SN'), languages (TEXT[]), dialects (JSONB), reliability_score, total_recordings, total_validated, total_duration_seconds, is_certified, certified_at/by, **wallet_balance_fcfa, total_earned_fcfa, total_withdrawn_fcfa**, sample_storage_path / sample_duration_seconds / sample_recorded_at (échantillon vocal, migration 034).

> **Statistiques locuteur (073).** `total_recordings`, `total_validated`, `total_duration_seconds` (durée des prises valides) et `reliability_score` (valides / prises jugées, **NULL** sans prise jugée, affiché « — » via `formatReliability`) sont tenus à jour par trigger sur `recordings` (`_refresh_speaker_stats`). Ne jamais les écrire ailleurs. Un client ne voit jamais la date de naissance : `get_speaker_detail` renvoie une tranche d'âge (`age_range`).

> **Suggestions de locuteurs (074).** `match_speakers_for_project` écarte les locuteurs qui ne parlent aucune langue du projet (`required_languages`, à défaut `target_language`) ou n'ont pas le genre exigé — même règle que `get_available_projects` côté locuteur. Score sur 100 : langues 20, dialecte 15, prises acceptées 25 (lissé), DNSMOS 20, échantillon 10, activité 10 ; le détail est renvoyé et affiché par `lib/match-reasons.ts`. Les dialectes recherchés (`projects.required_dialects`) se règlent dans Paramètres du projet : ils classent, ils n'excluent pas.

> **Projets proposés au locuteur (075).** `get_available_projects` : projet actif avec des phrases encore non lues (ou déjà rejoint), et soit session existante, soit invitation acceptée ou en attente non expirée, soit projet public dans une langue du locuteur et au bon genre. `invitation_status` ne vaut que `pending` ou `accepted` : une invitation refusée ou expirée ne cache plus un projet public. Renvoie aussi `remaining_phrases`, `session_id`, `my_recordings`.

**project_invitations** : id, project_id, speaker_id, invited_by, message, status (pending/accepted/declined/cancelled/expired), responded_at, expires_at (+14j).

**peer_validations** : id, recording_id, validator_id, vote (bool), confidence (certain/unsure), notes. Un enregistrement est validé par consensus entre locuteurs.

**client_favorite_speakers** : locuteurs mis en favori par un client.

### Argent — zone à haut risque
**wallet_transactions** : id, speaker_id, amount_fcfa, type, status, reference_table, reference_id, description. Registre append-only des mouvements.

**withdrawals** : id, speaker_id, amount_fcfa (>0), method, destination, status (pending/…), processed_by, processed_at, rejection_reason, transaction_reference.

> Le solde est protégé par une contrainte SQL (`withdrawal_balance_check`, migration 036). **Ne jamais calculer ou modifier un solde côté client.** Depuis la migration 070, `withdrawals` et `wallet_transactions` sont en lecture seule pour les utilisateurs : une demande passe par `request-withdrawal` → RPC `request_withdrawal` (service_role seulement, retrait + débit dans une transaction) ; l'admin approuve, paie ou rejette par la RPC `admin_process_withdrawal` (rejet = motif obligatoire + remboursement).

### Accès beta & administration
**access_requests** : demandes d'accès (email, full_name, intended_role, status, admin_notes).
**allowed_emails** : whitelist d'emails autorisés à s'inscrire, avec rôle pré-assigné. Une demande acceptée y reçoit un `invitation_token` : le lien de l'email (`/register?invite=…`) pré-remplit l'inscription via la RPC publique `get_access_invitation` (062), utilisable une seule fois.
**notifications** : id, user_id, type, payload (JSONB), read_at.
**email_logs** : traçabilité des emails transactionnels envoyés.
**feedbacks** : retours utilisateurs remontés depuis l'app (bouton feedback).
**rate_limits** : compteurs de rate limiting persistés (migration 051).

### Projets gérés à plusieurs (060, 061)
**project_members** : project_id, user_id, role (`manager`), label (nom de l'association). Écriture uniquement via `add_project_manager` / `remove_project_manager` (propriétaire ou admin).
**project_pending_managers** (065) : gestionnaires invités par email sans compte ; l'email est autorisé comme client, et le trigger sur `profiles` les convertit en `project_members` à l'inscription. Le propriétaire se porte garant : pas de demande d'accès.
**project_pending_speakers** : emails ajoutés par un gestionnaire avant que le locuteur ait un compte ; convertis en invitations par trigger à la création du `speaker_profiles`.
**project_consents** : accord d'un locuteur au texte `projects.consent_text` quand `projects.consent_required` ; `submit-recording` refuse sans lui (`consent_required`).
Heures : RPC `project_hours_stats(project_id)` (projet) et `my_project_hours()` (locuteur) — même règle « validé » que l'export.

## Sécurité de la base — règles de la migration 070

- **Droit EXECUTE fermé par défaut.** Postgres donne EXECUTE à tout le monde sur une nouvelle fonction ; 070 l'a retiré partout puis ré-accordé sur liste explicite (section 7) : prédicats des policies et `get_access_invitation` / `is_email_whitelisted` pour `anon`, RPC de l'app pour `authenticated`. Les privilèges par défaut n'accordent plus rien à `anon`, mais **`authenticated` reçoit toujours EXECUTE sur une nouvelle fonction** : une fonction interne (secret, maintenance, argent) doit avoir son `REVOKE EXECUTE ... FROM authenticated` dans la même migration, et une RPC destinée à l'app son `GRANT ... TO authenticated`.
- **Toute fonction `SECURITY DEFINER` déclare `SET search_path = public, pg_temp`** et contrôle elle-même l'appelant (`can_manage_project`, `is_admin`, `auth.uid()`).
- **Colonnes sensibles protégées par trigger** : `profiles.role/status/…` (`protect_profile_columns`) et `speaker_profiles` solde, totaux, certification, fiabilité (`protect_speaker_profile_columns`) ne bougent que pour `service_role`, `postgres` ou un admin. Un `UPDATE` du locuteur sur ces colonnes réussit mais est ignoré.
- **Invitations** : lecture seule pour tous ; le locuteur répond par la RPC `respond_to_invitation`, le client passe par les Edge Functions. `accept-project` exige un projet public ou une invitation valide.
- **Storage** : `audio-raw` écrit par le locuteur dans sa session seulement, lu par lui et l'équipe du projet ; `audio-processed` lu par l'équipe et le locuteur de la prise ; `exports` lu par le propriétaire et l'admin ; `speaker-samples` écrit dans son propre dossier. Rien n'est lisible sans session.
- **`speaker_profiles` : droits par colonne (071).** `phone`, `date_of_birth`, `wallet_balance_fcfa`, `total_earned_fcfa`, `total_withdrawn_fcfa` ne sont lisibles par personne via PostgREST. Le locuteur lit sa fiche complète par la RPC `my_speaker_profile()` ; il l'écrit par `saveSpeakerProfile` (`src/lib/speaker-profile-save.ts` : INSERT puis UPDATE — **pas d'upsert**, `ON CONFLICT DO UPDATE` exige le droit SELECT sur ces colonnes). Un `select('*')` sur `speaker_profiles` échoue : lister les colonnes. Ajouter une colonne = décider si elle va dans le `GRANT SELECT (...)`.
- **Projets** : suppression par la RPC `delete_project` (propriétaire ou admin), refusée s'il y a des enregistrements (`has_recordings`) ; on archive alors (`status = 'archived'` : invisible des locuteurs, plus de prise acceptée, données et exports conservés).
- **Suspension / révocation** bannissent le compte dans Supabase Auth (`ban_duration`), levé par `reactivate-account`.
- **Déconnexion après inactivité** (`src/lib/idle-timeout.ts`, `use-idle-logout`, `IdleLogoutModal` monté dans `App`) : admin 15 min, client 60 min, locuteur jamais ; avertissement la dernière minute. Contrôle côté navigateur seulement (le réglage serveur de Supabase exige le plan Pro). `signOut` ne ferme que l'appareil courant, `signOutEverywhere` les ferme tous. Tout envoi long côté client passe par `runAsActivity` (`session-activity.ts`), sinon la session peut expirer pendant l'envoi.
- Une segfault de Postgres local survient quand on appelle **en SQL brut** (`SET ROLE anon`) une fonction sans droit EXECUTE : bug de l'image locale, pas de la migration. Tester ces refus via l'API REST (`/rest/v1/rpc/...`), qui renvoie bien `42501`.

## Écrire dans `recordings` — aucune policy d'écriture

La table `recordings` n'expose **que des policies SELECT** (migrations 002 et 018). Ni le client ni le locuteur ne peuvent faire d'`UPDATE`, `INSERT` ou `DELETE` via PostgREST. Toute écriture passe donc par :
- une fonction `SECURITY DEFINER` qui vérifie elle-même l'appartenance — `retry_recording` / `delete_recording` (040, contrôle locuteur), `review_recording` (059, contrôle owner du projet) ;
- ou le `service_role` côté serveur (`submit-recording`, serveur Python).

En ajoutant une fonction de ce type, **vérifier l'appartenance explicitement** : `SECURITY DEFINER` contourne RLS, donc l'absence de contrôle vaut IDOR.

Corollaire : un redo (`submit-recording`) fait un `upsert` sur `(project_id, phrase_id)` qui **doit réinitialiser tous les champs d'avis** — `is_valid`, mais aussi `client_review` / `client_feedback`. Sinon une phrase refaite reste marquée refusée.

## Storage Buckets
- `audio-raw` (**privé**) : WebM Opus 48 kHz uploadés par les locuteurs. **Conservés indéfiniment** (068 retire la purge de 038, qui n'avait jamais fonctionné) : c'est la seule source pleine bande pour régénérer un WAV
- `audio-processed` (**privé**) : WAV traités par le serveur Python — 16 kHz pour un projet `asr`, 48 kHz pour `tts` / `both` (le QC travaille toujours sur une copie 16 kHz)
- `exports` (**privé**) : ZIP des datasets exportés
- `speaker-samples` (**public en lecture**) : échantillons vocaux de présentation des locuteurs. Écriture restreinte par policy au locuteur propriétaire. Ne jamais y déposer autre chose qu'un échantillon de présentation assumé public.

Les trois buckets privés ne sont accessibles que par URL signée.

## Edge Functions (23)

Toutes suivent le même contrat : réponse JSON `{ data }` ou `{ error }`, CORS via `_shared/cors.ts`, erreurs loguées avec `console.error`, messages d'erreur en français.

**Enregistrement** : `submit-recording` (locuteur connecté obligatoire, `storage_path` imposé à `{project_id}/{session_id}/{phrase_id}.webm`, refus si projet archivé ou terminé ; un redo remet à zéro toutes les mesures QC et relance l'analyse via `_trigger_process_segment`, le webhook ne partant que sur INSERT), `delete-recording` (le locuteur supprime une prise non évaluée, ligne puis fichiers via l'API Storage)
**Phrases & IA** : `upload-phrases`, `generate-subtopics-plan`, `generate-subtopic-phrases`, `import-document-translate`
**Recrutement** : `invite-speaker`, `invite-speaker-bulk`, `add-project-speakers` (par email, en lot), `add-project-manager` (gestionnaire, avec ou sans compte), `cancel-invitation`, `remind-invitation`, `accept-project`. Invitation et rappel envoient un email au locuteur (`_shared/invitation-email.ts`) en plus de la notification in-app ; une personne sans compte ajoutée par email reçoit un lien d'inscription pré-rempli (jeton 062). UNIQUE(project_id, speaker_id) : toute création d'invitation passe par `_shared/invitations.ts`, qui **rouvre** une invitation refusée, expirée ou annulée (notification par le trigger `invitation_notify_reopened`, 071) au lieu d'échouer.
**Argent** : `request-withdrawal`
**Revue client** : la RPC SQL `review_recording` (pas une Edge Function)
**Compte** : `delete-account`, `request-access`
**Admin** (protégées par `requireAdmin`) : `add-to-whitelist`, `revoke-whitelist`, `approve-access-request`, `reject-access-request`, `suspend-account`, `revoke-account`, `reactivate-account`

### Règles de sécurité des Edge Functions — non négociables

1. **Valider l'auth en tout premier**, avant toute lecture de body.
2. **Pour une fonction admin : utiliser `requireAdmin(req)` de `_shared/admin-check.ts`.** Ce helper valide le JWT *puis* relit `profiles.role` en base. Ne **jamais** faire confiance à `user_metadata.role` du JWT — il est modifiable côté client.
3. **`service_role` uniquement côté serveur**, jamais exposé au client.
4. **Quand une fonction utilise `service_role`, elle doit vérifier explicitement l'appartenance de la ressource.** Exemple de référence : `get-recording-status` valide que le `recording_id` demandé appartient bien à la session du token fourni. Sans ce contrôle → IDOR.
5. **Rate-limiter toute fonction coûteuse ou abusable** (IA, envoi d'emails, argent) via `_shared/rate-limit-db.ts`. Déjà appliqué sur : `generate-subtopics-plan`, `generate-subtopic-phrases`, `import-document-translate`, `request-access`, `request-withdrawal`, `invite-speaker`, `invite-speaker-bulk`, `add-project-speakers`, `add-project-manager`. **Emails sortants** : en plus, chaque fonction qui envoie des emails (`invite-speaker`, `invite-speaker-bulk`, `add-project-speakers`, `add-project-manager`, `remind-invitation`) consomme le budget commun de 500 emails par heure et par client via `consumeEmailBudget` (RPC `consume_rate_budget`, 072, une unité par destinataire). Une nouvelle fonction qui envoie des emails doit l'appeler.
6. Les fonctions publiques (token anonyme) ont `verify_jwt = false` dans `supabase/config.toml` et **doivent valider le token elles-mêmes**.

## Database Webhooks
- INSERT sur `recordings` → POST au serveur Python `/api/process-segment`
- INSERT sur `exports` → POST au serveur Python `/api/generate-export`

Les webhooks passent par `pg_net` et sont **signés en HMAC** (migration 037). Le secret vit dans une fonction SQL `_webhook_hmac_secret()`. L'URL du serveur est lue dans le Vault (secret `qc_server_url`, fonction `_qc_server_url()`, migration 063), avec repli sur l'URL Railway historique : changer de domaine se fait sans migration.

**En local** : `supabase/seed.sql` pointe `qc_server_url` vers `http://host.docker.internal:8000` ; lancer `baat-ia-server/scripts/run-local.sh` (lit `.env.local`, refuse une `SUPABASE_URL` non locale). Les emails partent dans Mailpit (`http://127.0.0.1:54324`) via `EMAIL_DEV_MAILPIT_URL` dans `supabase/functions/.env`. La communication avec le serveur Python ne part **jamais** du frontend.

## Contrat avec le serveur Python
Dépôt séparé `baat-ia-server` (son `CLAUDE.md` détaille le contrat), hébergé sur Railway. Il reçoit les webhooks et UPDATE directement `recordings` : processed_storage_path, processing_status, is_valid, snr_db, clipping_pct, silence_ratio, speech_energy, dc_offset, rejection_reasons, qc_profile_used, duration_seconds, processed_at. Le frontend écoute ces changements via Supabase Realtime (`use-realtime-recordings`).

- `rejection_reasons` ne contient que des codes (`low_snr`, `processing_error`…) traduits par `src/lib/qc-translations.ts`. **Un code ajouté côté serveur s'ajoute aussi dans ce fichier.**
- `QC_ENFORCE=false` (variable Railway) : le serveur mesure sans rejeter, `is_valid` reste NULL. C'est alors l'avis du client (`review_recording`) qui passe `is_valid` à vrai — et déclenche le paiement du locuteur.
- Export : `is_valid = true` et `client_review` différent de `rejected`, paginé (Supabase plafonne à 1000 lignes). Découpé en parties de `EXPORT_PART_MAX_BYTES` (1 Gio par défaut), chacune envoyée puis supprimée du disque dès qu'elle est pleine ; la limite globale de fichier de Supabase Storage doit être supérieure. Le front télécharge par **URL signée** (jamais de Blob en mémoire : l'onglet plante au-delà de quelques Go). Remplit `total_segments`, `total_duration_seconds`, `file_size_bytes`. Métadonnées locuteur lues dans `speaker_profiles`. Chaque export contient, en plus des audios et du fichier de métadonnées du format : `speakers.csv` (un locuteur par ligne), `README.md` (fiche du dataset, en-tête YAML Hugging Face, texte de consentement du projet). Colonnes : identifiants `recording_id` / `phrase_id`, notes DNSMOS `mos_*` — **pas de `snr_db`** (heuristique, trompeuse pour un utilisateur du dataset). Lignes triées par locuteur puis par position de la phrase.
- `snr_db` est une estimation heuristique, pas un SNR mesuré : `mos_noise` (DNSMOS) juge mieux le bruit de fond.
- QC : signal (SNR, saturation, silence VAD, durée), DNSMOS P.835 (`low_quality`) débit de lecture texte ↔ parole (`speech_rate_mismatch`) et, si `ALIGNMENT_ENABLED` (local seulement pour l'instant), alignement texte ↔ audio MMS_FA (`alignment_gap`, migration 066, `text_mismatch`). Seuils DNSMOS provisoires, à recaler sur les données BAAT avant `QC_ENFORCE=true`.

Fiabilité : retry automatique des enregistrements bloqués (`auto_retry_stuck_recordings`, migration 040) et surveillance (`health_check_critical`, `health_daily_digest`, migration 039).

## Piège PL/pgSQL — `RETURNS TABLE` et ambiguïté de colonnes

Dans une fonction `RETURNS TABLE (...)`, **chaque colonne de sortie devient une variable PL/pgSQL** visible dans tout le corps. Une requête qui référence une colonne du même nom sans la qualifier lève `column reference "x" is ambiguous` — **à l'exécution seulement**. La fonction se crée sans erreur : le bug n'apparaît qu'au premier appel réel, donc en production.

C'est ce qui a cassé `claim_next_phrases` (bug corrigé par la migration 058) : la sortie déclarait `project_id UUID` et un `DELETE ... WHERE project_id = v_project_id` non qualifié rendait la page locuteur inaccessible.

Règles à appliquer dans toute fonction `RETURNS TABLE` :
- **Qualifier chaque colonne par un alias de table** (`pc.project_id`, `p.position`), y compris dans les `DELETE` et `UPDATE` — qui acceptent un alias : `DELETE FROM t alias WHERE alias.col = ...`
- Préfixer les variables locales `v_` et les paramètres `p_`
- Ajouter `#variable_conflict use_column` juste avant le `DECLARE` comme filet de sécurité
- **Appeler la fonction au moins une fois** après `db push` : la création réussit toujours, seule l'exécution révèle ce type d'erreur

## Quotas — attention à la triple duplication

Les limites de génération IA sont écrites **à trois endroits** qui doivent rester synchronisés :
1. `src/lib/quotas.ts` (front)
2. `supabase/functions/_shared/quotas.ts` (Deno ne peut pas importer le fichier front)
3. Les migrations SQL qui les hardcodent : **045, 049, 050, 056, 072** (072 : `validate_subtopic` redéfinie et trigger `enforce_project_phrase_quota`, qui applique le quota à **toute** insertion dans `phrases`)

Valeurs actuelles : `PROJECT_PHRASE_QUOTA = 20000`, sous-thème entre 50 et 500 phrases.

**Si tu modifies un quota, modifie les trois.** Une désynchronisation produit des erreurs silencieuses côté base.

`tests/quotas-sync.test.ts` vérifie automatiquement la cohérence entre les deux fichiers TS et les migrations 056 et 072 : lancer `npm test` après tout changement de quota suffit à détecter un oubli. Les migrations 045/049/050 hardcodent aussi des bornes et ne sont pas couvertes — les relire à la main.

## Types — deux fichiers, deux usages

- `src/types/database.ts` : types métier **écrits à la main**, avec des union types stricts (`gender`, `withdrawal_method`, statuts…). **C'est la source de vérité pour le code applicatif.**
- `src/types/supabase-generated.ts` : sortie de la CLI Supabase, sert de référence au schéma.

Le client dans `src/lib/supabase.ts` est **volontairement non typé par `Database`** : le typage générique écrase les union types stricts en `string` et fait perdre la sécurité de type sur les valeurs métier. Les requêtes sont typées explicitement au point d'appel (`as unknown as { data: … }`). Ne pas « corriger » ce choix sans mesurer la régression de typage.

## Routes

**Public** : `/` (landing), `/login`, `/register`, `/speaker/register`, `/request-access`. (La page anonyme `/record/:token` est retirée depuis 070 : tout enregistrement passe par un compte locuteur.)

**Client** (`client` + `admin`) : `/dashboard`, `/project/new`, `/project/:id`, `/project/:id/subtopic/:subId`, `/speakers`, `/speakers/:id`, `/account`

**Locuteur** (`speaker`) : `/speaker/onboarding`, `/speaker/dashboard`, `/speaker/projects`, `/speaker/invitations`, `/speaker/invitations/:id`, `/speaker/notifications`, `/speaker/wallet`, `/speaker/profile`, `/speaker/validate`, `/speaker/record/:sessionId` (fullscreen, sans layout)

**Admin** (`admin`) : `/admin`, `/admin/requests`, `/admin/whitelist`, `/admin/users`, `/admin/emails`, `/admin/feedbacks`, `/admin/withdrawals`

Fallback `*` → redirection vers `/`.

Toutes les pages sont lazy-loadées **sauf** `LoginPage` et `RegisterPage` (chemins critiques d'auth). Ce découpage fait passer le bundle initial de ~856 kB à ~400 kB — le conserver en ajoutant une route.

## Hooks

Un hook par domaine de données, tous dans `src/hooks/`. Avant d'écrire une requête Supabase dans un composant, vérifier qu'un hook ne la couvre pas déjà.

`use-auth`, `use-projects`, `use-project`, `use-recorder`, `use-realtime-recordings`, `use-exports`, `use-phrase-drafts`, `use-subtopics`, `use-speakers`, `use-speaker-profile`, `use-speaker-recordings`, `use-speaker-sample`, `use-speaker-guard`, `use-speaker-invitations`, `use-speaker-active-projects`, `use-available-projects`, `use-project-invitations`, `use-project-team`, `use-match-speakers`, `use-peer-validation`, `use-wallet`, `use-notifications`, `use-feedbacks`, `use-access-requests`, `use-allowed-emails`, `use-admin-users`, `use-admin-user-detail`, `use-email-logs`, `use-toast`, `use-collapsed`, `use-count-up`, `use-in-view`, `use-dark-mode`, `use-invitation-detail`

## Tests

Suite Vitest (`vitest.config.ts`, environnement `node`). Fichiers `*.test.ts` colocalisés dans `src/` ou regroupés dans `tests/` pour les tests transverses au dépôt.

Le périmètre est volontairement étroit : on ne teste que les **invariants silencieux** — ceux dont la violation ne casse ni le build ni l'affichage, mais corrompt des données ou de l'argent.

- `src/lib/text-parser.test.ts` — parsing des phrases uploadées (espaces, CRLF, caractères wolof/pulaar)
- `tests/quotas-sync.test.ts` — cohérence des quotas entre front, Deno et SQL
- `tests/withdrawal-rules.test.ts` — seuil de retrait dupliqué et garde-fous SQL de la migration 036

**Ne pas ajouter de tests d'UI ou de hooks React** sans raison précise : ces couches bougent encore et leurs régressions sont visibles immédiatement. Le rendement d'un test est maximal là où le bug est invisible.

Quand tu écris un test, vérifie qu'il **peut échouer** : casse temporairement le code visé et confirme que le test rougit. Un test qui passe quoi qu'il arrive donne une fausse assurance.

## Dette technique connue

À garder en tête, sans obligation de traiter dans une tâche non liée :
- **Aucune CI.** `npm test` doit être lancé à la main avant un déploiement.
- **Le seuil minimum de retrait (5 000 FCFA) est hardcodé** dans `use-wallet.ts`, `speaker-wallet-page.tsx` et `request-withdrawal/index.ts`, sans constante partagée. `tests/withdrawal-rules.test.ts` détecte une divergence, mais extraire une constante serait plus propre.
- **Fichiers trop gros** : `new-project-page.tsx` (~1400 l.), `landing-page.tsx` (~1190 l.), `speaker-record-page.tsx` (~1080 l.), `subtopics-panel.tsx` (~863 l.). À découper en sous-composants dès qu'on y retouche substantiellement.
- **Validation par les pairs suspendue** : la file de `use-peer-validation` est cassée (sous-requête passée à un filtre `in`, rejetée par PostgREST ; et la RLS ne montre au locuteur que ses propres prises), sans contrôle de langue, et l'ancienne `submit-validation` payait 10 FCFA par vote sur n'importe quel `recording_id`. Retirés en 070 : la fonction `submit-validation`, `speaker-validate-page.tsx` et `use-peer-validation.ts` ; `/speaker/validate` redirige vers l'accueil. À refaire côté serveur (RPC de file filtrée par langue et projet, récompense alignée sur le consensus) avant de le réactiver.
- Les migrations 006→013 sont onze correctifs successifs d'URL de webhook — bruit historique, ne pas s'en inspirer.
- `daande-video/` est un projet Remotion imbriqué dans le repo, indépendant du produit.

---

# Design System — Daandé (Linear-inspired dark-native)

**Source de vérité** : le fichier `design.md` à la racine du repo décrit tout le système (palette, typographie, composants, principes). Les tokens sont définis dans `src/styles/design-tokens.css`. À chaque création ou modification d'écran, se référer à `design.md` — ne jamais dévier sans raison.

## Principes non-négociables

- **Dark-mode natif** : tout le produit est en dark. Fond par défaut `#08090a`, pas d'alternative claire. Le toggle de dark mode est supprimé.
- **Typographie** : Inter Variable partout, avec `font-feature-settings: 'cv01', 'ss03'` activées. Weight 510 par défaut, 590 pour l'emphase forte, 400 pour la lecture. Jamais de 700.
- **Palette** : quasi-achromatique (blanc/gris sur fond near-black). Un seul accent chromatique : indigo-violet `#5e6ad2` (CTA primaire) et `#7170ff` (interactif). Réservé aux CTA et éléments actifs — jamais décoratif.
- **Bordures** : toujours semi-transparentes blanches (`rgba(255,255,255,0.05)` à `0.08`). Jamais de solides sombres sur fond sombre.
- **Surfaces** : stacking par luminance (tints `0.02 → 0.04 → 0.05`) — jamais de fond solide de couleur différente.
- **Texte** : `#f7f8f8` en primaire (pas `#ffffff` pur), `#d0d6e0` body, `#8a8f98` muted, `#62666d` disabled.
- **Mono** : JetBrains Mono pour les étiquettes techniques, metadata, codes.

## Composants clés (voir design.md §4)

- **Button** : `primary` (gradient blanc→gris, rare), `ghost` (défaut), `subtle`, `pill`, `toolbar`. Radius 6px. Jamais de fond coloré saturé.
- **Card** : tint `0.02`, border `0.08`, radius `8px` (ou `12px` pour featured).
- **Input** : fond tint `0.02`, border `0.08`, focus ring multi-layer.
- **Badge** : `neutral` (pill, border `#23252a`), `status` (avec dot), `subtle` (rect 2px radius).
- **Elevation** : communiquée par la luminance du fond, pas par des ombres sombres (qui sont invisibles sur fond sombre).

## Signature visuelle

- **Waveform animée** : barres verticales en gradient blanc→gris, animation sinusoïdale. C'est la signature de marque (`src/components/ui/waveform.tsx`).
- **Dataset preview** : panneau window chrome `#0f1011` avec 3 dots macOS et URL monospace dans un input pill — pour les démos produit.

## Règles globales

- Pas de pattern wax ni de motifs africains ornementaux
- Pas de gradient orange/vert ni de couleurs chaudes
- Pas d'emoji dans les écrans applicatifs (sauf signalé)
- Les composants doivent se conformer strictement au `design.md` — en cas de doute, ne pas improviser, demander ou référer au fichier

## Layouts

**AppLayout / SpeakerLayout / AdminLayout** (authentifiés) :
- Desktop ≥1024px : sidebar fixe 240px sur fond `#0f1011` (panel) + contenu sur fond `#08090a`. Item actif = fond tint `0.04` + texte `#f7f8f8`. Pas d'indicateur vertical coloré.
- Mobile <1024px : header fixe en haut (logo + badge Beta éventuel) + bottom nav (icônes, item actif lumineux). Contenu scroll entre les deux.

**PublicLayout** (login, register) : contenu centré, card `tint-02` avec border `0.08` radius `12px`, max 420px.

**Page d'enregistrement** (`/speaker/record/:sessionId`) : fullscreen, flex column, `100dvh`, aucun layout. Zone haute (20%) compteur de progression en mono, zone centrale (50%) LA PHRASE en Inter 510 `#f7f8f8`, zone basse (30%) bouton micro + waveform. Fond `#08090a`.

**Modals** : toujours `items-end sm:items-center` + `rounded-t-2xl sm:rounded-2xl` + `max-h-[92dvh]` — sinon la largeur casse sur mobile.

## Responsive

- Mobile-first toujours
- Breakpoints : sm 640px, md 768px, lg 1024px, xl 1280px
- Les pages d'enregistrement sont conçues pour un Samsung Galaxy A14 (360x800, Chrome Android, 3G)
- Bouton d'enregistrement : 80px minimum, zone tactile 96px
- Capture micro **sans traitement du navigateur** (`echoCancellation`, `noiseSuppression`, `autoGainControl` à `false`, `use-recorder.ts`) : ces filtres laissent des artefacts qu'un modèle TTS reproduit. Ne pas les réactiver
- Phrase à lire : 24px minimum sur mobile
- Aucun scroll horizontal nulle part

## Performance

- Fonts préchargées dans index.html (link preload)
- Lazy loading des routes (déjà en place) et des images
- Animations GPU-friendly uniquement (transform, opacity)
- Skeleton/shimmer pour les états de chargement
- Upload TUS avec retry pour les connexions instables

## Accessibilité

- Contrast ratio AA minimum partout
- Focus visible sur tous les éléments interactifs (ring coloré, pas outline par défaut)
- aria-labels sur les boutons icône-only
- Bouton d'enregistrement utilisable par pointeur ET clavier (Space/Enter pour start/stop)
