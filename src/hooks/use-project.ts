import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import type { Project, Phrase, RecordingSession, Recording, Export } from '../types/database'

export interface ProjectCoverage {
  /** Nombre total de phrases du projet. */
  total: number
  /** Phrases distinctes ayant au moins un enregistrement. */
  covered: number
  /** Phrases distinctes ayant un enregistrement validé. */
  valid: number
  /** Réservations actives (phrases en cours d'enregistrement). */
  activeClaims: number
}

interface UseProjectReturn {
  project: Project | null
  phrases: Phrase[]
  sessions: RecordingSession[]
  recordings: Recording[]
  exports: Export[]
  coverage: ProjectCoverage | null
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
  refetchCoverage: () => Promise<void>
}

export function useProject(projectId: string | undefined): UseProjectReturn {
  const [project, setProject] = useState<Project | null>(null)
  const [phrases, setPhrases] = useState<Phrase[]>([])
  const [sessions, setSessions] = useState<RecordingSession[]>([])
  const [recordings, setRecordings] = useState<Recording[]>([])
  const [exports, setExports] = useState<Export[]>([])
  const [coverage, setCoverage] = useState<ProjectCoverage | null>(null)
  const [loading, setLoading] = useState(true)
  // Projet dont les données sont déjà affichées : un rechargement (realtime,
  // après une revue…) se fait alors en arrière-plan. Repasser `loading` à vrai
  // remplaçait toute la page par le squelette, ce qui démontait les fenêtres
  // ouvertes (revue à la chaîne fermée après chaque avis) et faisait clignoter
  // la page à chaque prise analysée.
  const loadedProjectRef = useRef<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Couverture du projet : agrégat côté serveur (évite de tout charger en
  // mémoire à 20 000 phrases). Rafraîchissable seule sur INSERT realtime.
  const refetchCoverage = useCallback(async () => {
    if (!projectId) return
    const { data, error: covErr } = await (supabase.rpc('project_coverage', {
      p_project_id: projectId,
    }) as unknown as Promise<{
      data: Array<{ total_phrases: number; covered_phrases: number; valid_phrases: number; active_claims: number }> | null
      error: { message: string } | null
    }>)
    const row = data?.[0]
    if (covErr || !row) return
    setCoverage({
      total: row.total_phrases,
      covered: row.covered_phrases,
      valid: row.valid_phrases,
      activeClaims: row.active_claims,
    })
  }, [projectId])

  const fetchAll = useCallback(async () => {
    if (!projectId) return

    if (loadedProjectRef.current !== projectId) setLoading(true)
    setError(null)

    try {
      const [projectRes, phrasesRes, sessionsRes, recordingsRes, exportsRes] = await Promise.all([
        supabase.from('projects').select('*').eq('id', projectId).single(),
        supabase.from('phrases').select('*').eq('project_id', projectId).order('position'),
        supabase.from('recording_sessions').select('*').eq('project_id', projectId).order('created_at', { ascending: false }),
        supabase.from('recordings').select('*').eq('project_id', projectId).order('uploaded_at', { ascending: false }),
        supabase.from('exports').select('*').eq('project_id', projectId).order('created_at', { ascending: false }),
      ])

      if (projectRes.error) throw projectRes.error

      setProject(projectRes.data as unknown as Project)
      setPhrases((phrasesRes.data ?? []) as unknown as Phrase[])
      setSessions((sessionsRes.data ?? []) as unknown as RecordingSession[])
      setRecordings((recordingsRes.data ?? []) as unknown as Recording[])
      setExports((exportsRes.data ?? []) as unknown as Export[])
      loadedProjectRef.current = projectId
      void refetchCoverage()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur lors du chargement du projet'
      setError(message)
      console.error('useProject error:', err)
    } finally {
      setLoading(false)
    }
  }, [projectId, refetchCoverage])

  useEffect(() => {
    fetchAll()
  }, [fetchAll])

  return { project, phrases, sessions, recordings, exports, coverage, loading, error, refetch: fetchAll, refetchCoverage }
}
