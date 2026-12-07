// =============================================
// add-project-manager — ajouter un gestionnaire (association) à un projet
// =============================================
// Réservé au propriétaire du projet ou à un admin (mêmes règles que la RPC
// add_project_manager, 060).
//   - Compte client existant : ajout immédiat via la RPC (appelée avec le JWT
//     de l'appelant, pour qu'elle refasse ses propres contrôles), puis email.
//   - Pas de compte : le propriétaire se porte garant. Email autorisé comme
//     client (allowed_emails), mise en attente (project_pending_managers, 065)
//     et email avec un lien d'inscription pré-rempli (jeton 062). Le trigger
//     065 crée le project_members à l'inscription.
// =============================================

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getProjectRole, isOwnerLevel } from '../_shared/project-access.ts'
import { buildCorsHeaders, handlePreflight } from '../_shared/cors.ts'
import { checkRateLimitDB, consumeEmailBudget } from '../_shared/rate-limit-db.ts'
import { appUrl, sendEmail } from '../_shared/email.ts'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

interface Body {
  project_id?: string
  email?: string
  label?: string
}

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req)
  if (req.method === 'OPTIONS') return handlePreflight(corsHeaders)

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  try {
    // 1. Auth en premier
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Non authentifié' }, 401)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user }, error: authError } = await userClient.auth.getUser()
    if (authError || !user) return json({ error: 'Non authentifié' }, 401)

    const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    // 2. Rate limit : chaque appel peut envoyer un email
    if (await checkRateLimitDB(admin, `add-project-manager:${user.id}`, { max: 30, windowSec: 3600 })) {
      return json({ error: 'Trop de demandes, réessayez dans une heure' }, 429)
    }

    // 3. Entrée
    const body = await req.json() as Body
    const email = String(body.email ?? '').trim().toLowerCase()
    const label = String(body.label ?? '').trim().slice(0, 120) || null
    if (!body.project_id) return json({ error: 'Projet manquant' }, 400)
    if (!EMAIL_RE.test(email)) return json({ error: 'Email invalide' }, 400)

    // 4. Propriétaire ou admin uniquement
    const role = await getProjectRole(admin, body.project_id, user.id)
    if (!isOwnerLevel(role)) {
      return json({ error: 'Seul le propriétaire du projet peut ajouter un gestionnaire' }, 403)
    }
    if (await consumeEmailBudget(admin, user.id, 1)) {
      return json({ error: 'Limite d\'emails atteinte (500 par heure). Réessayez plus tard.' }, 429)
    }

    const { data: project } = await admin.from('projects').select('name, owner_id').eq('id', body.project_id).maybeSingle() as {
      data: { name: string; owner_id: string } | null
    }
    if (!project) return json({ error: 'Projet introuvable' }, 404)
    const inviter = await inviterLabel(admin, user.id)

    // 5. Compte existant ?
    const existing = await findUserByEmail(admin, email)

    if (existing) {
      const { data: rpc, error: rpcErr } = await userClient.rpc('add_project_manager', {
        p_project_id: body.project_id, p_email: email, p_label: label,
      }) as unknown as { data: { success?: boolean; error?: string } | null; error: { message: string } | null }
      if (rpcErr) throw new Error(rpcErr.message)
      if (rpc?.error) return json({ error: rpc.error }, 400)

      const { data: prof } = await admin.from('profiles').select('full_name').eq('id', existing).maybeSingle() as {
        data: { full_name: string | null } | null
      }
      await sendEmail(admin, {
        template: 'manager_added',
        to: email,
        data: compact({
          project_name: project.name,
          inviter,
          label: label ?? undefined,
          full_name: prof?.full_name ?? undefined,
          action_url: `${appUrl()}/project/${body.project_id}`,
        }),
        userId: existing,
        relatedEntityType: 'project',
        relatedId: body.project_id,
      })
      return json({ data: { status: 'added' } })
    }

    // 6. Pas de compte : autorisation + attente + email d'invitation
    const { error: wlErr } = await admin.from('allowed_emails').upsert(
      { email, role: 'client', source: 'invitation', approved_by: user.id },
      { onConflict: 'email', ignoreDuplicates: true },
    )
    if (wlErr) throw new Error(wlErr.message)

    const { data: allowed } = await admin.from('allowed_emails')
      .select('role, used_at, invitation_token').eq('email', email).maybeSingle() as {
        data: { role: string; used_at: string | null; invitation_token: string | null } | null
      }
    // Email déjà autorisé comme locuteur : l'inscription en ferait un locuteur.
    if (allowed && allowed.role !== 'client') {
      return json({ error: 'Cet email est déjà réservé à un compte locuteur : utilisez une autre adresse pour le gestionnaire.' }, 400)
    }

    const { error: pendErr } = await admin.from('project_pending_managers').upsert(
      { project_id: body.project_id, email, label, added_by: user.id },
      { onConflict: 'project_id,email' },
    )
    if (pendErr) throw new Error(pendErr.message)

    let token = allowed?.invitation_token ?? null
    if (!token) {
      token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
      const { error: tokErr } = await admin.from('allowed_emails')
        .update({ invitation_token: token } as never).eq('email', email).is('invitation_token', null)
      if (tokErr) throw new Error(tokErr.message)
    }

    await sendEmail(admin, {
      template: 'manager_join_invitation',
      to: email,
      data: compact({
        project_name: project.name,
        inviter,
        label: label ?? undefined,
        action_url: `${appUrl()}/register?invite=${encodeURIComponent(token)}`,
      }),
      relatedEntityType: 'project',
      relatedId: body.project_id,
    })
    return json({ data: { status: 'pending' } })
  } catch (err) {
    console.error('add-project-manager error:', err)
    return json({ error: 'Impossible d\'ajouter le gestionnaire' }, 500)
  }
})

function compact(o: Record<string, string | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(o)) if (v) out[k] = v
  return out
}

async function inviterLabel(admin: SupabaseClient, userId: string): Promise<string | undefined> {
  const { data } = await admin.from('profiles').select('full_name, organization').eq('id', userId).maybeSingle() as {
    data: { full_name: string | null; organization: string | null } | null
  }
  return data?.organization?.trim() || data?.full_name?.trim() || undefined
}

/** auth.users n'est lisible qu'en service_role, via l'API admin (paginée). */
async function findUserByEmail(admin: SupabaseClient, email: string): Promise<string | null> {
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const hit = data.users.find((u) => u.email?.toLowerCase() === email)
    if (hit) return hit.id
    if (data.users.length < 1000) return null
  }
  return null
}
