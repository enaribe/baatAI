import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { MyProjectHours } from '../types/database'

interface UseMyHoursResult {
  hours: MyProjectHours[]
  loading: boolean
  error: string | null
  /** Relit les heures (ex. quand une prise vient d'être analysée). */
  reload: () => Promise<void>
}

/** Heures du locuteur connecté, par projet (RPC my_project_hours). */
export function useMyHours(): UseMyHoursResult {
  const [hours, setHours] = useState<MyProjectHours[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data, error: rpcError } = await (supabase.rpc('my_project_hours') as unknown as Promise<{
        data: MyProjectHours[] | null; error: { message: string } | null
      }>)
      if (rpcError) throw new Error(rpcError.message)
      setHours(data ?? [])
      setError(null)
    } catch (err) {
      console.error('useMyHours error:', err)
      setError(err instanceof Error ? err.message : 'Erreur de chargement des heures')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  return { hours, loading, error, reload: load }
}
