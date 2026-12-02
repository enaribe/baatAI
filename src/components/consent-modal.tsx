import { useState } from 'react'
import { ShieldCheck, Loader2 } from 'lucide-react'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }

interface ConsentModalProps {
  projectName: string
  consentText: string
  onAccept: () => Promise<void>
  onLeave: () => void
}

/**
 * Consentement exigé par un projet avant le premier enregistrement
 * (ex. publication en licence ouverte). Bloquant : pas de fermeture en un clic
 * à côté, le locuteur accepte ou quitte le projet.
 */
export function ConsentModal({ projectName, consentText, onAccept, onLeave }: ConsentModalProps) {
  const [checked, setChecked] = useState(false)
  const [saving, setSaving] = useState(false)

  const handleAccept = async () => {
    setSaving(true)
    try {
      await onAccept()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-title"
    >
      <div className="w-full sm:max-w-[520px] max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#0f1011] border border-[rgba(255,255,255,0.08)] p-5 sm:p-6">
        <div className="flex items-center gap-2.5 mb-3">
          <ShieldCheck className="w-5 h-5 text-[#7170ff]" strokeWidth={1.75} />
          <h2 id="consent-title" className="text-[17px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 590 }}>
            Avant d'enregistrer
          </h2>
        </div>
        <p className="text-[13px] text-[#8a8f98] mb-3" style={sans}>
          Le projet <span className="text-[#d0d6e0]">{projectName}</span> vous demande d'accepter les conditions suivantes.
        </p>
        <div className="rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4 text-[14px] leading-relaxed text-[#d0d6e0] whitespace-pre-line" style={sans}>
          {consentText}
        </div>

        <label className="flex items-start gap-3 mt-4 cursor-pointer min-h-[44px]">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            className="mt-1 w-5 h-5 accent-[#5e6ad2] shrink-0"
          />
          <span className="text-[14px] text-[#f7f8f8]" style={sans}>
            J'ai lu et j'accepte ces conditions.
          </span>
        </label>

        <div className="mt-5 flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
          <button
            type="button"
            onClick={onLeave}
            className="h-11 px-4 rounded-md text-[14px] text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[rgba(255,255,255,0.04)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
            style={sans}
          >
            Quitter le projet
          </button>
          <button
            type="button"
            onClick={handleAccept}
            disabled={!checked || saving}
            className="h-11 px-5 inline-flex items-center justify-center gap-2 rounded-md bg-[#5e6ad2] text-white text-[14px] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[#6b76dc] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
            style={{ ...sans, fontWeight: 510 }}
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Accepter et commencer
          </button>
        </div>
      </div>
    </div>
  )
}
