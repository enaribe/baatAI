import { useState } from 'react'
import { Loader2, MonitorSmartphone } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/use-auth'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }

export function SignOutEverywhereSection() {
  const { signOutEverywhere } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const handleClick = async () => {
    setBusy(true)
    setError('')
    const { error: signOutError } = await signOutEverywhere()
    if (signOutError) {
      setError('Les appareils n\'ont pas pu être déconnectés. Vérifiez votre connexion et réessayez.')
      setBusy(false)
      return
    }
    navigate('/login')
  }

  return (
    <section className="mt-10">
      <div
        className="text-[11px] text-[#62666d] uppercase mb-3"
        style={{ ...sans, fontWeight: 510, letterSpacing: '0.04em' }}
      >
        Sécurité
      </div>
      <div
        className="rounded-[10px] p-5"
        style={{ background: 'var(--t-surface)', border: '1px solid rgba(255,255,255,0.08)' }}
      >
        <p className="text-[14px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 590 }}>
          Déconnecter tous mes appareils
        </p>
        <p className="text-[12px] text-[#8a8f98] mt-1 leading-relaxed" style={sans}>
          Utile si vous avez oublié de vous déconnecter d'un ordinateur partagé. Cet appareil est aussi
          déconnecté. Sur les autres, l'accès peut durer jusqu'à une heure.
        </p>
        {error && (
          <p role="alert" className="text-[12px] text-[#fca5a5] mt-2" style={sans}>{error}</p>
        )}
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => { void handleClick() }}
            disabled={busy}
            className="inline-flex items-center gap-1.5 h-[34px] px-3 text-[12px] rounded-md text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
            style={{
              ...sans, fontWeight: 510,
              background: 'rgba(255,255,255,0.02)',
              border: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            {busy
              ? <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
              : <MonitorSmartphone className="w-3.5 h-3.5" strokeWidth={1.75} />}
            Tout déconnecter
          </button>
        </div>
      </div>
    </section>
  )
}
