import { useState, useRef, useCallback, useEffect } from 'react'

type RecorderState = 'idle' | 'recording' | 'reviewing'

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

  const start = useCallback(async () => {
    setError(null)
    setDuration(0)
    setBlob(null)
    releasePreview()
    chunks.current = []

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 48000,
        },
      })

      const recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm',
      })

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunks.current.push(e.data)
        }
      }

      recorder.onstop = () => {
        // Stop all tracks
        stream.getTracks().forEach((t) => t.stop())
        clearInterval(timerRef.current)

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
