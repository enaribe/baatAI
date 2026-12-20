import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from './use-auth'
import { IDLE_LIMIT_MS } from '../lib/idle-timeout'
import { hasActivity, hasPendingTask, readIdleState, recordActivity } from '../lib/session-activity'

const CHECK_EVERY_MS = 1_000
const WRITE_EVERY_MS = 5_000
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const

interface IdleLogout {
  /** Secondes restantes pendant l'avertissement, `null` sinon. */
  secondsLeft: number | null
  stay: () => void
}

export function useIdleLogout(): IdleLogout {
  const { user, role, signOutIdle } = useAuth()
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const leavingRef = useRef(false)
  const userId = user?.id ?? null
  const enabled = userId !== null && role !== null && IDLE_LIMIT_MS[role] !== null

  const check = useCallback(() => {
    if (!enabled || !userId || !role || leavingRef.current) return
    if (!hasActivity(userId)) recordActivity(userId)
    const state = readIdleState(userId, role)
    if (state.phase === 'expired') {
      leavingRef.current = true
      void signOutIdle()
      return
    }
    if (hasPendingTask()) recordActivity(userId)
    setSecondsLeft(state.phase === 'warning' && !hasPendingTask() ? state.secondsLeft : null)
  }, [enabled, userId, role, signOutIdle])

  useEffect(() => {
    if (!enabled || !userId || !role) return
    leavingRef.current = false
    let lastWrite = 0

    const onActivity = () => {
      const now = Date.now()
      if (now - lastWrite < WRITE_EVERY_MS) return
      // Au réveil d'un ordinateur en veille, le premier mouvement de souris
      // arrive avant le contrôle : il ne doit pas prolonger une session expirée.
      // Pendant l'avertissement, seul le bouton prolonge la session.
      if (hasActivity(userId) && readIdleState(userId, role).phase !== 'active') {
        check()
        return
      }
      lastWrite = now
      recordActivity(userId)
    }
    // `timeupdate` ne remonte pas dans le DOM : on l'écoute en phase de capture.
    const onMedia = (e: Event) => {
      if (e.target instanceof HTMLMediaElement && !e.target.paused) onActivity()
    }
    const onVisible = () => { if (document.visibilityState === 'visible') check() }

    const first = setTimeout(check, 0)
    const interval = setInterval(check, CHECK_EVERY_MS)
    const options = { capture: true, passive: true }
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, onActivity, options)
    document.addEventListener('timeupdate', onMedia, true)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(first)
      clearInterval(interval)
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity, options)
      document.removeEventListener('timeupdate', onMedia, true)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled, userId, role, check])

  const stay = useCallback(() => {
    if (!userId || !role) return
    if (readIdleState(userId, role).phase !== 'expired') recordActivity(userId)
    check()
  }, [userId, role, check])

  return { secondsLeft: enabled ? secondsLeft : null, stay }
}
