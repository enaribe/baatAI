import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  X, Play, Pause, Check, XCircle, ArrowLeft, ArrowRight, Loader2, AlertTriangle, RotateCcw,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  REJECTION_PRESETS, getQualitySignals, reviewRecording,
} from '../lib/recording-review'
import type { ClientReview, Phrase, Recording, RecordingSession } from '../types/database'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

interface ReviewQueueProps {
  /** File figée à l'ouverture (déjà triée) : rien ne bouge pendant l'écoute. */
  queue: Recording[]
  phrases: Map<string, Phrase>
  sessions: Map<string, RecordingSession>
  /** `changed` : au moins un avis a été donné (la liste doit être rechargée). */
  onClose: (changed: boolean) => void
}

interface Decision {
  review: ClientReview
  feedback: string | null
}

/**
 * Revue « à la chaîne » : une prise à la fois, lecture automatique, une
 * décision en un geste puis passage à la suivante. Pensé pour écouter des
 * centaines de prises d'affilée, au clavier comme au doigt.
 *
 * Raccourcis : Espace lecture/pause · V valider · R refuser (1-5 motif,
 * Entrée confirmer, Échap annuler) · ← précédente · → passer.
 */
export function ReviewQueue({ queue, phrases, sessions, onClose }: ReviewQueueProps) {
  const [index, setIndex] = useState(0)
  const [decisions, setDecisions] = useState<Record<string, Decision>>({})
  const [rejecting, setRejecting] = useState(false)
  const [preset, setPreset] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const [urls, setUrls] = useState<Record<string, string>>({})
  const [urlError, setUrlError] = useState<Record<string, boolean>>({})
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const audioRef = useRef<HTMLAudioElement>(null)

  const done = index >= queue.length
  const current = done ? null : queue[index] ?? null
  const phrase = current ? phrases.get(current.phrase_id) : undefined
  const session = current ? sessions.get(current.session_id) : undefined
  const signals = current ? getQualitySignals(current) : []
  const decided = current ? decisions[current.id] : undefined

  const counts = useMemo(() => {
    let approved = 0; let rejected = 0
    for (const d of Object.values(decisions)) {
      if (d.review === 'approved') approved++
      else rejected++
    }
    return { approved, rejected }
  }, [decisions])

  // URL signée de la prise courante et de la suivante (préchargement : la
  // suivante démarre sans attente réseau).
  useEffect(() => {
    let cancelled = false
    const targets = [queue[index], queue[index + 1]].filter(
      (r): r is Recording => !!r && !urls[r.id] && !urlError[r.id],
    )
    for (const r of targets) {
      const bucket = r.processed_storage_path ? 'audio-processed' : 'audio-raw'
      const path = r.processed_storage_path ?? r.raw_storage_path
      supabase.storage.from(bucket).createSignedUrl(path, 3600).then(({ data, error: e }) => {
        if (cancelled) return
        if (e || !data?.signedUrl) setUrlError((m) => ({ ...m, [r.id]: true }))
        else setUrls((m) => ({ ...m, [r.id]: data.signedUrl }))
      })
    }
    return () => { cancelled = true }
  }, [index, queue, urls, urlError])

  const currentUrl = current ? urls[current.id] : undefined

  // Nouvelle prise : on repart de zéro et on lance la lecture.
  useEffect(() => {
    setProgress(0)
    const audio = audioRef.current
    if (!audio || !currentUrl) return
    audio.currentTime = 0
    audio.play().catch(() => setPlaying(false))
  }, [currentUrl])

  const togglePlay = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      if (audio.ended) audio.currentTime = 0
      audio.play().catch(() => setPlaying(false))
    } else {
      audio.pause()
    }
  }, [])

  const goTo = useCallback((next: number) => {
    setRejecting(false); setPreset(null); setNote(''); setError('')
    setIndex(Math.max(0, Math.min(queue.length, next)))
  }, [queue.length])

  const decide = useCallback(async (review: ClientReview) => {
    if (!current || submitting) return
    const feedback = review === 'rejected'
      ? [preset, note.trim()].filter(Boolean).join(' — ')
      : ''
    if (review === 'rejected' && !feedback) {
      setError('Choisissez un motif ou écrivez-en un : c\'est ce que le locuteur lira.')
      return
    }
    setSubmitting(true); setError('')
    try {
      await reviewRecording(current.id, review, feedback || undefined)
      setDecisions((d) => ({ ...d, [current.id]: { review, feedback: feedback || null } }))
      goTo(index + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la revue')
    } finally {
      setSubmitting(false)
    }
  }, [current, submitting, preset, note, goTo, index])

  const close = useCallback(() => {
    audioRef.current?.pause()
    onClose(Object.keys(decisions).length > 0)
  }, [onClose, decisions])

  // Clavier
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
      if (e.key === 'Escape') {
        e.preventDefault()
        if (rejecting) { setRejecting(false); setPreset(null); setNote(''); setError('') } else close()
        return
      }
      if (typing) {
        if (e.key === 'Enter' && rejecting) { e.preventDefault(); void decide('rejected') }
        return
      }
      if (done) return
      if (e.code === 'Space') { e.preventDefault(); togglePlay() }
      else if (rejecting && /^[1-9]$/.test(e.key)) {
        const p = REJECTION_PRESETS[Number(e.key) - 1]
        if (p) { e.preventDefault(); setPreset(p) }
      } else if (rejecting && e.key === 'Enter') { e.preventDefault(); void decide('rejected') }
      else if (!rejecting && (e.key === 'v' || e.key === 'V')) { e.preventDefault(); void decide('approved') }
      else if (!rejecting && (e.key === 'r' || e.key === 'R')) { e.preventDefault(); setRejecting(true) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(index - 1) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); goTo(index + 1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [rejecting, done, togglePlay, decide, goTo, index, close])

  // Pas de défilement de la page derrière la fenêtre.
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  const reviewedCount = counts.approved + counts.rejected

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Écouter les enregistrements à la chaîne"
    >
      <div
        className="w-full sm:max-w-[640px] max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl flex flex-col"
        style={{ background: 'var(--t-modal-bg)', border: '1px solid var(--t-border)' }}
      >
        {/* En-tête */}
        <div className="flex items-center gap-3 px-5 h-[52px] border-b border-[var(--t-border-subtle)] shrink-0">
          <span className="text-[13px] text-[var(--t-fg)]" style={{ ...sans, fontWeight: 510 }}>
            Écouter à la chaîne
          </span>
          <span className="text-[11px] text-[var(--t-fg-3)] tabular-nums" style={mono}>
            {Math.min(index + 1, queue.length)} / {queue.length}
          </span>
          <span className="ml-auto text-[11px] text-[var(--t-fg-3)] tabular-nums hidden sm:inline" style={mono}>
            <span className="text-[var(--t-success)]">{counts.approved} validées</span>
            {' · '}
            <span className="text-[var(--t-warning)]">{counts.rejected} refusées</span>
          </span>
          <button
            type="button"
            onClick={close}
            aria-label="Fermer"
            className="ml-auto sm:ml-0 w-8 h-8 flex items-center justify-center rounded-md text-[var(--t-fg-3)] hover:text-[var(--t-fg)] hover:bg-[var(--t-surface-hover)] transition-colors"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Barre de progression de la file */}
        <div className="h-[2px] bg-[var(--t-surface-2)] shrink-0">
          <div
            className="h-full bg-[var(--t-accent)] transition-[width] duration-300"
            style={{ width: `${queue.length ? (Math.min(index, queue.length) / queue.length) * 100 : 0}%` }}
          />
        </div>

        {done || !current ? (
          <div className="flex flex-col items-center text-center px-6 py-12 gap-3">
            <div
              className="w-12 h-12 rounded-full flex items-center justify-center"
              style={{ background: 'var(--t-success-muted-bg)', border: '1px solid var(--t-success-muted-border)' }}
            >
              <Check className="w-5 h-5 text-[var(--t-success)]" strokeWidth={2} />
            </div>
            <p className="text-[16px] text-[var(--t-fg)] m-0" style={{ ...sans, fontWeight: 590 }}>
              File terminée
            </p>
            <p className="text-[13px] text-[var(--t-fg-3)] m-0" style={sans}>
              {reviewedCount === 0
                ? 'Aucun avis donné.'
                : `${counts.approved} validée${counts.approved > 1 ? 's' : ''}, ${counts.rejected} refusée${counts.rejected > 1 ? 's' : ''}.`}
              {counts.rejected > 0 && ' Les locuteurs concernés sont prévenus avec votre motif.'}
            </p>
            <div className="flex gap-2 mt-2">
              {queue.length > 0 && (
                <button
                  type="button"
                  onClick={() => goTo(queue.length - 1)}
                  className="inline-flex items-center gap-1.5 h-[34px] px-3 rounded-md text-[13px] text-[var(--t-fg-2)] border border-[var(--t-border)] hover:bg-[var(--t-surface-hover)] transition-colors"
                  style={{ ...sans, fontWeight: 510 }}
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Revenir à la dernière
                </button>
              )}
              <button
                type="button"
                onClick={close}
                className="h-[34px] px-4 rounded-md text-[13px] text-white bg-[var(--t-accent)] hover:opacity-90 transition-opacity"
                style={{ ...sans, fontWeight: 510 }}
              >
                Fermer
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5 px-5 py-5">
            {/* Locuteur + signaux + avis déjà donné */}
            <div className="flex items-center gap-2 flex-wrap min-h-[22px]">
              <span className="text-[12px] text-[var(--t-fg-2)]" style={sans}>
                {session?.speaker_name || 'Locuteur anonyme'}
              </span>
              <span className="text-[11px] text-[var(--t-fg-4)]" style={mono}>
                #{phrase?.position ?? '?'}
                {current.duration_seconds != null && ` · ${current.duration_seconds.toFixed(1)} s`}
              </span>
              {signals.map((s) => (
                <span
                  key={s.key}
                  className="inline-flex items-center gap-1 px-1.5 h-[20px] rounded-full text-[10px]"
                  style={{
                    ...sans,
                    fontWeight: 510,
                    color: 'var(--t-warning)',
                    background: 'var(--t-warning-muted-bg)',
                    border: '1px solid var(--t-warning-muted-border)',
                  }}
                >
                  <AlertTriangle className="w-2.5 h-2.5" strokeWidth={2} />
                  {s.label}
                </span>
              ))}
              {decided && (
                <span
                  className="ml-auto text-[11px]"
                  style={{ ...sans, fontWeight: 510, color: decided.review === 'approved' ? 'var(--t-success)' : 'var(--t-warning)' }}
                >
                  {decided.review === 'approved' ? 'Déjà validée' : 'Déjà refusée'}
                </span>
              )}
            </div>

            {/* La phrase attendue */}
            <p
              className="text-[20px] sm:text-[22px] leading-[1.4] text-[var(--t-fg)] m-0"
              style={{ ...sans, fontWeight: 510 }}
            >
              {phrase?.content ?? '—'}
            </p>

            {/* Lecteur */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={togglePlay}
                disabled={!currentUrl}
                aria-label={playing ? 'Pause' : 'Écouter'}
                className="w-12 h-12 shrink-0 rounded-full flex items-center justify-center bg-[var(--t-fg)] text-[var(--t-bg)] disabled:opacity-40 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--t-accent)]"
              >
                {!currentUrl && !urlError[current.id]
                  ? <Loader2 className="w-4 h-4 animate-spin" />
                  : playing
                    ? <Pause className="w-4 h-4" strokeWidth={2.5} />
                    : <Play className="w-4 h-4 ml-0.5" strokeWidth={2.5} />}
              </button>
              <div className="flex-1 h-[4px] rounded-full bg-[var(--t-surface-2)] overflow-hidden">
                <div className="h-full bg-[var(--t-fg-2)]" style={{ width: `${progress * 100}%` }} />
              </div>
              {urlError[current.id] && (
                <span className="text-[11px] text-[var(--t-danger-text)]" style={sans}>Audio indisponible</span>
              )}
              {currentUrl && (
                <audio
                  ref={audioRef}
                  src={currentUrl}
                  preload="auto"
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={() => { setPlaying(false); setProgress(1) }}
                  onTimeUpdate={(e) => {
                    const a = e.currentTarget
                    if (a.duration && Number.isFinite(a.duration)) setProgress(a.currentTime / a.duration)
                  }}
                />
              )}
            </div>

            {/* Refus : motif en un clic */}
            {rejecting && (
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {REJECTION_PRESETS.map((p, i) => {
                    const on = preset === p
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPreset(on ? null : p)}
                        aria-pressed={on}
                        className="inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-full text-[12px] transition-colors"
                        style={{
                          ...sans,
                          fontWeight: 510,
                          color: on ? 'var(--t-fg)' : 'var(--t-fg-2)',
                          background: on ? 'var(--t-accent-muted-bg)' : 'var(--t-surface)',
                          border: `1px solid ${on ? 'var(--t-accent-muted-border)' : 'var(--t-border)'}`,
                        }}
                      >
                        <span className="text-[10px] text-[var(--t-fg-4)] hidden sm:inline" style={mono}>{i + 1}</span>
                        {p}
                      </button>
                    )
                  })}
                </div>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Précision pour le locuteur (facultatif)"
                  maxLength={300}
                  className="h-[36px] px-3 rounded-md text-[13px] text-[var(--t-fg)] bg-[var(--t-input-bg)] border border-[var(--t-border)] outline-none focus:border-[var(--t-accent)] placeholder:text-[var(--t-fg-4)]"
                  style={sans}
                />
              </div>
            )}

            {error && (
              <p className="text-[12px] text-[var(--t-danger-text)] m-0" style={sans}>{error}</p>
            )}

            {/* Décision */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => goTo(index - 1)}
                disabled={index === 0 || submitting}
                aria-label="Prise précédente"
                className="w-10 h-11 shrink-0 flex items-center justify-center rounded-md text-[var(--t-fg-3)] border border-[var(--t-border)] hover:text-[var(--t-fg)] disabled:opacity-30 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
              </button>

              {rejecting ? (
                <>
                  <button
                    type="button"
                    onClick={() => { setRejecting(false); setPreset(null); setNote(''); setError('') }}
                    disabled={submitting}
                    className="h-11 px-4 rounded-md text-[13px] text-[var(--t-fg-2)] border border-[var(--t-border)] hover:bg-[var(--t-surface-hover)] transition-colors"
                    style={{ ...sans, fontWeight: 510 }}
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => void decide('rejected')}
                    disabled={submitting || (!preset && !note.trim())}
                    className="flex-1 h-11 inline-flex items-center justify-center gap-2 rounded-md text-[14px] text-[var(--t-fg)] border transition-colors disabled:opacity-40"
                    style={{
                      ...sans,
                      fontWeight: 510,
                      background: 'var(--t-danger-muted-bg)',
                      borderColor: 'var(--t-danger-muted-border)',
                    }}
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" strokeWidth={1.75} />}
                    Confirmer le refus
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setRejecting(true)}
                    disabled={submitting}
                    className="flex-1 h-11 inline-flex items-center justify-center gap-2 rounded-md text-[14px] text-[var(--t-fg)] border border-[var(--t-border)] hover:bg-[var(--t-surface-hover)] transition-colors"
                    style={{ ...sans, fontWeight: 510 }}
                  >
                    <XCircle className="w-4 h-4 text-[var(--t-warning)]" strokeWidth={1.75} />
                    Refuser
                    <kbd className="hidden sm:inline text-[10px] text-[var(--t-fg-4)]" style={mono}>R</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => void decide('approved')}
                    disabled={submitting}
                    className="flex-1 h-11 inline-flex items-center justify-center gap-2 rounded-md text-[14px] text-white bg-[var(--t-accent)] hover:opacity-90 transition-opacity disabled:opacity-40"
                    style={{ ...sans, fontWeight: 510 }}
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" strokeWidth={2} />}
                    Valider
                    <kbd className="hidden sm:inline text-[10px] text-white/70" style={mono}>V</kbd>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => goTo(index + 1)}
                disabled={submitting}
                aria-label="Passer sans donner d'avis"
                title="Passer"
                className="w-10 h-11 shrink-0 flex items-center justify-center rounded-md text-[var(--t-fg-3)] border border-[var(--t-border)] hover:text-[var(--t-fg)] disabled:opacity-30 transition-colors"
              >
                <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            <p className="hidden sm:block text-[11px] text-[var(--t-fg-4)] m-0 text-center" style={mono}>
              Espace écouter · V valider · R refuser · 1-5 motif · ← → naviguer · Échap fermer
            </p>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
