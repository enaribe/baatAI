# Daandé

Plateforme SaaS de création de datasets vocaux pour langues africaines (Wolof, Pulaar, Sereer, Bambara).

Les clients créent un projet et fournissent les phrases à enregistrer — par upload de fichier, par import-traduction d'un document, ou par génération assistée par IA. Des locuteurs rémunérés lisent ces phrases depuis leur téléphone. La plateforme contrôle automatiquement la qualité audio, fait valider les enregistrements par les pairs, puis exporte des datasets prêts pour l'entraînement de modèles ASR/TTS.

> **Accès beta contrôlé.** L'inscription passe par une demande d'accès validée par un administrateur, ou par une whitelist d'emails.

## Stack

| Couche | Technologie |
|---|---|
| Front | React 19, Vite 8, TypeScript strict, TailwindCSS v4, React Router v7 |
| Backend | Supabase — Auth, PostgreSQL, Storage S3, Edge Functions (Deno), Realtime |
| Upload audio | tus-js-client (resumable, chunks 6 MB) |
| IA | Google Gemini (`gemini-flash-latest`) — génération de phrases et traduction |
| Traitement audio | Serveur Python externe (Railway), appelé par Database Webhooks signés HMAC |
| Hébergement | Vercel (front) + Supabase (backend) |

## Démarrage

Prérequis : Node.js 20+, un projet Supabase, et la [CLI Supabase](https://supabase.com/docs/guides/cli).

```bash
# 1. Installer les dépendances
npm install

# 2. Configurer l'environnement
cp .env.example .env
# puis renseigner VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY

# 3. Appliquer les migrations sur le projet Supabase
npx supabase db push

# 4. Lancer le serveur de développement
npm run dev
```

L'application est disponible sur http://localhost:5173.

### Variables d'environnement

| Variable | Description |
|---|---|
| `VITE_SUPABASE_URL` | URL du projet Supabase |
| `VITE_SUPABASE_ANON_KEY` | Clé publique `anon` (protégée par RLS) |

Les Edge Functions ont leurs propres secrets, configurés côté Supabase (`SUPABASE_SERVICE_ROLE_KEY`, clé API Gemini, secret HMAC des webhooks). La clé `service_role` n'est **jamais** exposée au client.

## Scripts

| Commande | Effet |
|---|---|
| `npm run dev` | Serveur de développement (port 5173) |
| `npm run build` | Build production (`tsc -b && vite build`) |
| `npm run lint` | ESLint |
| `npm test` | Lance la suite de tests (Vitest) |
| `npm run test:watch` | Tests en mode watch pendant le développement |
| `npm run preview` | Prévisualise le build de production |
| `npx supabase db push` | Applique les migrations |
| `npx supabase functions deploy <nom>` | Déploie une Edge Function |
| `npx supabase functions serve` | Lance les Edge Functions en local |

## Les trois espaces

Le produit se divise en trois espaces, chacun avec son layout et ses routes. Le rôle est porté par `profiles.role`.

| Espace | Rôle | Routes |
|---|---|---|
| **Client** | Crée les projets, fournit les phrases, recrute les locuteurs, exporte les datasets | `/dashboard`, `/project/*`, `/speakers/*` |
| **Locuteur** | Enregistre les phrases, valide celles des pairs, gère son wallet et ses retraits | `/speaker/*` |
| **Admin** | Gère les accès beta, les utilisateurs, les retraits, les feedbacks | `/admin/*` |

## Structure du dépôt

```
src/
├── components/   # ui/ (génériques) · layout/ · recruitment/ · métier
├── pages/        # 1 fichier par route · admin/ pour les pages admin
├── hooks/        # 34 hooks custom, un par domaine de données
├── lib/          # client Supabase, upload TUS, parsing, quotas, traductions
├── types/        # database.ts (manuel, source de vérité) + supabase-generated.ts
├── contexts/     # auth, toast
└── styles/       # design-tokens.css, animations.css

supabase/
├── migrations/   # 56 migrations SQL numérotées, append-only
└── functions/    # 23 Edge Functions + _shared/ (helpers communs)
```

## Sécurité

- **RLS activé sur les 21 tables.** Aucune table n'est accessible sans politique explicite.
- **Les rôles sont relus en base**, jamais lus depuis le `user_metadata` du JWT (modifiable côté client). Voir `supabase/functions/_shared/admin-check.ts`.
- **Buckets audio privés** (`audio-raw`, `audio-processed`, `exports`), accès par URL signée uniquement. Seul `speaker-samples` est public en lecture, par conception.
- **Webhooks signés en HMAC** vers le serveur de traitement audio.
- **Rate limiting persisté en base** sur les endpoints coûteux (IA, emails, retraits).
- **Le solde des locuteurs est protégé par contrainte SQL** et n'est jamais calculé côté client.

## Documentation

| Fichier | Contenu |
|---|---|
| `CLAUDE.md` | Architecture complète, schéma de données, conventions — à lire en premier |
| `design.md` | Design system (palette, typographie, composants) — source de vérité visuelle |
| `DAANDE-CONTEXT.md` | Contexte produit et marché |
| `DAANDE-BUSINESS-INSTRUCTIONS.md` | Modèle économique |
| `TESTING-CHECKLIST.md` | Checklist de tests manuels |

## Conventions

- Named exports uniquement, jamais de `export default`
- Fichiers en kebab-case, composants en PascalCase
- TypeScript strict — **aucun `any`** dans le codebase
- Aucun `console.log` en production
- Erreurs gérées explicitement, jamais silencieuses
- Textes UI et messages d'erreur en français
- Commits en français : `feat: ajout page dashboard`, `fix: correction upload`

## Tests

```bash
npm test          # une passe
npm run test:watch # relance à chaque sauvegarde
```

La suite (Vitest) couvre volontairement un périmètre étroit : les **invariants silencieux**, ceux dont la violation ne casse ni le build ni l'affichage, mais corrompt des données.

| Fichier | Ce qui est protégé |
|---|---|
| `src/lib/text-parser.test.ts` | Découpage des phrases uploadées : espaces, CRLF Windows, caractères wolof/pulaar (`ñ`, `ɓ`, `ɗ`, `ƴ`, `ŋ`) |
| `tests/quotas-sync.test.ts` | Cohérence des quotas entre `src/lib/quotas.ts`, `_shared/quotas.ts` et la migration 056 |
| `tests/withdrawal-rules.test.ts` | Montant minimum de retrait (dupliqué en 3 endroits) et garde-fous SQL de la migration 036 |

L'UI et les hooks React ne sont pas testés : ils bougent encore, et une régression y est visible immédiatement.

## État connu

Le projet n'a **pas de CI** : la suite doit être lancée manuellement avant un déploiement. Les parcours applicatifs restent couverts par `TESTING-CHECKLIST.md`.
