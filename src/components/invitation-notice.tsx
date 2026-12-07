import { CheckCircle2, Info } from 'lucide-react'

interface InvitationNoticeProps {
  /** Lien d'invitation présent mais plus valable. */
  invalid?: boolean
}

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }

/** Bandeau en tête d'inscription quand on arrive par l'email « demande acceptée ». */
export function InvitationNotice({ invalid = false }: InvitationNoticeProps) {
  if (invalid) {
    return (
      <div
        className="flex items-start gap-2.5 px-3.5 py-3 rounded-md text-[13px]"
        style={{ ...sans, color: 'var(--t-fg-2)', background: 'var(--t-surface)', border: '1px solid var(--t-border)' }}
      >
        <Info className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} style={{ color: 'var(--t-fg-3)' }} />
        <span>
          Ce lien d'invitation n'est plus valable : le compte a peut-être déjà été créé. Essayez de vous
          connecter, ou remplissez le formulaire avec l'email de votre demande.
        </span>
      </div>
    )
  }
  return (
    <div
      className="flex items-start gap-2.5 px-3.5 py-3 rounded-md text-[13px]"
      style={{
        ...sans,
        color: 'var(--t-fg)',
        background: 'var(--t-success-muted-bg)',
        border: '1px solid var(--t-success-muted-border)',
      }}
    >
      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} style={{ color: 'var(--t-success)' }} />
      <span>
        Vos informations sont reprises de votre demande d'accès. Vérifiez-les et choisissez un mot de passe.
      </span>
    </div>
  )
}
