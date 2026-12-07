import { useState, useCallback, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import type { Export, ExportFormat } from '../types/database'

/** Filtres transmis au serveur (filters_applied). Aucun n'est proposé à l'écran
 * aujourd'hui : le filtre SNR a été retiré (estimation heuristique). */
export type ExportFilters = Record<string, never>

interface UseExportsReturn {
  /** Vrai si la demande est enregistrée ; sinon `error` est rempli. */
  requestExport: (projectId: string, format: ExportFormat, filters?: ExportFilters) => Promise<boolean>
  /** Chemin de la partie dont le lien est en cours de création, sinon null. */
  downloadingPath: string | null
  downloadExport: (storagePath: string, fileName: string) => Promise<void>
  error: string | null
}

export function useExports(): UseExportsReturn {
  const [error, setError] = useState<string | null>(null)
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null)

  const requestExport = useCallback(
    async (projectId: string, format: ExportFormat, filters: ExportFilters = {}) => {
      setError(null)
      try {
        const { error: insertError } = await supabase
          .from('exports')
          .insert({
            project_id: projectId,
            format,
            filters_applied: filters,
          } as never)

        if (insertError) throw insertError
        return true
      } catch (err) {
        const message = err instanceof Error ? err.message : "Erreur lors de la demande d'export"
        setError(message)
        console.error('requestExport error:', err)
        return false
      }
    },
    [],
  )

  /*
   * Lien signé : le navigateur télécharge le fichier lui-même, avec sa barre
   * de progression et sa reprise. L'ancienne version chargeait tout le ZIP en
   * mémoire (Blob) avant de l'enregistrer : au-delà de quelques Go, l'onglet
   * plantait.
   */
  const downloadExport = useCallback(async (storagePath: string, fileName: string) => {
    setDownloadingPath(storagePath)
    setError(null)
    try {
      const { data, error: urlError } = await supabase.storage
        .from('exports')
        .createSignedUrl(storagePath, 60 * 60, { download: fileName })

      if (urlError) throw urlError
      if (!data?.signedUrl) throw new Error('Lien de téléchargement indisponible')

      const a = document.createElement('a')
      a.href = data.signedUrl
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur lors du téléchargement'
      setError(message)
      console.error('downloadExport error:', err)
    } finally {
      setDownloadingPath(null)
    }
  }, [])

  return { requestExport, downloadingPath, downloadExport, error }
}

const POLL_INTERVAL_MS = 4000

interface UseProjectExportsReturn {
  exports: Export[]
  refresh: () => Promise<void>
}

/**
 * Liste des exports d'un projet, tenue à jour pendant la génération.
 * Tant qu'un export est en attente ou en cours, la liste est relue toutes les
 * 4 s : le statut passe seul à « Prêt » ou « Échec ». Seule la table exports
 * est relue, pas tout le projet (20 000 phrases).
 */
export function useProjectExports(projectId: string, initial: Export[]): UseProjectExportsReturn {
  const [exports, setExports] = useState<Export[]>(initial)

  // Le parent recharge le projet (nouvel export demandé) : on repart de sa liste.
  useEffect(() => { setExports(initial) }, [initial])

  const refresh = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('exports')
        .select('*')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false })
      if (error) throw error
      setExports((data ?? []) as unknown as Export[])
    } catch (err) {
      console.error('useProjectExports error:', err)
    }
  }, [projectId])

  const active = exports.some((e) => e.status === 'pending' || e.status === 'generating')
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => { void refresh() }, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [active, refresh])

  return { exports, refresh }
}
