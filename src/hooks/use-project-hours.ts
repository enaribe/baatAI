import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { ProjectHoursStats } from '../types/database'

interface UseProjectHoursReturn {
  stats: ProjectHoursStats | null
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
}

/** Heures enregistrées / validées d'un projet (RPC project_hours_stats). */
export function useProjectHours(projectId: string | undefined): UseProjectHoursReturn {
  const [stats, setStats] = useState<ProjectHoursStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refetch = useCallback(async () => {
    if (!projectId) return
    setLoading(true)
    setError(null)
    try {
      const { data, error: rpcError } = await (supabase.rpc('project_hours_stats', {
        p_project_id: projectId,
      }) as unknown as Promise<{ data: (ProjectHoursStats & { error?: string }) | null; error: { message: string } | null }>)
      if (rpcError) throw new Error(rpcError.message)
      if (!data || data.error) throw new Error(data?.error ?? 'Statistiques indisponibles')
      setStats(data)
    } catch (err) {
      console.error('useProjectHours error:', err)
      setError(err instanceof Error ? err.message : 'Erreur de chargement des heures')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => { refetch() }, [refetch])

  return { stats, loading, error, refetch }
}
