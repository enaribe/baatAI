import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import type { AvailableProject } from '../types/database'

export interface ActiveSpeakerProject {
  session_id: string
  project_id: string
  project_name: string
  language_label: string | null
  target_language: string
  rate_per_hour_fcfa: number
  total_phrases: number
  /** Phrases que personne n'a encore lues. */
  remaining_phrases: number
  /** Prises de CE locuteur sur le projet. */
  my_recordings: number
}

interface UseSpeakerActiveProjectsResult {
  projects: ActiveSpeakerProject[]
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
}

/**
 * Projets « en cours » du locuteur : ceux qu'il a rejoints (session), parmi
 * les projets actifs. Même source que la page Projets (get_available_projects,
 * 075). Une phrase n'est lue qu'une fois par projet et les phrases sont
 * réparties entre locuteurs : on ne compare donc pas ses prises au total du
 * projet, on montre ses prises et l'avancement du projet.
 */
export function useSpeakerActiveProjects(speakerId: string | undefined): UseSpeakerActiveProjectsResult {
  const [projects, setProjects] = useState<ActiveSpeakerProject[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchActive = useCallback(async () => {
    if (!speakerId) { setLoading(false); setProjects([]); return }
    setLoading(true)
    setError(null)

    const { data, error: err } = await (supabase.rpc('get_available_projects', { p_speaker_id: speakerId }) as unknown as Promise<{
      data: AvailableProject[] | null
      error: { message: string } | null
    }>)

    if (err) {
      setError(err.message)
      setProjects([])
    } else {
      setProjects((data ?? []).flatMap((p) => p.session_id ? [{
        session_id: p.session_id,
        project_id: p.project_id,
        project_name: p.project_name,
        language_label: p.language_label,
        target_language: p.target_language,
        rate_per_hour_fcfa: p.rate_per_hour_fcfa,
        total_phrases: p.phrase_count,
        remaining_phrases: p.remaining_phrases,
        my_recordings: p.my_recordings,
      }] : []))
    }
    setLoading(false)
  }, [speakerId])

  useEffect(() => { fetchActive() }, [fetchActive])

  return { projects, loading, error, refetch: fetchActive }
}
