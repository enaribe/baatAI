import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'

export interface TeamMember {
  speaker_id: string
  full_name: string | null
  avatar_url: string | null
  city: string | null
  is_certified: boolean
  reliability_score: number | null
  session_id: string
  session_status: string
  total_recorded: number
  total_validated: number
  joined_at: string
}

interface UseProjectTeamResult {
  members: TeamMember[]
  totalPhrases: number
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
}

export function useProjectTeam(projectId: string | undefined): UseProjectTeamResult {
  const [members, setMembers] = useState<TeamMember[]>([])
  const [totalPhrases, setTotalPhrases] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchTeam = useCallback(async () => {
    if (!projectId) { setLoading(false); return }
    setLoading(true)
    setError(null)

    // Total phrases pour calcul de progression
    const { count: phraseCount } = await supabase
      .from('phrases')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', projectId)
    setTotalPhrases(phraseCount ?? 0)

    // Sessions actives ou complétées avec speaker_id
    const { data: sessions, error: sessErr } = await supabase
      .from('recording_sessions')
      .select(`
        id, status, total_recorded, created_at, speaker_id,
        speaker:speaker_profiles(
          avatar_url, city, is_certified, reliability_score
        )
      `)
      .eq('project_id', projectId)
      .not('speaker_id', 'is', null)
      .order('created_at', { ascending: false }) as unknown as {
        data: {
          id: string
          status: string
          total_recorded: number
          created_at: string
          speaker_id: string
          speaker: {
            avatar_url: string | null
            city: string | null
            is_certified: boolean
            reliability_score: number | null
          } | null
        }[] | null
        error: { message: string } | null
      }

    if (sessErr) {
      setError(sessErr.message)
      setLoading(false)
      return
    }

// Noms via la RPC project_speaker_names (064) : un client ne peut pas lire
// le `profiles` des locuteurs, une jointure profiles!inner vidait la liste.
    const { data: names, error: namesErr } = await supabase
      .rpc('project_speaker_names', { p_project_id: projectId }) as unknown as {
        data: { speaker_id: string; full_name: string | null }[] | null
        error: { message: string } | null
      }
    if (namesErr) {
      setError(namesErr.message)
      setLoading(false)
      return
    }
    const nameById = new Map((names ?? []).map(n => [n.speaker_id, n.full_name]))

    const sessionIds = (sessions ?? []).map(s => s.id)
    const validatedCounts = new Map<string, number>()

    if (sessionIds.length > 0) {
      // Comptage exact par session : lire les lignes plafonnait à 1 000
      // prises validées pour tout le projet (compteurs faux au-delà).
      let results: (readonly [string, number])[]
      try {
        results = await Promise.all(sessionIds.map(async (sid) => {
        const { count, error: cErr } = await (supabase
          .from('recordings')
          .select('id', { count: 'exact', head: true })
          .eq('session_id', sid)
          .eq('is_valid', true) as unknown as Promise<{ count: number | null; error: { message: string } | null }>)
        if (cErr) throw new Error(cErr.message)
        return [sid, count ?? 0] as const
        }))
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur de chargement de l\'équipe')
        setLoading(false)
        return
      }
      for (const [sid, n] of results) validatedCounts.set(sid, n)
    }

    const team: TeamMember[] = (sessions ?? []).map(s => ({
      speaker_id: s.speaker_id,
      full_name: nameById.get(s.speaker_id) ?? null,
      avatar_url: s.speaker?.avatar_url ?? null,
      city: s.speaker?.city ?? null,
      is_certified: s.speaker?.is_certified ?? false,
      reliability_score: s.speaker?.reliability_score ?? null,
      session_id: s.id,
      session_status: s.status,
      total_recorded: s.total_recorded,
      total_validated: validatedCounts.get(s.id) ?? 0,
      joined_at: s.created_at,
    }))

    setMembers(team)
    setLoading(false)
  }, [projectId])

  useEffect(() => { fetchTeam() }, [fetchTeam])

  return { members, totalPhrases, loading, error, refetch: fetchTeam }
}
