import { useState, useCallback } from 'react'
import { CheckCircle2, XCircle, Loader2, AlertTriangle } from 'lucide-react'
import { REJECTION_PRESETS, reviewRecording } from '../lib/recording-review'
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
 * L'écriture passe par la RPC `review_recording` (059, 067 : l'avis décide
 * aussi de is_valid, donc de l'export, des heures et du paiement).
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
      await reviewRecording(recordingId, review, motif)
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
        background: 'var(--t-input-bg)',
        border: '1px solid var(--t-border)',
      }}
    >
      <div className="flex items-center gap-2 mb-3">
        <span
          className="text-[10px] uppercase tracking-wider text-[var(--t-fg-3)]"
          style={mono}
        >
          Votre avis
        </span>
        {currentReview === 'approved' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--t-success)]" style={sans}>
            <CheckCircle2 className="w-3 h-3" strokeWidth={2} /> Validé
          </span>
        )}
        {currentReview === 'rejected' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--t-warning)]" style={sans}>
            <AlertTriangle className="w-3 h-3" strokeWidth={2} /> Refusé
          </span>
        )}
      </div>

      {currentReview === 'rejected' && currentFeedback && !rejecting && (
        <p
          className="text-[12px] text-[var(--t-fg-2)] m-0 mb-3 leading-[1.5]"
          style={sans}
        >
          « {currentFeedback} »
        </p>
      )}

      {rejecting ? (
        <div className="flex flex-col gap-2">
          {/* Motifs en un clic : remplissent le message, toujours modifiable */}
          <div className="flex flex-wrap gap-1.5">
            {REJECTION_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setFeedback(p)}
                aria-pressed={feedback === p}
                className="px-2 h-[26px] rounded-full text-[11px] transition-colors"
                style={{
                  ...sans,
                  fontWeight: 510,
                  color: feedback === p ? 'var(--t-fg)' : 'var(--t-fg-2)',
                  background: feedback === p ? 'var(--t-accent-muted-bg)' : 'var(--t-surface)',
                  border: `1px solid ${feedback === p ? 'var(--t-accent-muted-border)' : 'var(--t-border)'}`,
                }}
              >
                {p}
              </button>
            ))}
          </div>
          <textarea
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            autoFocus
            rows={3}
            placeholder="Qu'est-ce qui ne va pas ? Le locuteur lira ce message pour corriger."
            className="w-full rounded-md px-2.5 py-2 text-[13px] text-[var(--t-fg)] placeholder:text-[var(--t-fg-4)] resize-none outline-none bg-[var(--t-modal-bg)] border border-[var(--t-border)] focus:border-[var(--t-accent)] focus:ring-[3px] focus:ring-[var(--t-accent-ring)]"
            style={sans}
          />
          <div className="flex items-center gap-2">
            <button
              onClick={() => submit('rejected', trimmed)}
              disabled={!trimmed || submitting !== null}
              className="inline-flex items-center gap-1.5 h-[30px] px-3 text-[12px] rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                ...sans, fontWeight: 510,
                color: 'var(--t-danger-text)',
                background: 'var(--t-danger-muted-bg)',
                border: '1px solid var(--t-danger-muted-border)',
              }}
            >
              {submitting === 'rejected'
                ? <Loader2 className="w-3 h-3 animate-spin" />
                : <XCircle className="w-3 h-3" strokeWidth={2} />}
              Confirmer le refus
            </button>
            <button
              onClick={() => { setRejecting(false); setFeedback(''); setError('') }}
              className="h-[30px] px-3 text-[12px] rounded-md text-[var(--t-fg-3)] hover:text-[var(--t-fg)] transition-colors"
              style={{ ...sans, fontWeight: 510 }}
            >
              Annuler
            </button>
          </div>
          {!trimmed && (
            <p className="text-[11px] text-[var(--t-fg-3)] m-0" style={sans}>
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
              color: 'var(--t-success)',
              background: 'var(--t-success-muted-bg)',
              border: '1px solid var(--t-success-muted-border)',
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
              color: 'var(--t-danger-text)',
              background: 'var(--t-danger-muted-bg)',
              border: '1px solid var(--t-danger-muted-border)',
            }}
          >
            <XCircle className="w-3 h-3" strokeWidth={2} />
            {currentReview === 'rejected' ? 'Modifier le refus' : 'Refuser'}
          </button>
        </div>
      )}

      {error && (
        <p className="text-[11px] text-[var(--t-danger-text)] m-0 mt-2" style={sans}>{error}</p>
      )}
    </div>
  )
}
