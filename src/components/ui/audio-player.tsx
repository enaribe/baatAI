import { useState, useRef, useEffect, useCallback } from 'react'
import { Play, Pause } from 'lucide-react'

interface AudioPlayerProps {
  src: string
  className?: string
  /**
   * Durée connue en secondes. Indispensable pour un blob MediaRecorder : son
   * en-tête WebM ne porte pas la durée, donc `audio.duration` vaut Infinity
   * tant que le fichier n'a pas été parcouru en entier.
   */
  knownDuration?: number
  /**
   * Défaut `none` : rien n'est téléchargé avant le clic sur lecture. Une liste
   * d'URL distantes en `auto` télécharge tous les fichiers à chaque affichage
   * (c'est ce qui a épuisé le quota d'egress Supabase). `auto` est réservé aux
   * blobs locaux, déjà en mémoire.
   */
  preload?: 'none' | 'metadata' | 'auto'
}

export function AudioPlayer({ src, className = '', knownDuration, preload = 'none' }: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    // Un WebM de MediaRecorder annonce une durée Infinity : on ne la retient
    // que si elle est exploitable, sinon on garde knownDuration.
    const onLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration)
      }
    }
    const onTimeUpdate = () => setCurrentTime(audio.currentTime)
    const onEnded = () => { setPlaying(false); setCurrentTime(0) }

    audio.addEventListener('loadedmetadata', onLoaded)
    audio.addEventListener('durationchange', onLoaded)
    audio.addEventListener('timeupdate', onTimeUpdate)
    audio.addEventListener('ended', onEnded)

    return () => {
      audio.removeEventListener('loadedmetadata', onLoaded)
      audio.removeEventListener('durationchange', onLoaded)
      audio.removeEventListener('timeupdate', onTimeUpdate)
      audio.removeEventListener('ended', onEnded)
    }
  }, [src])

  // Changement de source : on repart de zéro sans passer par un effet, qui
  // provoquerait un rendu en cascade. React ré-exécute simplement le composant.
  const [renderedSrc, setRenderedSrc] = useState(src)
  if (renderedSrc !== src) {
    setRenderedSrc(src)
    setCurrentTime(0)
    setPlaying(false)
    setDuration(0)
  }

  // La durée connue prime tant que le fichier n'a pas livré la sienne.
  const effectiveDuration = duration > 0
    ? duration
    : (knownDuration && knownDuration > 0 ? knownDuration : 0)

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current
    if (!audio) return
    if (playing) {
      audio.pause()
      setPlaying(false)
      return
    }
    try {
      // play() rejette si la lecture est interrompue : ne pas afficher « pause »
      // alors que rien ne joue.
      await audio.play()
      setPlaying(true)
    } catch {
      setPlaying(false)
    }
  }, [playing])

  const handleSeek = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const audio = audioRef.current
      if (!audio || !effectiveDuration) return
      const rect = e.currentTarget.getBoundingClientRect()
      const ratio = (e.clientX - rect.left) / rect.width
      audio.currentTime = ratio * effectiveDuration
    },
    [effectiveDuration],
  )

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60)
    const s = Math.floor(seconds % 60)
    return `${m}:${s.toString().padStart(2, '0')}`
  }

  const progress = effectiveDuration > 0 ? (currentTime / effectiveDuration) * 100 : 0

  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <audio ref={audioRef} src={src} preload={preload} />

      <button
        onClick={togglePlay}
        className="w-7 h-7 flex items-center justify-center rounded-full bg-[rgba(255,255,255,0.05)] border border-[rgba(255,255,255,0.08)] text-[#f7f8f8] hover:bg-[rgba(255,255,255,0.08)] transition-colors shrink-0"
        aria-label={playing ? 'Pause' : 'Lecture'}
      >
        {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 ml-0.5" />}
      </button>

      <div
        className="flex-1 min-w-[80px] h-1 bg-[rgba(255,255,255,0.08)] rounded-full cursor-pointer"
        onClick={handleSeek}
      >
        <div
          className="h-full rounded-full bg-[#f7f8f8] transition-all duration-100"
          style={{ width: `${progress}%` }}
        />
      </div>

      <span
        className="text-[11px] tabular-nums text-[#8a8f98] shrink-0"
        style={{ fontFamily: 'var(--font-mono)' }}
      >
        {formatTime(currentTime)}/{formatTime(effectiveDuration)}
      </span>
    </div>
  )
}
