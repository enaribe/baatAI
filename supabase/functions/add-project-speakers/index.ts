// add-project-speakers — ajoute des locuteurs à un projet à partir d'une liste
// d'emails (cas d'usage : une association colle la liste de ses membres).
//
// Pour chaque email :
//   - l'email est autorisé à s'inscrire comme locuteur (whitelist beta) ;
//   - s'il a déjà un compte locuteur → invitation créée tout de suite ;
//   - sinon → ajout en attente (project_pending_speakers) ; l'invitation est
//     créée automatiquement à son inscription (trigger, migration 061).
//
// Accès : propriétaire, gestionnaire ou admin du projet (_shared/project-access.ts).

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { canManage, getProjectRole } from '../_shared/project-access.ts'
import { buildCorsHeaders, handlePreflight } from '../_shared/cors.ts'
import { checkRateLimitDB, consumeEmailBudget } from '../_shared/rate-limit-db.ts'
import { createOrReopenInvitation } from '../_shared/invitations.ts'
import { sendInvitationEmails, sendJoinInvitationEmail } from '../_shared/invitation-email.ts'

const MAX_EMAILS = 300
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

interface Body {
  project_id?: string
  emails?: string[]
  message?: string
}

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req)
  if (req.method === 'OPTIONS') return handlePreflight(corsHeaders)
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  try {
    // 1. Auth en premier
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Non authentifié' }, 401)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!

    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return json({ error: 'Session invalide' }, 401)

    const admin = createClient(supabaseUrl, serviceKey)

    // 2. Rate limit (envoi d'invitations, potentiellement d'emails)
    if (await checkRateLimitDB(admin, `add-project-speakers:${user.id}`, { max: 20, windowSec: 3600 })) {
      return json({ error: 'Trop de demandes, réessayez dans une heure' }, 429)
    }

    // 3. Corps
    const body = await req.json() as Body
    if (!body.project_id || !Array.isArray(body.emails)) {
      return json({ error: 'project_id et emails requis' }, 400)
    }

    // 4. Droits sur le projet
    if (!canManage(await getProjectRole(admin, body.project_id, user.id))) {
      return json({ error: 'Accès interdit' }, 403)
    }

    // 5. Normalisation
    const normalized = [...new Set(body.emails.map((e) => String(e).trim().toLowerCase()).filter(Boolean))]
    const invalid = normalized.filter((e) => !EMAIL_RE.test(e))
    const emails = normalized.filter((e) => EMAIL_RE.test(e))
    if (emails.length === 0) return json({ error: 'Aucun email valide' }, 400)
    if (emails.length > MAX_EMAILS) return json({ error: `Maximum ${MAX_EMAILS} emails par envoi` }, 400)
    // Budget global : 300 emails par appel × 20 appels permettaient 6 000
    // emails par heure. Consommé d'avance pour chaque destinataire valide.
    if (await consumeEmailBudget(admin, user.id, emails.length)) {
      return json({ error: 'Limite d\'emails atteinte (500 par heure). Réessayez plus tard.' }, 429)
    }
    const message = body.message?.trim().slice(0, 1000) || null

    // 6. Comptes existants (auth.users n'est lisible qu'en service_role, via l'API admin)
    const existingByEmail = new Map<string, string>()
    for (let page = 1; page <= 50; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
      if (error) throw error
      for (const u of data.users) {
        if (u.email && emails.includes(u.email.toLowerCase())) existingByEmail.set(u.email.toLowerCase(), u.id)
      }
      if (data.users.length < 1000) break
    }

    const existingIds = [...existingByEmail.values()]
    const { data: speakers } = existingIds.length
      ? await admin.from('speaker_profiles').select('id').in('id', existingIds) as unknown as {
          data: { id: string }[] | null
        }
      : { data: [] as { id: string }[] }
    const speakerIds = new Set((speakers ?? []).map((s) => s.id))

    const result = { invited: [] as string[], pending: [] as string[], not_speaker: [] as string[], invalid }
    const newInvitationIds: string[] = []
    const joinEmails: { email: string; token: string }[] = []

    for (const email of emails) {
      const userId = existingByEmail.get(email)

      if (userId && speakerIds.has(userId)) {
        // Compte locuteur existant : invitation directe, ou réouverture d'une
        // invitation refusée / expirée / annulée. Pas d'email si elle est
        // déjà en cours ou acceptée.
        const res = await createOrReopenInvitation(admin, {
          project_id: body.project_id, speaker_id: userId, invited_by: user.id, message,
        })
        if (res.outcome !== 'active') newInvitationIds.push(res.id)
        result.invited.push(email)
        continue
      }

      if (userId) {
        // Compte client ou admin : ne peut pas enregistrer.
        result.not_speaker.push(email)
        continue
      }

      // Pas encore de compte : autorisation d'inscription + mise en attente.
      const { error: wlErr } = await admin.from('allowed_emails').upsert(
        { email, role: 'speaker', source: 'invitation', approved_by: user.id },
        { onConflict: 'email', ignoreDuplicates: true },
      )
      if (wlErr) throw wlErr

      const { data: pendingRows, error: pendErr } = await admin.from('project_pending_speakers').upsert(
        { project_id: body.project_id, email, added_by: user.id },
        { onConflict: 'project_id,email', ignoreDuplicates: true },
      ).select('email') as unknown as { data: { email: string }[] | null; error: Error | null }
      if (pendErr) throw pendErr
      result.pending.push(email)

      // Première mise en attente pour ce projet : email d'invitation à créer un
      // compte, avec le jeton (062) qui pré-remplit l'inscription locuteur.
      if ((pendingRows ?? []).length > 0) {
        const token = await ensureInvitationToken(admin, email)
        if (token) joinEmails.push({ email, token })
      }
    }

    await sendInvitationEmails(admin, newInvitationIds)
    for (const j of joinEmails) {
      await sendJoinInvitationEmail(admin, {
        email: j.email, token: j.token, projectId: body.project_id, invitedBy: user.id, message,
      })
    }

    return json({ data: result })
  } catch (err) {
    console.error('add-project-speakers error:', err)
    return json({ error: 'Erreur lors de l\'ajout des locuteurs' }, 500)
  }
})

/**
 * Jeton d'invitation de allowed_emails (062), créé s'il manque. Renvoie null
 * si l'email a déjà servi (compte créé) : le lien ne fonctionnerait plus.
 */
async function ensureInvitationToken(
  admin: SupabaseClient,
  email: string,
): Promise<string | null> {
  const { data } = await admin
    .from('allowed_emails')
    .select('invitation_token, used_at')
    .eq('email', email)
    .maybeSingle() as unknown as { data: { invitation_token: string | null; used_at: string | null } | null }
  if (!data || data.used_at) return null
  if (data.invitation_token) return data.invitation_token

  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const { error } = await admin
    .from('allowed_emails')
    .update({ invitation_token: token } as never)
    .eq('email', email)
    .is('invitation_token', null)
  if (error) {
    console.error('[add-project-speakers] jeton non enregistré:', error.message)
    return null
  }
  return token
}
