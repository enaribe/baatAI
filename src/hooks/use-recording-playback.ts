import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

interface RecordingPlayback {
  url: string | null
  /** Durée connue (secondes) : un WebM brut n'en porte pas dans son en-tête. */
  duration: number | null
  loading: boolean
  error: string | null
}

interface PlaybackRow {
  raw_storage_path: string | null
  processed_storage_path: string | null
  duration_seconds: number | null
}

/**
 * URL signée de la prise déjà envoyée pour une phrase, pour la réécouter en
 * revenant dessus. Préfère le WAV traité ; tant que le serveur ne l'a pas
 * produit, lit le WebM brut. Seule l'URL est préparée : le lecteur ne
 * télécharge l'audio qu'au clic (preload none), sans coût réseau à l'affichage.
 *
 * `version` : à changer quand la prise est refaite ou retraitée (même id,
 * mêmes chemins) pour obtenir une URL neuve plutôt que l'ancien audio en cache.
 */
export function useRecordingPlayback(recordingId: string | null, version: string): RecordingPlayback {
  const [state, setState] = useState<RecordingPlayback>({ url: null, duration: null, loading: false, error: null })

  useEffect(() => {
    if (!recordingId) {
      setState({ url: null, duration: null, loading: false, error: null })
      return
    }
    let cancelled = false
    setState({ url: null, duration: null, loading: true, error: null })

    const load = async () => {
      try {
        const { data, error } = await (supabase
          .from('recordings')
          .select('raw_storage_path, processed_storage_path, duration_seconds')
          .eq('id', recordingId)
          .single() as unknown as Promise<{ data: PlaybackRow | null; error: { message: string } | null }>)
        if (error || !data) throw new Error('Enregistrement introuvable')

        const bucket = data.processed_storage_path ? 'audio-processed' : 'audio-raw'
        const path = data.processed_storage_path ?? data.raw_storage_path
        if (!path) throw new Error('Audio indisponible')

        const { data: signed, error: urlErr } = await supabase.storage.from(bucket).createSignedUrl(path, 3600)
        if (urlErr || !signed?.signedUrl) throw new Error("Impossible de charger l'audio")
        if (!cancelled) {
          setState({ url: signed.signedUrl, duration: data.duration_seconds, loading: false, error: null })
        }
      } catch (err) {
        if (!cancelled) {
          setState({
            url: null, duration: null, loading: false,
            error: err instanceof Error ? err.message : "Impossible de charger l'audio",
          })
        }
      }
    }
    void load()
    return () => { cancelled = true }
  }, [recordingId, version])

  return state
}
