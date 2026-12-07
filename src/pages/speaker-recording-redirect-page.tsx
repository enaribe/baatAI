import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { supabase } from '../lib/supabase'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }

/**
 * /speaker/recordings/:recordingId — cible des notifications de refus.
 * La notification ne porte que recording_id ; l'écran d'enregistrement exige
 * la session. On la retrouve (RLS « Speaker reads own recordings », 018 : un
 * locuteur ne lit que ses propres enregistrements) puis on ouvre la phrase
 * refusée, où s'affiche le motif du client.
 */
export function SpeakerRecordingRedirectPage() {
  const { recordingId } = useParams<{ recordingId: string }>()
  const [target, setTarget] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!recordingId) return
    let cancelled = false
    const resolve = async () => {
      try {
        const { data, error } = await (supabase
          .from('recordings')
          .select('session_id, phrase_id')
          .eq('id', recordingId)
          .maybeSingle() as unknown as Promise<{
            data: { session_id: string; phrase_id: string } | null
            error: { message: string } | null
          }>)
        if (cancelled) return
        if (error || !data) { setFailed(true); return }
        setTarget(`/speaker/record/${data.session_id}?phrase=${encodeURIComponent(data.phrase_id)}`)
      } catch {
        if (!cancelled) setFailed(true)
      }
    }
    resolve()
    return () => { cancelled = true }
  }, [recordingId])

  if (target) return <Navigate to={target} replace />

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-3 px-6 text-center bg-[var(--t-bg)]">
      {failed || !recordingId ? (
        <>
          <p className="text-[14px] text-[var(--t-fg)] m-0" style={{ ...sans, fontWeight: 510 }}>
            Cet enregistrement est introuvable.
          </p>
          <p className="text-[13px] text-[var(--t-fg-3)] m-0" style={sans}>
            Il a peut-être été supprimé. Reprenez depuis vos projets.
          </p>
          <Link to="/speaker/projects" className="text-[13px] text-[var(--t-accent-text)] mt-1" style={{ ...sans, fontWeight: 510 }}>
            Voir mes projets
          </Link>
        </>
      ) : (
        <Loader2 className="w-5 h-5 animate-spin text-[var(--t-fg-3)]" aria-label="Ouverture de l'enregistrement" />
      )}
    </div>
  )
}
