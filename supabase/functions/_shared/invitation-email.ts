// =============================================
// Emails d'invitation des locuteurs
// =============================================
// Une invitation (invite-speaker, invite-speaker-bulk, add-project-speakers) ou
// un rappel (remind-invitation) créait seulement une notification dans l'app :
// un locuteur qui n'ouvre pas Daandé ne la voyait jamais. Ces helpers envoient
// l'email correspondant. Ils ne lèvent jamais : un email raté est tracé dans
// email_logs (via sendEmail) et ne doit pas annuler l'invitation déjà créée.
// =============================================

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { appUrl, sendEmail } from './email.ts'

/** Envois simultanés au plus (Resend limite le débit par seconde). */
const CONCURRENCY = 4

interface InvitationRow {
  id: string
  speaker_id: string
  message: string | null
  expires_at: string | null
  rate_snapshot_fcfa: number | null
  invited_by: string | null
  projects: { name: string; language_label: string | null; owner_id: string } | null
}

function formatExpiry(iso: string | null): string | undefined {
  if (!iso) return undefined
  return `le ${new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`
}

function formatRate(fcfa: number | null): string | undefined {
  if (!fcfa || fcfa <= 0) return undefined
  return `${fcfa.toLocaleString('fr-FR').replace(/ /g, ' ')} FCFA par heure enregistrée`
}

/** Nom affiché de l'invitant : organisation, sinon nom complet. */
async function inviterLabel(admin: SupabaseClient, userId: string | null): Promise<string | undefined> {
  if (!userId) return undefined
  const { data } = await admin.from('profiles').select('full_name, organization').eq('id', userId).maybeSingle() as {
    data: { full_name: string | null; organization: string | null } | null
  }
  return data?.organization?.trim() || data?.full_name?.trim() || undefined
}

async function runLimited<T>(items: T[], fn: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    await Promise.allSettled(items.slice(i, i + CONCURRENCY).map(fn))
  }
}

/**
 * Email « vous êtes invité » (ou « rappel ») pour des invitations existantes,
 * adressé au compte locuteur. Le lien ouvre l'invitation dans l'app.
 */
export async function sendInvitationEmails(
  admin: SupabaseClient,
  invitationIds: string[],
  kind: 'invitation_received' | 'invitation_reminder' = 'invitation_received',
): Promise<void> {
  if (invitationIds.length === 0) return
  try {
    const { data, error } = await admin
      .from('project_invitations')
      .select('id, speaker_id, message, expires_at, rate_snapshot_fcfa, invited_by, projects(name, language_label, owner_id)')
      .in('id', invitationIds) as unknown as { data: InvitationRow[] | null; error: { message: string } | null }
    if (error) throw new Error(error.message)

    const labels = new Map<string, string | undefined>()

    await runLimited(data ?? [], async (inv) => {
      const inviterId = inv.invited_by ?? inv.projects?.owner_id ?? null
      const key = inviterId ?? ''
      if (!labels.has(key)) labels.set(key, await inviterLabel(admin, inviterId))

      const { data: userRes, error: userErr } = await admin.auth.admin.getUserById(inv.speaker_id)
      const email = userRes?.user?.email
      if (userErr || !email) {
        console.error('[invitation-email] email introuvable pour', inv.speaker_id, userErr?.message)
        return
      }
      const { data: prof } = await admin.from('profiles').select('full_name').eq('id', inv.speaker_id).maybeSingle() as {
        data: { full_name: string | null } | null
      }

      const payload: Record<string, string> = {
        project_name: inv.projects?.name ?? 'un projet',
        action_url: `${appUrl()}/speaker/invitations/${inv.id}`,
      }
      const optional: Record<string, string | undefined> = {
        full_name: prof?.full_name?.trim() || undefined,
        language_label: inv.projects?.language_label ?? undefined,
        inviter: labels.get(key),
        message: inv.message ?? undefined,
        rate_label: formatRate(inv.rate_snapshot_fcfa),
        expires_label: formatExpiry(inv.expires_at),
      }
      for (const [k, v] of Object.entries(optional)) if (v) payload[k] = v

      await sendEmail(admin, {
        template: kind,
        to: email,
        data: payload,
        userId: inv.speaker_id,
        relatedEntityType: 'project_invitation',
        relatedId: inv.id,
      })
    })
  } catch (e) {
    console.error('[invitation-email] envoi impossible:', e instanceof Error ? e.message : e)
  }
}

/**
 * Email à une personne sans compte, ajoutée par email à un projet
 * (add-project-speakers). Le lien ouvre l'inscription locuteur, email
 * pré-rempli via le jeton d'invitation (062).
 */
export async function sendJoinInvitationEmail(
  admin: SupabaseClient,
  params: { email: string; token: string; projectId: string; invitedBy: string; message: string | null },
): Promise<void> {
  try {
    const { data: project } = await admin.from('projects').select('name, language_label').eq('id', params.projectId).maybeSingle() as {
      data: { name: string; language_label: string | null } | null
    }
    const payload: Record<string, string> = {
      project_name: project?.name ?? 'un projet',
      action_url: `${appUrl()}/register?invite=${encodeURIComponent(params.token)}`,
    }
    const inviter = await inviterLabel(admin, params.invitedBy)
    if (inviter) payload.inviter = inviter
    if (project?.language_label) payload.language_label = project.language_label
    if (params.message) payload.message = params.message

    await sendEmail(admin, {
      template: 'speaker_join_invitation',
      to: params.email,
      data: payload,
      relatedEntityType: 'project',
      relatedId: params.projectId,
    })
  } catch (e) {
    console.error('[invitation-email] invitation à rejoindre impossible:', e instanceof Error ? e.message : e)
  }
}
