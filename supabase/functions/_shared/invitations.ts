// Création ou réouverture d'une invitation projet → locuteur.
// UNIQUE(project_id, speaker_id) : un locuteur qui a refusé, dont l'invitation
// a expiré ou a été annulée ne pouvait jamais être réinvité (l'INSERT échouait).
// On rouvre alors la ligne existante. La notification « invitation reçue »
// part aussi sur réouverture (trigger, migration 071).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

const INVITATION_TTL_DAYS = 14

export interface InvitationInput {
  project_id: string
  speaker_id: string
  invited_by: string
  message: string | null
  rate_snapshot_fcfa?: number | null
  estimated_duration_minutes?: number | null
}

export type InvitationOutcome =
  | { outcome: 'created' | 'reopened'; id: string }
  | { outcome: 'active'; id: string; status: 'pending' | 'accepted' }

export async function createOrReopenInvitation(
  admin: SupabaseClient,
  input: InvitationInput,
): Promise<InvitationOutcome> {
  const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 86_400_000).toISOString()

  const { data: existing, error: selErr } = await admin
    .from('project_invitations')
    .select('id, status, expires_at')
    .eq('project_id', input.project_id)
    .eq('speaker_id', input.speaker_id)
    .maybeSingle()
  if (selErr) throw selErr

  if (existing) {
    const stillPending = existing.status === 'pending'
      && (!existing.expires_at || new Date(existing.expires_at) > new Date())
    if (existing.status === 'accepted' || stillPending) {
      return { outcome: 'active', id: existing.id, status: existing.status }
    }

    // Réouverture, conditionnée au statut lu : deux appels simultanés ne
    // rouvrent qu'une fois.
    const { data: reopened, error: updErr } = await admin
      .from('project_invitations')
      .update({
        status: 'pending',
        invited_by: input.invited_by,
        message: input.message,
        responded_at: null,
        expires_at: expiresAt,
        ...(input.rate_snapshot_fcfa !== undefined ? { rate_snapshot_fcfa: input.rate_snapshot_fcfa } : {}),
        ...(input.estimated_duration_minutes !== undefined
          ? { estimated_duration_minutes: input.estimated_duration_minutes } : {}),
      })
      .eq('id', existing.id)
      .eq('status', existing.status)
      .select('id')
      .maybeSingle()
    if (updErr) throw updErr
    if (!reopened) return { outcome: 'active', id: existing.id, status: 'pending' }
    return { outcome: 'reopened', id: reopened.id }
  }

  const { data: created, error: insErr } = await admin
    .from('project_invitations')
    .insert({ ...input, status: 'pending', expires_at: expiresAt })
    .select('id')
    .single()
  if (insErr) {
    // Course : une autre requête vient de créer la même invitation.
    if ((insErr as { code?: string }).code === '23505') {
      const { data: row } = await admin.from('project_invitations').select('id, status')
        .eq('project_id', input.project_id).eq('speaker_id', input.speaker_id).single()
      return { outcome: 'active', id: row?.id ?? '', status: (row?.status ?? 'pending') as 'pending' | 'accepted' }
    }
    throw insErr
  }
  return { outcome: 'created', id: created.id }
}
