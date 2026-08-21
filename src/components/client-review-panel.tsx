import { useState, useCallback } from 'react'
import { CheckCircle2, XCircle, Loader2, AlertTriangle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { ClientReview } from '../types/database'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

interface ClientReviewPanelProps {
  recordingId: string
  currentReview: ClientReview | null
  currentFeedback: string | null
  /** Appelé après un changement d'avis réussi, pour rafraîchir la liste. */
  onReviewed: () => void
}

/**
 * Revue d'un enregistrement par le client owner du projet : valider, ou refuser
 * avec un motif écrit qui est notifié au locuteur.
 *
 * L'écriture passe par la RPC `review_recording` (migration 059) et non par un
 * UPDATE direct : la table `recordings` n'expose aucune policy d'écriture.
 */
export function ClientReviewPanel({
  recordingId, currentReview, currentFeedback, onReviewed,
}: ClientReviewPanelProps) {
  const [rejecting, setRejecting] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [submitting, setSubmitting] = useState<ClientReview | null>(null)
  const [error, setError] = useState('')

  const submit = useCallback(async (review: ClientReview, motif?: string) => {
    setSubmitting(review)
    setError('')
    try {
      const { data, error: rpcError } = await (supabase.rpc as unknown as (
        fn: string, args: Record<string, unknown>,
      ) => Promise<{ data: { success?: boolean; error?: string } | null; error: { message: string } | null }>)(
        'review_recording',
        { p_recording_id: recordingId, p_review: review, p_feedback: motif ?? null },
      )
      if (rpcError) throw new Error(rpcError.message)
      if (data?.error) throw new Error(data.error)
      setRejecting(false)
      setFeedback('')
      onReviewed()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la revue')
    } finally {
      setSubmitting(null)
    }
  }, [recordingId, onReviewed])

  const trimmed = feedback.trim()

  return (
    <div
      className="rounded-lg p-3.5"
      style={{
        background: 'rgba(255,255,255,0.02)',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <div className="flex items-center gap-2 mb-3">
        <span
          className="text-[10px] uppercase tracking-wider text-[#8a8f98]"
          style={mono}
        >
          Votre avis
        </span>
        {currentReview === 'approved' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-[#10b981]" style={sans}>
            <CheckCircle2 className="w-3 h-3" strokeWidth={2} /> Validé
          </span>
        )}
        {currentReview === 'rejected' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-[#fbbf24]" style={sans}>
            <AlertTriangle className="w-3 h-3" strokeWidth={2} /> Refusé
          </span>
        )}
      </div>

      {currentReview === 'rejected' && currentFeedback && !rejecting && (
        <p
          className="text-[12px] text-[#d0d6e0] m-0 mb-3 leading-[1.5]"
          style={sans}
        >
          « {currentFeedback} »
        </p>
      )}

      {rejecting ? (
        <div className="flex flex-col gap-2">
          <textarea
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            autoFocus
            rows={3}
            placeholder="Qu'est-ce qui ne va pas ? Le locuteur lira ce message pour corriger."
            className="w-full rounded-md px-2.5 py-2 text-[13px] text-[#f7f8f8] resize-none outline-none"
            style={{
              ...sans,
              background: 'rgba(255,255,255,0.02)',
              border: '1px solid rgba(255,255,255,0.08)',
            }}
          />
          <div className="flex items-center gap-2">
            <button
              onClick={() => submit('rejected', trimmed)}
              disabled={!trimmed || submitting !== null}
              className="inline-flex items-center gap-1.5 h-[30px] px-3 text-[12px] rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                ...sans, fontWeight: 510,
                color: '#fca5a5',
                background: 'rgba(239,68,68,0.06)',
                border: '1px solid rgba(239,68,68,0.22)',
              }}
            >
              {submitting === 'rejected'
                ? <Loader2 className="w-3 h-3 animate-spin" />
                : <XCircle className="w-3 h-3" strokeWidth={2} />}
              Confirmer le refus
            </button>
            <button
              onClick={() => { setRejecting(false); setFeedback(''); setError('') }}
              className="h-[30px] px-3 text-[12px] rounded-md text-[#8a8f98] hover:text-[#f7f8f8] transition-colors"
              style={{ ...sans, fontWeight: 510 }}
            >
              Annuler
            </button>
          </div>
          {!trimmed && (
            <p className="text-[11px] text-[#62666d] m-0" style={sans}>
              Un motif est obligatoire : c'est ce que le locuteur verra pour corriger.
            </p>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <button
            onClick={() => submit('approved')}
            disabled={submitting !== null}
            className="inline-flex items-center gap-1.5 h-[30px] px-3 text-[12px] rounded-md transition-colors disabled:opacity-40"
            style={{
              ...sans, fontWeight: 510,
              color: '#10b981',
              background: 'rgba(16,185,129,0.06)',
              border: '1px solid rgba(16,185,129,0.22)',
            }}
          >
            {submitting === 'approved'
              ? <Loader2 className="w-3 h-3 animate-spin" />
              : <CheckCircle2 className="w-3 h-3" strokeWidth={2} />}
            {currentReview === 'approved' ? 'Validé' : 'Valider'}
          </button>
          <button
            onClick={() => setRejecting(true)}
            disabled={submitting !== null}
            className="inline-flex items-center gap-1.5 h-[30px] px-3 text-[12px] rounded-md transition-colors disabled:opacity-40"
            style={{
              ...sans, fontWeight: 510,
              color: '#fca5a5',
              background: 'rgba(239,68,68,0.06)',
              border: '1px solid rgba(239,68,68,0.22)',
            }}
          >
            <XCircle className="w-3 h-3" strokeWidth={2} />
            {currentReview === 'rejected' ? 'Modifier le refus' : 'Refuser'}
          </button>
        </div>
      )}

      {error && (
        <p className="text-[11px] text-[#fca5a5] m-0 mt-2" style={sans}>{error}</p>
      )}
    </div>
  )
}
