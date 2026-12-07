-- Base LOCALE uniquement (exécuté par `supabase start` / `db reset`, jamais par `db push`).
-- Les projets Supabase récents n'accordent plus les droits de table par défaut aux
-- rôles de l'API ; la prod, créée avant ce changement, les a. On reproduit la prod
-- pour que la RLS soit testée dans les mêmes conditions.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;

-- Comptes de démonstration (créés par scripts/seed-local-users.sh via l'API Auth locale).
INSERT INTO public.allowed_emails (email, role, source) VALUES
  ('admin@daande.local', 'admin', 'manual'),
  ('unchk@daande.local', 'client', 'manual'),
  ('asso-wolof@daande.local', 'client', 'manual'),
  ('awa@daande.local', 'speaker', 'manual')
ON CONFLICT (email) DO NOTHING;

-- Serveur Python en local (baat-ia-server : scripts/run-local.sh, port 8000).
-- Migration 063 : les webhooks lisent cette URL dans le Vault. Le secret HMAC
-- doit être identique à WEBHOOK_HMAC_SECRET dans baat-ia-server/.env.local.
SELECT vault.create_secret('http://host.docker.internal:8000', 'qc_server_url')
 WHERE NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'qc_server_url');
SELECT vault.create_secret('local-dev-4fbd73f96f8fcfac5a217b98d7a9a0a19ae5160610774420', 'webhook_hmac_secret')
 WHERE NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'webhook_hmac_secret');
