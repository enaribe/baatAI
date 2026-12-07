import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import type { ProjectInvitation } from '../types/database'

interface InvitationWithProject extends ProjectInvitation {
  project: {
    name: string
    language_label: string | null
    rate_per_hour_fcfa: number
    usage_type: string
  } | null
}

interface UseSpeakerInvitationsResult {
  invitations: InvitationWithProject[]
  loading: boolean
  error: string | null
  respond: (id: string, status: 'accepted' | 'declined') => Promise<{ error: string | null }>
  refetch: () => Promise<void>
}

export function useSpeakerInvitations(speakerId: string | undefined): UseSpeakerInvitationsResult {
  const [invitations, setInvitations] = useState<InvitationWithProject[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetch = useCallback(async () => {
    if (!speakerId) { setLoading(false); return }
    setLoading(true)
    const { data, error: err } = await supabase
      .from('project_invitations')
      .select('*, project:projects(name, language_label, rate_per_hour_fcfa, usage_type)')
      .eq('speaker_id', speakerId)
      .order('created_at', { ascending: false })
    if (err) setError(err.message)
    setInvitations((data as InvitationWithProject[]) ?? [])
    setLoading(false)
  }, [speakerId])

  useEffect(() => { fetch() }, [fetch])

  // RPC respond_to_invitation (070) : seul le statut change, invitation
  // expirée ou annulée refusée. L'UPDATE direct permettait de changer de projet.
  const respond = useCallback(async (id: string, status: 'accepted' | 'declined') => {
    const { data, error: err } = await (supabase.rpc as unknown as (
      fn: string, args: Record<string, unknown>,
    ) => Promise<{ data: { success?: boolean; error?: string } | null; error: { message: string } | null }>)(
      'respond_to_invitation', { p_invitation_id: id, p_accept: status === 'accepted' },
    )
    if (err) return { error: err.message }
    if (data?.error) return { error: data.error }
    await fetch()
    return { error: null }
  }, [fetch])

  return { invitations, loading, error, respond, refetch: fetch }
}
