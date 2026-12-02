import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './use-auth'
import type { Project } from '../types/database'

export interface ProjectWithStats extends Project {
  total_phrases: number
  total_recordings: number
  valid_recordings: number
}

interface UseProjectsReturn {
  projects: ProjectWithStats[]
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
}

export function useProjects(): UseProjectsReturn {
  const { user } = useAuth()
  const [projects, setProjects] = useState<ProjectWithStats[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchProjects = useCallback(async () => {
    if (!user) { setLoading(false); return }

    setLoading(true)
    setError(null)

    try {
      // Projets possédés + projets gérés (gestionnaire, migration 060). On ne
      // s'appuie pas sur la seule RLS : un admin verrait tous les projets.
      const { data: memberRows, error: membersError } = await (supabase
        .from('project_members')
        .select('project_id')
        .eq('user_id', user.id) as unknown as Promise<{ data: { project_id: string }[] | null; error: { message: string } | null }>)
      if (membersError) throw membersError
      const managedIds = (memberRows ?? []).map((m) => m.project_id)

      const ownerFilter = `owner_id.eq.${user.id}`
      const { data: projectsData, error: projectsError } = await supabase
        .from('projects')
        .select('*')
        .or(managedIds.length ? `${ownerFilter},id.in.(${managedIds.join(',')})` : ownerFilter)
        .order('created_at', { ascending: false })

      if (projectsError) throw projectsError

      const rawProjects = (projectsData ?? []) as Project[]

      const projectsWithStats: ProjectWithStats[] = await Promise.all(
        rawProjects.map(async (project) => {
          const [phrasesResult, recordingsResult, validResult] = await Promise.all([
            supabase
              .from('phrases')
              .select('id', { count: 'exact', head: true })
              .eq('project_id', project.id),
            supabase
              .from('recordings')
              .select('id', { count: 'exact', head: true })
              .eq('project_id', project.id),
            supabase
              .from('recordings')
              .select('id', { count: 'exact', head: true })
              .eq('project_id', project.id)
              .eq('is_valid', true),
          ])

          return {
            ...project,
            total_phrases: phrasesResult.count ?? 0,
            total_recordings: recordingsResult.count ?? 0,
            valid_recordings: validResult.count ?? 0,
          }
        }),
      )

      setProjects(projectsWithStats)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur lors du chargement des projets'
      setError(message)
      console.error('useProjects error:', err)
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    fetchProjects()
  }, [fetchProjects])

  return { projects, loading, error, refetch: fetchProjects }
}
