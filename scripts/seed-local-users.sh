#!/usr/bin/env bash
# Comptes de démonstration sur la base LOCALE (jamais la prod) :
#   npx supabase db reset && bash scripts/seed-local-users.sh
# Mot de passe commun : daande-local
set -euo pipefail
API=http://127.0.0.1:54321
DB=supabase_db_baatAI
KEY=$(npx supabase status -o json 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin)["SERVICE_ROLE_KEY"])')

case "$API" in http://127.0.0.1*|http://localhost*) ;; *) echo "Refus : $API n'est pas local"; exit 1;; esac

create() { # email nom rôle
  curl -sf -X POST "$API/auth/v1/admin/users" -H "apikey: $KEY" -H "Authorization: Bearer $KEY" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$1\",\"password\":\"daande-local\",\"email_confirm\":true,\"user_metadata\":{\"full_name\":\"$2\",\"role\":\"$3\"}}" \
    | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])'
}
ADMIN=$(create admin@daande.local "Admin Daandé" admin)
UNCHK=$(create unchk@daande.local "UNCHK" client)
ASSO=$(create asso-wolof@daande.local "Association wolof" client)
AWA=$(create awa@daande.local "Awa Diop" speaker)

docker exec -i "$DB" psql -U postgres -q -v ON_ERROR_STOP=1 <<SQL
INSERT INTO public.speaker_profiles (id, gender, city, languages, dialects)
  VALUES ('$AWA', 'female', 'Thiès', '{wol}', '{"wol":["Cayor"]}');
INSERT INTO public.projects (id, owner_id, name, description, target_language, language_label, usage_type, status, consent_required, consent_text)
  VALUES ('11111111-1111-1111-1111-111111111111', '$UNCHK', 'BAAT — wolof', 'Projet de démonstration local',
          'wol', 'Wolof', 'tts', 'active', true,
          'J''accepte que mes enregistrements soient publiés sous licence ouverte pour entraîner des voix de synthèse.');
INSERT INTO public.project_members (project_id, user_id, role, label, added_by)
  VALUES ('11111111-1111-1111-1111-111111111111', '$ASSO', 'manager', 'Association wolof', '$UNCHK');
INSERT INTO public.phrases (project_id, position, content)
  SELECT '11111111-1111-1111-1111-111111111111', g, 'Phrase de test numéro ' || g FROM generate_series(1, 30) g;
INSERT INTO public.project_invitations (project_id, speaker_id, invited_by, status)
  VALUES ('11111111-1111-1111-1111-111111111111', '$AWA', '$ASSO', 'pending');
SQL
echo "Comptes prêts (mot de passe : daande-local) :"
echo "  admin@daande.local · unchk@daande.local (propriétaire) · asso-wolof@daande.local (gestionnaire) · awa@daande.local (locuteur invité)"
