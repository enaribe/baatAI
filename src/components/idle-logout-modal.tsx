import { useEffect, useRef } from 'react'
import { Clock } from 'lucide-react'
import { useAuth } from '../hooks/use-auth'
import { useIdleLogout } from '../hooks/use-idle-logout'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }

/** Monté une fois dans App : surveille l'inactivité et prévient avant la déconnexion. */
export function IdleLogoutModal() {
  const { signOut } = useAuth()
  const { secondsLeft, stay } = useIdleLogout()
  const stayRef = useRef<HTMLButtonElement>(null)
  const open = secondsLeft !== null

  useEffect(() => {
    if (open) stayRef.current?.focus()
  }, [open])

  if (secondsLeft === null) return null

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ background: 'rgba(0,0,0,0.85)' }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-title"
        aria-describedby="idle-message"
        className="rounded-t-2xl sm:rounded-2xl p-6 w-full max-w-[440px] max-h-[92dvh] overflow-y-auto"
        style={{
          background: 'var(--t-modal-bg)',
          border: '1px solid rgba(255,255,255,0.08)',
          boxShadow: '0 40px 80px -20px rgba(0,0,0,0.8)',
        }}
      >
        <div className="flex items-start gap-3 mb-5">
          <div
            className="w-9 h-9 rounded-md flex items-center justify-center shrink-0 text-[#d0d6e0]"
            style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}
          >
            <Clock className="w-4 h-4" strokeWidth={1.75} />
          </div>
          <div className="flex-1">
            <h2 id="idle-title" className="text-[15px] text-[#f7f8f8] m-0" style={{ ...sans, fontWeight: 590 }}>
              Vous allez être déconnecté
            </h2>
            <p id="idle-message" className="text-[13px] text-[#d0d6e0] mt-1.5 leading-relaxed" style={sans}>
              Aucune activité récente. Pour protéger votre compte, la session se ferme dans{' '}
              <span className="tabular-nums" style={{ fontWeight: 590 }}>{secondsLeft} s</span>.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => { void signOut() }}
            className="flex-1 h-[40px] text-[13px] rounded-md text-[#d0d6e0] hover:bg-[rgba(255,255,255,0.04)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
            style={{ ...sans, fontWeight: 510 }}
          >
            Se déconnecter
          </button>
          <button
            ref={stayRef}
            type="button"
            onClick={stay}
            className="flex-1 h-[40px] text-[13px] rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
            style={{ ...sans, fontWeight: 510, color: '#ffffff', background: '#5e6ad2' }}
          >
            Rester connecté
          </button>
        </div>
      </div>
    </div>
  )
}
