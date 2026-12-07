-- =============================================
-- Daandé — Migration 062 : inscription pré-remplie après une demande d'accès
-- =============================================
-- Problème : l'email « demande acceptée » renvoyait vers /register sans rien
-- d'autre. La personne devait rechoisir son rôle et ressaisir nom, email,
-- organisation, téléphone, ville, genre, langues… déjà donnés dans sa demande.
--
-- Solution : approve-access-request écrit un jeton aléatoire dans
-- allowed_emails.invitation_token (colonne existante, 041) et l'ajoute au lien
-- de l'email (/register?invite=<jeton>). Cette fonction rend, pour ce jeton,
-- les informations de la demande, afin de pré-remplir le formulaire.
--
-- Sécurité : appelable sans compte (anon), comme is_email_whitelisted. Le jeton
-- (32 octets aléatoires) n'est connu que du destinataire de l'email ; il ne
-- rend que ce que la personne a elle-même saisi, et ne sert plus une fois le
-- compte créé (used_at) ou l'autorisation expirée.
-- =============================================

CREATE OR REPLACE FUNCTION public.get_access_invitation(p_token TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
           'email',        ae.email,
           'role',         ae.role,
           'full_name',    ar.full_name,
           'organization', ar.organization,
           'phone',        ar.phone,
           'city',         ar.speaker_city,
           'gender',       ar.speaker_gender,
           'languages',    COALESCE(to_jsonb(ar.speaker_languages), '[]'::jsonb)
         )
    FROM public.allowed_emails ae
    LEFT JOIN public.access_requests ar ON ar.id = ae.request_id
   WHERE p_token IS NOT NULL
     AND length(p_token) >= 32
     AND ae.invitation_token = p_token
     AND ae.used_at IS NULL
     AND (ae.expires_at IS NULL OR ae.expires_at > now())
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_access_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_access_invitation(TEXT) TO anon, authenticated;
