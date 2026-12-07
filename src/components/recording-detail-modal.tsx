import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, CheckCircle2, XCircle, AlertTriangle, Clock } from 'lucide-react'
import { Badge } from './ui/badge'
import { AudioPlayer } from './ui/audio-player'
import { ClientReviewPanel } from './client-review-panel'
import { supabase } from '../lib/supabase'
import { getRejectionInfo, translateRecordingStatus } from '../lib/qc-translations'
import type { Recording, Phrase, RecordingSession } from '../types/database'

interface RecordingDetailModalProps {
  recording: Recording
  phrase: Phrase | null
  session: RecordingSession | null
  onClose: () => void
  /** Appelé après une revue, pour recharger la liste. À défaut, ferme le modal. */
  onReviewed?: () => void
}

export function RecordingDetailModal({ recording, phrase, session, onClose, onReviewed }: RecordingDetailModalProps) {
  const [rawUrl, setRawUrl] = useState<string | null>(null)
  const [processedUrl, setProcessedUrl] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const loadUrl = async (bucket: string, path: string | null, setter: (u: string) => void) => {
      if (!path) return
      const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600)
      if (!cancelled && !error && data?.signedUrl) setter(data.signedUrl)
    }
    loadUrl('audio-raw', recording.raw_storage_path, setRawUrl)
    loadUrl('audio-processed', recording.processed_storage_path, setProcessedUrl)
    return () => { cancelled = true }
  }, [recording.raw_storage_path, recording.processed_storage_path])

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])

  const statusVariant = recording.processing_status === 'failed'
    ? 'rejected'
    : recording.processing_status === 'completed'
      ? (recording.is_valid ? 'valid' : 'rejected')
      : recording.processing_status === 'processing' || recording.processing_status === 'pending'
        ? 'processing'
        : 'default'

  const uploadedAt = new Date(recording.uploaded_at).toLocaleString('fr-FR', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
  const processedAt = recording.processed_at
    ? new Date(recording.processed_at).toLocaleString('fr-FR', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      })
    : null

  // Rendu à la racine du document : un parent animé (transform) piégeait le
  // `fixed` dans l'onglet, le fond sombre ne couvrait alors qu'une partie de la page.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/60 backdrop-blur-sm animate-fade-in-up"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="recording-detail-title"
    >
      <div
        className="rounded-t-2xl sm:rounded-2xl w-full sm:max-w-[42rem] max-h-[92dvh] overflow-y-auto animate-scale-in border border-[var(--t-border)]"
        style={{
          WebkitOverflowScrolling: 'touch',
          background: 'var(--t-modal-bg)',
          boxShadow: '0 40px 80px -20px rgba(0,0,0,0.45)',
        }}
      >
        <div
          className="sticky top-0 px-5 sm:px-6 py-4 flex items-start justify-between gap-4 z-10 border-b border-[var(--t-border-subtle)]"
          style={{ background: 'var(--t-modal-bg)' }}
        >
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-2.5 flex-wrap">
              <Badge variant={statusVariant}>{translateRecordingStatus(recording.processing_status)}</Badge>
              {recording.is_valid === true && (
                <span className="inline-flex items-center gap-1 text-[12px] text-[var(--t-success)]" style={{ ...sans, fontWeight: 510 }}>
                  <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2} /> Validé
                </span>
              )}
              {recording.is_valid === false && (
                <span className="inline-flex items-center gap-1 text-[12px] text-[var(--t-danger)]" style={{ ...sans, fontWeight: 510 }}>
                  <XCircle className="w-3.5 h-3.5" strokeWidth={2} /> Rejeté
                </span>
              )}
              {recording.qc_profile_used && (
                <Badge variant={recording.qc_profile_used === 'asr' ? 'asr' : 'tts'}>
                  Profil {recording.qc_profile_used.toUpperCase()}
                </Badge>
              )}
            </div>
            <h2
              id="recording-detail-title"
              className="text-[18px] text-[var(--t-fg)] leading-snug break-words m-0"
              style={{ ...sans, fontWeight: 590, letterSpacing: '-0.2px' }}
            >
              {phrase?.content ?? 'Phrase introuvable'}
            </h2>
            <p className="text-[12px] text-[var(--t-fg-3)] mt-1.5 m-0 tabular-nums" style={sans}>
              Phrase #{phrase?.position ?? '?'} · Locuteur : <span className="text-[var(--t-fg-2)]">{session?.speaker_name || 'Anonyme'}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 w-9 h-9 inline-flex items-center justify-center rounded-md text-[var(--t-fg-3)] hover:text-[var(--t-fg)] hover:bg-[var(--t-surface-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--t-accent)]"
            aria-label="Fermer"
          >
            <X className="w-[18px] h-[18px]" strokeWidth={1.75} />
          </button>
        </div>

        <div className="px-5 sm:px-6 py-5 space-y-6">
          {recording.processing_status === 'failed' && (
            <div className="rounded-lg p-3.5 border border-[var(--t-danger-muted-border)] bg-[var(--t-danger-muted-bg)]">
              <div className="flex items-start gap-2">
                <XCircle className="w-4 h-4 text-[var(--t-danger)] mt-0.5 shrink-0" strokeWidth={1.75} />
                <div>
                  <p className="text-[13px] text-[var(--t-danger-text)] m-0" style={{ ...sans, fontWeight: 590 }}>Traitement échoué</p>
                  <p className="text-[12px] text-[var(--t-fg-2)] mt-1 m-0" style={sans}>
                    Le serveur n'a pas pu analyser cet audio.{' '}
                    {recording.rejection_reasons?.[0] ? (getRejectionInfo(recording.rejection_reasons[0])?.label ?? recording.rejection_reasons[0]) : ''}
                  </p>
                </div>
              </div>
            </div>
          )}

          {recording.processing_status === 'completed' && recording.is_valid === false && recording.rejection_reasons && recording.rejection_reasons.length > 0 && (
            <section>
              <SectionTitle>Raisons du rejet</SectionTitle>
              <div className="space-y-2">
                {recording.rejection_reasons.map((code) => {
                  const info = getRejectionInfo(code)
                  return (
                    <div key={code} className="rounded-lg p-3 border border-[var(--t-warning-muted-border)] bg-[var(--t-warning-muted-bg)]">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-[var(--t-warning)] mt-0.5 shrink-0" strokeWidth={1.75} />
                        <div className="flex-1" style={sans}>
                          <p className="text-[13px] text-[var(--t-fg)] m-0" style={{ fontWeight: 590 }}>{info?.label ?? code}</p>
                          {info && (
                            <>
                              <p className="text-[12px] text-[var(--t-fg-2)] mt-0.5 m-0">{info.description}</p>
                              <p className="text-[12px] text-[var(--t-fg-3)] mt-1 m-0">→ {info.advice}</p>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          <section>
            <SectionTitle>Métriques qualité</SectionTitle>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <MetricCard label="Durée" value={recording.duration_seconds} unit="s" decimals={2} />
              <MetricCard label="SNR" value={recording.snr_db} unit="dB" decimals={1} />
              <MetricCard
                label="Clipping"
                value={recording.clipping_pct != null ? recording.clipping_pct * 100 : null}
                unit="%"
                decimals={2}
              />
              <MetricCard
                label="Silence VAD"
                value={recording.silence_ratio != null ? recording.silence_ratio * 100 : null}
                unit="%"
                decimals={1}
              />
            </div>
            {recording.mos_overall != null && (
              <>
                <p className="text-[11px] text-[var(--t-fg-3)] mt-3 mb-2 m-0" style={sans}>
                  Qualité perçue (DNSMOS, note sur 5)
                </p>
                <div className="grid grid-cols-3 gap-2.5">
                  <MetricCard label="Globale" value={recording.mos_overall} unit="/5" decimals={2} />
                  <MetricCard label="Voix" value={recording.mos_signal} unit="/5" decimals={2} />
                  <MetricCard label="Fond" value={recording.mos_noise} unit="/5" decimals={2} />
                </div>
              </>
            )}
            {recording.alignment_gap != null && (
              <p className="text-[12px] text-[var(--t-fg-3)] mt-3 m-0" style={sans}>
                Correspondance texte ↔ audio :{' '}
                <span
                  className="text-[var(--t-fg)]"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {recording.alignment_gap.toFixed(2)}
                </span>{' '}
                {recording.alignment_gap <= 0.3 ? '(conforme à la phrase)' : '(ne semble pas correspondre à la phrase)'}
              </p>
            )}
            {recording.processing_status !== 'completed' && recording.processing_status !== 'failed' && (
              <p className="text-[12px] text-[var(--t-fg-3)] mt-2 m-0" style={sans}>
                Les mesures s'affichent une fois l'audio analysé par le serveur.
              </p>
            )}
          </section>

          <section>
            <SectionTitle>Audio</SectionTitle>
            <div className="space-y-2">
              <AudioBlock label="Brut (WebM)" url={rawUrl} emptyHint={recording.raw_storage_path ? 'Chargement impossible' : 'Aucun fichier'} />
              <AudioBlock label="Traité (WAV)" url={processedUrl} emptyHint="Pas encore disponible" />
            </div>
          </section>

          {/* Revue client : juste sous l'audio, pour trancher après écoute. */}
          <ClientReviewPanel
            recordingId={recording.id}
            currentReview={recording.client_review}
            currentFeedback={recording.client_feedback}
            onReviewed={onReviewed ?? onClose}
          />

          <section>
            <SectionTitle>Informations</SectionTitle>
            <dl className="text-[12px] space-y-1.5 m-0" style={sans}>
              <InfoRow label="Soumis" value={uploadedAt} />
              {processedAt && <InfoRow label="Traité" value={processedAt} />}
              {recording.file_size_bytes != null && (
                <InfoRow label="Taille" value={`${(recording.file_size_bytes / 1024).toFixed(1)} Ko`} />
              )}
            </dl>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  )
}

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }

interface SectionTitleProps {
  children: React.ReactNode
}

function SectionTitle({ children }: SectionTitleProps) {
  return (
    <h3
      className="text-[11px] uppercase text-[var(--t-fg-3)] mb-2.5 m-0"
      style={{ ...sans, fontWeight: 590, letterSpacing: '0.05em' }}
    >
      {children}
    </h3>
  )
}

interface InfoRowProps {
  label: string
  value: string
}

function InfoRow({ label, value }: InfoRowProps) {
  return (
    <div className="flex items-center gap-2">
      <Clock className="w-3.5 h-3.5 text-[var(--t-fg-4)]" strokeWidth={1.75} />
      <dt className="text-[var(--t-fg-3)]">{label} :</dt>
      <dd className="text-[var(--t-fg)] tabular-nums m-0">{value}</dd>
    </div>
  )
}

interface MetricCardProps {
  label: string
  value: number | null
  unit: string
  decimals: number
}

function MetricCard({ label, value, unit, decimals }: MetricCardProps) {
  return (
    <div className="rounded-lg p-3 border border-[var(--t-border)] bg-[var(--t-input-bg)]">
      <p className="text-[10px] uppercase text-[var(--t-fg-3)] m-0" style={{ ...sans, fontWeight: 590, letterSpacing: '0.05em' }}>
        {label}
      </p>
      <p className="text-[16px] tabular-nums mt-1 m-0" style={{ ...sans, fontWeight: 590, color: value != null ? 'var(--t-fg)' : 'var(--t-fg-4)' }}>
        {value != null ? value.toFixed(decimals) : '—'}
        {value != null && <span className="text-[12px] text-[var(--t-fg-3)] ml-1" style={{ fontWeight: 510 }}>{unit}</span>}
      </p>
    </div>
  )
}

interface AudioBlockProps {
  label: string
  url: string | null
  emptyHint?: string
}

function AudioBlock({ label, url, emptyHint }: AudioBlockProps) {
  return (
    <div className="rounded-lg px-3 py-2.5 flex items-center gap-3 border border-[var(--t-border)] bg-[var(--t-input-bg)]">
      <span className="text-[12px] text-[var(--t-fg-2)] shrink-0 w-24" style={{ ...sans, fontWeight: 510 }}>
        {label}
      </span>
      {url ? (
        <AudioPlayer src={url} className="flex-1 min-w-0" />
      ) : (
        <span className="text-[12px] text-[var(--t-fg-4)]" style={sans}>{emptyHint ?? '—'}</span>
      )}
    </div>
  )
}
