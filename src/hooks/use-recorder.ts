import { useState, useRef, useCallback, useEffect } from 'react'

type RecorderState = 'idle' | 'recording' | 'reviewing'

/*
 * Détection de micro muet. Sur macOS, si Chrome n'a pas l'autorisation
 * Micro du système (ou si l'entrée choisie est coupée), getUserMedia réussit
 * quand même et livre des zéros : on enregistrait alors du silence numérique
 * (-91 dB) sans aucun message. On mesure le pic d'amplitude pendant la prise ;
 * sous ce seuil (~ -50 dBFS, bien en dessous d'une voix même faible), la
 * prise est jetée avec une explication. Si la mesure est impossible
 * (AudioContext indisponible), on ne bloque rien.
 */
const SILENCE_PEAK_THRESHOLD = 0.003
const LEVEL_SAMPLE_MS = 100

// Cas constaté : Chrome avait retenu « Microsoft Teams Audio Device (Virtual) »,
// un micro virtuel muet hors appel, alors que le micro intégré fonctionnait.
const SILENT_MIC_MESSAGE =
  "Aucun son n'a été capté. Vérifiez le micro choisi par le navigateur (icône à gauche de l'adresse → Micro) : " +
  'un micro virtuel (Teams, Zoom…) ou un téléphone connecté reste muet. Choisissez le micro intégré, puis recommencez.'

interface LevelMeter {
  /** Pic d'amplitude mesuré depuis le début (0 → 1). */
  peak: () => number
  close: () => void
}

function createLevelMeter(stream: MediaStream): LevelMeter | null {
  try {
    const Ctor = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    const ctx = new Ctor()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    ctx.createMediaStreamSource(stream).connect(analyser)
    const buf = new Float32Array(analyser.fftSize)
    let peak = 0
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf)
      for (let i = 0; i < buf.length; i++) {
        const v = Math.abs(buf[i] ?? 0)
        if (v > peak) peak = v
      }
    }, LEVEL_SAMPLE_MS)
    return {
      peak: () => peak,
      close: () => {
        clearInterval(timer)
        ctx.close().catch(() => { /* contexte déjà fermé */ })
      },
    }
  } catch {
    return null
  }
}

interface UseRecorderReturn {
  state: RecorderState
  duration: number
  /** Blob du dernier enregistrement, disponible en état 'reviewing'. */
  blob: Blob | null
  /** URL locale (objectURL) du dernier enregistrement, pour réécoute avant envoi. */
  previewUrl: string | null
  start: () => Promise<void>
  stop: () => Promise<Blob | null>
  /** Jette l'enregistrement en attente et revient à 'idle'. */
  discard: () => void
  error: string | null
}

export function useRecorder(): UseRecorderReturn {
  const [state, setState] = useState<RecorderState>('idle')
  const [duration, setDuration] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [blob, setBlob] = useState<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  const mediaRecorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const timerRef = useRef<number>(0)
  const startTimeRef = useRef<number>(0)
  const resolveStop = useRef<((blob: Blob | null) => void) | null>(null)
  const meterRef = useRef<LevelMeter | null>(null)
  // Miroir de previewUrl : le cleanup au démontage ne doit pas dépendre du state,
  // sinon il révoque l'URL courante à chaque re-render.
  const previewUrlRef = useRef<string | null>(null)

  // Une objectURL non révoquée retient le blob en mémoire. Sur un téléphone bas
  // de gamme, 200 phrases enregistrées à la suite finissent par saturer l'onglet.
  const releasePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = null
    }
    setPreviewUrl(null)
  }, [])

  useEffect(() => releasePreview, [releasePreview])

  // Démontage en pleine prise : couper la mesure de niveau et son AudioContext.
  useEffect(() => () => { meterRef.current?.close(); meterRef.current = null }, [])

  const start = useCallback(async () => {
    setError(null)
    setDuration(0)
    setBlob(null)
    releasePreview()
    chunks.current = []

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // Voix brute, sans traitement du navigateur : la réduction de bruit,
        // l'annulation d'écho et le gain automatique laissent des artefacts
        // (son « sous l'eau », volume qui pompe) qu'un modèle TTS reproduit et
        // qu'aucun post-traitement n'enlève. Le bruit réel est jugé par le QC
        // (DNSMOS), pas masqué à la source.
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
          sampleRate: 48000,
        },
      })

      const recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm',
        // Opus à 128 kbit/s : transparent pour la voix ; ~160 Ko pour 10 s,
        // supportable en 3G.
        audioBitsPerSecond: 128000,
      })

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunks.current.push(e.data)
        }
      }

      meterRef.current?.close()
      meterRef.current = createLevelMeter(stream)

      recorder.onstop = () => {
        // Stop all tracks
        stream.getTracks().forEach((t) => t.stop())
        clearInterval(timerRef.current)

        const meter = meterRef.current
        meterRef.current = null
        const silent = meter !== null && meter.peak() < SILENCE_PEAK_THRESHOLD
        meter?.close()
        if (silent) {
          setError(SILENT_MIC_MESSAGE)
          setDuration(0)
          setState('idle')
          resolveStop.current?.(null)
          resolveStop.current = null
          return
        }

        const recorded = new Blob(chunks.current, { type: recorder.mimeType })
        setDuration((Date.now() - startTimeRef.current) / 1000)
        const url = URL.createObjectURL(recorded)
        previewUrlRef.current = url
        setPreviewUrl(url)
        setBlob(recorded)
        setState('reviewing')
        resolveStop.current?.(recorded)
        resolveStop.current = null
      }

      recorder.onerror = () => {
        stream.getTracks().forEach((t) => t.stop())
        clearInterval(timerRef.current)
        meterRef.current?.close()
        meterRef.current = null
        setError("Erreur lors de l'enregistrement")
        setState('idle')
        resolveStop.current?.(null)
        resolveStop.current = null
      }

      mediaRecorder.current = recorder
      recorder.start(100) // collect data every 100ms
      setState('recording')

      startTimeRef.current = Date.now()
      timerRef.current = window.setInterval(() => {
        setDuration(Math.floor((Date.now() - startTimeRef.current) / 1000))
      }, 200)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setError("Accès au micro refusé. Autorisez l'accès dans les paramètres de votre navigateur.")
      } else {
        setError("Impossible d'accéder au microphone.")
      }
      setState('idle')
    }
  }, [releasePreview])

  const stop = useCallback((): Promise<Blob | null> => {
    return new Promise((resolve) => {
      const recorder = mediaRecorder.current
      if (!recorder || recorder.state !== 'recording') {
        resolve(null)
        return
      }

      resolveStop.current = resolve
      recorder.stop()
    })
  }, [])

  const discard = useCallback(() => {
    releasePreview()
    setBlob(null)
    setDuration(0)
    setState('idle')
  }, [releasePreview])

  return { state, duration, blob, previewUrl, start, stop, discard, error }
}
