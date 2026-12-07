import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { PendingManager, PendingSpeaker, ProjectManager } from '../types/database'

export interface AddSpeakersResult {
  invited: string[]
  pending: string[]
  not_speaker: string[]
  invalid: string[]
}

/** added : compte existant, gestionnaire actif. pending : invité par email, en attente d'inscription. */
export type AddManagerStatus = 'added' | 'pending'

interface UseProjectMembersReturn {
  managers: ProjectManager[]
  pendingManagers: PendingManager[]
  pending: PendingSpeaker[]
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
  addManager: (email: string, label: string) => Promise<{ status?: AddManagerStatus; error?: string }>
  removeManager: (userId: string) => Promise<{ error?: string }>
  removePendingManager: (email: string) => Promise<{ error?: string }>
  addSpeakers: (emails: string[], message: string) => Promise<{ data?: AddSpeakersResult; error?: string }>
  removePending: (email: string) => Promise<{ error?: string }>
}

type RpcResult<T> = Promise<{ data: (T & { error?: string }) | null; error: { message: string } | null }>

/**
 * Membres d'un projet : gestionnaires (associations) et locuteurs ajoutés par
 * email en attente d'inscription. Migrations 060 et 061.
 */
export function useProjectMembers(projectId: string | undefined): UseProjectMembersReturn {
  const [managers, setManagers] = useState<ProjectManager[]>([])
  const [pendingManagers, setPendingManagers] = useState<PendingManager[]>([])
  const [pending, setPending] = useState<PendingSpeaker[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refetch = useCallback(async () => {
    if (!projectId) return
    setLoading(true)
    setError(null)
    try {
      const [mgr, pend, pendMgr] = await Promise.all([
        supabase.rpc('list_project_managers', { p_project_id: projectId }) as unknown as RpcResult<{ data: ProjectManager[] }>,
        supabase.from('project_pending_speakers').select('*').eq('project_id', projectId)
          .order('created_at', { ascending: false }) as unknown as Promise<{ data: PendingSpeaker[] | null; error: { message: string } | null }>,
        supabase.from('project_pending_managers').select('*').eq('project_id', projectId)
          .order('created_at', { ascending: false }) as unknown as Promise<{ data: PendingManager[] | null; error: { message: string } | null }>,
      ])
      if (mgr.error) throw new Error(mgr.error.message)
      if (mgr.data?.error) throw new Error(mgr.data.error)
      if (pend.error) throw new Error(pend.error.message)
      if (pendMgr.error) throw new Error(pendMgr.error.message)
      setPendingManagers(pendMgr.data ?? [])
      setManagers(mgr.data?.data ?? [])
      setPending(pend.data ?? [])
    } catch (err) {
      console.error('useProjectMembers error:', err)
      setError(err instanceof Error ? err.message : 'Erreur de chargement des membres')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => { refetch() }, [refetch])

  const addManager = useCallback(async (email: string, label: string) => {
    if (!projectId) return { error: 'Projet introuvable' }
    try {
      // Edge Function (065) : ajoute un compte existant, ou invite par email
      // une association qui n'a pas encore de compte.
      const { data, error: fnError } = await supabase.functions.invoke('add-project-manager', {
        body: { project_id: projectId, email, label },
      }) as unknown as { data: { data?: { status: AddManagerStatus }; error?: string } | null; error: { message: string; context?: Response } | null }
      if (fnError) {
        const body = await fnError.context?.json?.().catch(() => null) as { error?: string } | null
        return { error: body?.error ?? fnError.message }
      }
      if (!data?.data) return { error: data?.error ?? 'Erreur lors de l\'ajout' }
      await refetch()
      return { status: data.data.status }
    } catch (err) {
      console.error('addManager error:', err)
      return { error: 'Impossible d\'ajouter le gestionnaire' }
    }
  }, [projectId, refetch])

  const removeManager = useCallback(async (userId: string) => {
    if (!projectId) return { error: 'Projet introuvable' }
    try {
      const { data, error: rpcError } = await (supabase.rpc('remove_project_manager', {
        p_project_id: projectId, p_user_id: userId,
      }) as unknown as RpcResult<{ success?: boolean }>)
      if (rpcError) return { error: rpcError.message }
      if (data?.error) return { error: data.error }
      await refetch()
      return {}
    } catch (err) {
      console.error('removeManager error:', err)
      return { error: 'Impossible de retirer le gestionnaire' }
    }
  }, [projectId, refetch])

  const removePendingManager = useCallback(async (email: string) => {
    if (!projectId) return { error: 'Projet introuvable' }
    try {
      const { error: delError } = await (supabase.from('project_pending_managers').delete()
        .eq('project_id', projectId).eq('email', email) as unknown as Promise<{ error: { message: string } | null }>)
      if (delError) return { error: delError.message }
      await refetch()
      return {}
    } catch (err) {
      console.error('removePendingManager error:', err)
      return { error: 'Impossible d\'annuler cette invitation' }
    }
  }, [projectId, refetch])

  const addSpeakers = useCallback(async (emails: string[], message: string) => {
    if (!projectId) return { error: 'Projet introuvable' }
    try {
      const { data, error: fnError } = await supabase.functions.invoke('add-project-speakers', {
        body: { project_id: projectId, emails, message },
      }) as unknown as { data: { data?: AddSpeakersResult; error?: string } | null; error: { message: string } | null }
      if (fnError) return { error: fnError.message }
      if (!data?.data) return { error: data?.error ?? 'Erreur lors de l\'ajout' }
      await refetch()
      return { data: data.data }
    } catch (err) {
      console.error('addSpeakers error:', err)
      return { error: 'Impossible d\'ajouter les locuteurs' }
    }
  }, [projectId, refetch])

  const removePending = useCallback(async (email: string) => {
    if (!projectId) return { error: 'Projet introuvable' }
    try {
      const { error: delError } = await (supabase.from('project_pending_speakers').delete()
        .eq('project_id', projectId).eq('email', email) as unknown as Promise<{ error: { message: string } | null }>)
      if (delError) return { error: delError.message }
      await refetch()
      return {}
    } catch (err) {
      console.error('removePending error:', err)
      return { error: 'Impossible de retirer cet email' }
    }
  }, [projectId, refetch])

  return {
    managers, pendingManagers, pending, loading, error, refetch,
    addManager, removeManager, removePendingManager, addSpeakers, removePending,
  }
}
