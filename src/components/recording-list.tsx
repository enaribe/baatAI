import { useMemo, useState, useEffect } from 'react'
import {
  Mic, XCircle, Clock, Eye, ChevronDown, CircleCheck, Headphones, AlertTriangle, CircleDot,
} from 'lucide-react'
import { AudioPlayer } from './ui/audio-player'
import { RecordingDetailModal } from './recording-detail-modal'
import { ReviewQueue } from './review-queue'
import { supabase } from '../lib/supabase'
import { translateRejectReasons } from '../lib/qc-translations'
import {
  REVIEW_STATUS_LABELS, getQualitySignals, getReviewStatus,
} from '../lib/recording-review'
import type { ReviewStatus } from '../lib/recording-review'
import type { Recording, Phrase, RecordingSession } from '../types/database'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

interface RecordingListProps {
  recordings: Recording[]
  phrases: Phrase[]
  sessions: RecordingSession[]
  /** Rechargement après une revue client. */
  onReviewed?: () => void
  /** Total réel (project_coverage) : `recordings` est plafonné à 1 000 lignes. */
  totalCount?: number
}

/*
 * Un seul statut par prise (cf. lib/recording-review) : À écouter, Validé,
 * Refusé, plus les états techniques. Avant, deux axes se mélangeaient dans les
 * filtres (QC/pairs d'un côté, avis client de l'autre) sans dire lequel comptait.
 */
type QcFilter = 'all' | ReviewStatus

const filterLabels: Record<QcFilter, string> = {
  all: 'Tous',
  to_review: 'À écouter',
  validated: 'Validés',
  refused: 'Refusés',
  processing: 'En cours',
  failed: 'Échec',
}

/*
 * Colonnes du tableau, une grille par largeur d'écran : les colonnes masquées
 * (display:none) sortent de la grille, le gabarit doit donc suivre. Ordre :
 * phrase · locuteur (md) · statut · SNR (sm) · durée (lg) · audio (lg) · détail.
 * L'audio (bouton + barre + « 0:00 / 0:00 ») demande ~200 px : à 130 px, il
 * débordait sous le bouton Détail. Largeurs fixes, jamais `auto` : chaque ligne
 * est sa propre grille, une colonne `auto` n'aurait pas la même largeur dans
 * l'en-tête (vide) et dans les lignes, d'où un décalage des titres.
 */
const ROW_GRID =
  'grid grid-cols-[minmax(0,1fr)_110px_36px] sm:grid-cols-[minmax(0,1fr)_110px_64px_84px] md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_110px_64px_84px] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_110px_64px_56px_210px_84px]'

export function RecordingList({ recordings, phrases, sessions, onReviewed, totalCount }: RecordingListProps) {
  const total = Math.max(totalCount ?? 0, recordings.length)
  const truncated = total > recordings.length
  const [filter, setFilter] = useState<QcFilter>('all')
  const [selected, setSelected] = useState<Recording | null>(null)
  // File figée à l'ouverture : les prises douteuses d'abord, puis les plus anciennes.
  const [queue, setQueue] = useState<Recording[] | null>(null)

  const phraseMap = useMemo(() => new Map(phrases.map((p) => [p.id, p])), [phrases])
  const sessionMap = useMemo(() => new Map(sessions.map((s) => [s.id, s])), [sessions])

  const counts = useMemo(() => {
    const c: Record<QcFilter, number> = {
      all: recordings.length, to_review: 0, validated: 0, refused: 0, processing: 0, failed: 0,
    }
    for (const r of recordings) c[getReviewStatus(r)]++
    return c
  }, [recordings])

  const filtered = useMemo(() => {
    if (filter === 'all') return recordings
    return recordings.filter((r) => getReviewStatus(r) === filter)
  }, [recordings, filter])

  const openQueue = () => {
    const toReview = recordings
      .filter((r) => getReviewStatus(r) === 'to_review')
      .sort((a, b) =>
        getQualitySignals(b).length - getQualitySignals(a).length
        || a.uploaded_at.localeCompare(b.uploaded_at))
    setQueue(toReview)
  }

  if (recordings.length === 0) {
    return (
      <div>
        <SectionHeader total={0} />
        <EmptyState />
      </div>
    )
  }

  return (
    <div>
      {/* Section header + filters */}
      <div className="flex items-center gap-2 h-[36px] mb-2 -mx-5 lg:-mx-8 px-5 lg:px-8 border-b border-[rgba(255,255,255,0.05)]">
        <ChevronDown className="w-3 h-3 text-[#8a8f98]" strokeWidth={2} />
        <span className="text-[12px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 510 }}>
          Enregistrements
        </span>
        <span className="text-[11px] text-[#62666d]" style={mono}>
          {total}
        </span>

        {counts.to_review > 0 && (
          <button
            type="button"
            onClick={openQueue}
            className="inline-flex items-center gap-1.5 h-[26px] px-2.5 text-[12px] rounded-md text-white bg-[var(--t-accent)] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            style={{ ...sans, fontWeight: 510 }}
          >
            <Headphones className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">Écouter à la chaîne</span>
            <span className="sm:hidden">Écouter</span>
            <span className="tabular-nums opacity-80" style={mono}>{counts.to_review}</span>
          </button>
        )}

        <div className="ml-auto flex items-center gap-1 overflow-x-auto">
          {(Object.keys(filterLabels) as QcFilter[]).map((key) => {
            const on = filter === key
            return (
              <button
                key={key}
                onClick={() => setFilter(key)}
                className="inline-flex items-center gap-1.5 h-[24px] px-2 text-[11px] rounded-md transition-colors whitespace-nowrap"
                style={{
                  ...sans,
                  fontWeight: 510,
                  color: on ? 'var(--t-fg)' : 'var(--t-fg-3)',
                  background: on ? 'rgba(255,255,255,0.05)' : 'transparent',
                  border: `1px solid ${on ? 'rgba(255,255,255,0.08)' : 'transparent'}`,
                }}
              >
                {filterLabels[key]}
                <span className="text-[10px] text-[#62666d] tabular-nums" style={mono}>
                  {counts[key]}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {truncated && (
        <p className="mb-3 px-3 py-2 rounded-md text-[12px] text-[#8a8f98]" style={{ ...sans, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)' }}>
          Les {recordings.length.toLocaleString('fr-FR')} prises les plus récentes sont affichées sur {total.toLocaleString('fr-FR')} : les filtres et l'écoute à la chaîne portent sur elles. Les exports et les heures comptent toutes les prises.
        </p>
      )}

      {filtered.length === 0 ? (
        <EmptyState text="Aucun enregistrement ne correspond à ce filtre." />
      ) : (
        <div
          className="rounded-[8px] overflow-hidden"
          style={{
            background: 'var(--t-surface)',
            border: '1px solid var(--t-border)',
          }}
        >
          {/* Header row */}
          <div
            className={`${ROW_GRID} gap-3 px-4 py-2.5 text-[10px] text-[var(--t-fg-3)] uppercase`}
            style={{
              ...sans,
              fontWeight: 510,
              letterSpacing: '0.04em',
              background: 'var(--t-bg-subtle)',
              borderBottom: '1px solid var(--t-border-subtle)',
            }}
          >
            <span>Phrase</span>
            <span className="hidden md:block">Locuteur</span>
            <span>Statut</span>
            <span className="hidden sm:block text-right">SNR</span>
            <span className="hidden lg:block text-right">Durée</span>
            <span className="hidden lg:block">Audio</span>
            {/* Cellule gardée dans la grille (un sr-only seul, en absolute, en sortirait). */}
            <span><span className="sr-only">Détail</span></span>
          </div>

          {filtered.map((recording, idx) => {
            const phrase = phraseMap.get(recording.phrase_id)
            const session = sessionMap.get(recording.session_id)
            const reasons = translateRejectReasons(recording.rejection_reasons)

            const last = idx === filtered.length - 1

            return (
              <div
                key={recording.id}
                className={`${ROW_GRID} gap-3 px-4 py-3 items-center hover:bg-[var(--t-surface-hover)] transition-colors`}
                style={{
                  borderBottom: last ? 'none' : '1px solid var(--t-border-subtle)',
                }}
              >
                {/* Phrase */}
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] text-[#62666d] tabular-nums shrink-0" style={mono}>
                    #{phrase?.position ?? '?'}
                  </span>
                  <span
                    className="text-[13px] text-[#f7f8f8] truncate"
                    style={sans}
                  >
                    {phrase?.content ?? '—'}
                  </span>
                </div>

                {/* Speaker */}
                <div className="hidden md:flex items-center gap-2 min-w-0">
                  <div
                    className="w-5 h-5 rounded-full flex items-center justify-center text-[9px] shrink-0"
                    style={{
                      background: 'var(--t-fg-5)',
                      color: 'var(--t-fg)',
                      ...sans,
                      fontWeight: 590,
                    }}
                  >
                    {(session?.speaker_name?.[0] ?? 'A').toUpperCase()}
                  </div>
                  <span
                    className="text-[12px] text-[#d0d6e0] truncate"
                    style={sans}
                  >
                    {session?.speaker_name || 'Anonyme'}
                  </span>
                </div>

                {/* Statut */}
                <StatusCell recording={recording} reasons={reasons} />

                {/* SNR */}
                <span
                  className="hidden sm:block text-right text-[12px] tabular-nums"
                  style={{ ...mono, color: recording.snr_db != null ? 'var(--t-fg-2)' : 'var(--t-fg-5)' }}
                >
                  {recording.snr_db != null ? `${recording.snr_db.toFixed(1)} dB` : '—'}
                </span>

                {/* Durée */}
                <span
                  className="hidden lg:block text-right text-[12px] tabular-nums"
                  style={{ ...mono, color: recording.duration_seconds != null ? 'var(--t-fg-2)' : 'var(--t-fg-5)' }}
                >
                  {recording.duration_seconds != null ? `${recording.duration_seconds.toFixed(1)}s` : '—'}
                </span>

                {/* Audio */}
                <div className="hidden lg:block min-w-0">
                  {recording.processed_storage_path ? (
                    <SignedAudioPlayer storagePath={recording.processed_storage_path} bucket="audio-processed" duration={recording.duration_seconds} />
                  ) : recording.raw_storage_path ? (
                    <SignedAudioPlayer storagePath={recording.raw_storage_path} bucket="audio-raw" duration={recording.duration_seconds} />
                  ) : (
                    <span className="text-[12px] text-[#3e3e44]">—</span>
                  )}
                </div>

                {/* Détail */}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSelected(recording)}
                    className="inline-flex items-center gap-1.5 h-[30px] px-2.5 text-[12px] rounded-md whitespace-nowrap text-[var(--t-fg-2)] bg-[var(--t-input-bg)] border border-[var(--t-border)] hover:text-[var(--t-fg)] hover:border-[var(--t-border-strong)] hover:bg-[var(--t-surface-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--t-accent)]"
                    style={{ ...sans, fontWeight: 510 }}
                    aria-label="Voir le détail"
                  >
                    <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span className="hidden sm:inline">Détail</span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {queue && (
        <ReviewQueue
          queue={queue}
          phrases={phraseMap}
          sessions={sessionMap}
          onClose={(changed) => { setQueue(null); if (changed) onReviewed?.() }}
        />
      )}

      {selected && (
        <RecordingDetailModal
          recording={selected}
          phrase={phraseMap.get(selected.phrase_id) ?? null}
          session={sessionMap.get(selected.session_id) ?? null}
          onClose={() => setSelected(null)}
          onReviewed={() => { setSelected(null); onReviewed?.() }}
        />
      )}
    </div>
  )
}

/* ---------- StatusCell ---------- */

const STATUS_STYLE: Record<ReviewStatus, { Icon: typeof Clock; color: string }> = {
  to_review: { Icon: CircleDot, color: 'var(--t-fg-2)' },
  validated: { Icon: CircleCheck, color: 'var(--t-success)' },
  refused: { Icon: XCircle, color: 'var(--t-warning)' },
  processing: { Icon: Clock, color: 'var(--t-fg-3)' },
  failed: { Icon: XCircle, color: 'var(--t-danger-text)' },
}

function StatusCell({ recording, reasons }: { recording: Recording; reasons: string[] }) {
  const status = getReviewStatus(recording)
  const { Icon, color } = STATUS_STYLE[status]
  const signals = status === 'to_review' ? getQualitySignals(recording) : []
  // Sous le statut : le motif du client s'il a refusé, sinon un signal
  // automatique à vérifier, sinon le motif du QC.
  const detail = recording.client_review === 'rejected' && recording.client_feedback
    ? recording.client_feedback
    : signals[0]?.label ?? reasons[0] ?? null

  return (
    <div className="flex flex-col gap-1 min-w-0">
      <span
        className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap"
        style={{ ...sans, fontWeight: 510, color }}
      >
        <Icon className="w-3 h-3 shrink-0" strokeWidth={2} />
        {REVIEW_STATUS_LABELS[status]}
      </span>
      {detail && (
        <span
          className="inline-flex items-center gap-1 text-[10px] text-[var(--t-warning)] truncate"
          style={sans}
          title={detail}
        >
          {signals.length > 0 && <AlertTriangle className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />}
          <span className="truncate">{detail}</span>
        </span>
      )}
    </div>
  )
}

/* ---------- SignedAudioPlayer ---------- */

interface SignedAudioPlayerProps {
  storagePath: string
  bucket: string
  /** Durée connue en base : affichée sans télécharger le fichier. */
  duration: number | null
}

function SignedAudioPlayer({ storagePath, bucket, duration }: SignedAudioPlayerProps) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    supabase.storage
      .from(bucket)
      .createSignedUrl(storagePath, 3600)
      .then(({ data, error }) => {
        if (!cancelled && !error && data?.signedUrl) setUrl(data.signedUrl)
      })
    return () => { cancelled = true }
  }, [storagePath, bucket])

  if (!url) return <span className="text-[12px] text-[#3e3e44]">—</span>
  return <AudioPlayer src={url} className="w-full" knownDuration={duration ?? undefined} />
}

/* ---------- Helpers ---------- */

function SectionHeader({ total }: { total: number }) {
  return (
    <div className="flex items-center gap-2 h-[36px] mb-2 -mx-5 lg:-mx-8 px-5 lg:px-8 border-b border-[rgba(255,255,255,0.05)]">
      <ChevronDown className="w-3 h-3 text-[#8a8f98]" strokeWidth={2} />
      <span className="text-[12px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 510 }}>
        Enregistrements
      </span>
      <span className="text-[11px] text-[#62666d]" style={mono}>
        {total}
      </span>
    </div>
  )
}

function EmptyState({ text = 'Aucun enregistrement pour le moment.' }: { text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div
        className="w-10 h-10 rounded-md flex items-center justify-center mb-3"
        style={{
          background: 'linear-gradient(135deg, rgba(255,255,255,0.08), rgba(255,255,255,0.02))',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <Mic className="w-4 h-4 text-[#8a8f98]" strokeWidth={1.5} />
      </div>
      <p className="text-[13px] text-[#8a8f98]" style={sans}>
        {text}
      </p>
    </div>
  )
}
