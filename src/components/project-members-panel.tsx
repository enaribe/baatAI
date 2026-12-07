import { useState } from 'react'
import { Loader2, Trash2, UserPlus, Users, MailPlus } from 'lucide-react'
import { useProjectMembers, type AddSpeakersResult } from '../hooks/use-project-members'
import { useToast } from '../hooks/use-toast'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Textarea } from './ui/textarea'
import type { ProjectRole } from '../types/database'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

interface ProjectMembersPanelProps {
  projectId: string
  role: ProjectRole
}

/** Découpe une liste collée (lignes, virgules, points-virgules, espaces). */
function parseEmails(raw: string): string[] {
  return raw.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean)
}

export function ProjectMembersPanel({ projectId, role }: ProjectMembersPanelProps) {
  const { notify } = useToast()
  const {
    managers, pendingManagers, pending, loading, error,
    addManager, removeManager, removePendingManager, addSpeakers, removePending,
  } = useProjectMembers(projectId)
  const canEditManagers = role === 'owner' || role === 'admin'

  const [mgrEmail, setMgrEmail] = useState('')
  const [mgrLabel, setMgrLabel] = useState('')
  const [addingMgr, setAddingMgr] = useState(false)

  const [emailsRaw, setEmailsRaw] = useState('')
  const [message, setMessage] = useState('')
  const [addingSpeakers, setAddingSpeakers] = useState(false)
  const [lastResult, setLastResult] = useState<AddSpeakersResult | null>(null)

  const handleAddManager = async () => {
    if (!mgrEmail.trim()) return
    setAddingMgr(true)
    const { status, error: err } = await addManager(mgrEmail.trim(), mgrLabel.trim())
    setAddingMgr(false)
    if (err) { notify({ variant: 'error', title: 'Ajout impossible', message: err }); return }
    notify({
      variant: 'success',
      message: status === 'pending'
        ? 'Invitation envoyée : le gestionnaire sera ajouté dès la création de son compte'
        : 'Gestionnaire ajouté et prévenu par email',
    })
    setMgrEmail(''); setMgrLabel('')
  }

  const handleRemovePendingManager = async (email: string) => {
    const { error: err } = await removePendingManager(email)
    if (err) notify({ variant: 'error', title: 'Annulation impossible', message: err })
  }

  const handleRemoveManager = async (userId: string) => {
    const { error: err } = await removeManager(userId)
    if (err) notify({ variant: 'error', title: 'Retrait impossible', message: err })
  }

  const emails = parseEmails(emailsRaw)

  const handleAddSpeakers = async () => {
    if (emails.length === 0) return
    setAddingSpeakers(true)
    const { data, error: err } = await addSpeakers(emails, message.trim())
    setAddingSpeakers(false)
    if (err || !data) { notify({ variant: 'error', title: 'Ajout impossible', message: err ?? 'Erreur inconnue' }); return }
    setLastResult(data)
    setEmailsRaw('')
    notify({
      variant: 'success',
      message: `${data.invited.length} invité(s), ${data.pending.length} en attente d'inscription`,
    })
  }

  const handleRemovePending = async (email: string) => {
    const { error: err } = await removePending(email)
    if (err) notify({ variant: 'error', title: 'Retrait impossible', message: err })
  }

  if (loading && managers.length === 0 && pending.length === 0) {
    return <div className="flex justify-center py-16"><Loader2 className="w-5 h-5 animate-spin text-[#8a8f98]" /></div>
  }

  return (
    <div className="space-y-6 pb-16 max-w-[760px]">
      {error && <p className="text-[13px] text-[#f87171]" style={sans}>{error}</p>}

      {/* Gestionnaires */}
      <section className="rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4 space-y-4">
        <header className="flex items-start gap-2.5">
          <Users className="w-4 h-4 mt-0.5 text-[#8a8f98]" strokeWidth={1.75} />
          <div>
            <h2 className="text-[14px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 590 }}>Gestionnaires</h2>
            <p className="text-[12px] text-[#8a8f98] mt-0.5" style={sans}>
              Une association gestionnaire dépose le corpus, ajoute ses locuteurs, suit les heures et écoute les enregistrements.
              Elle ne peut ni exporter ni modifier le projet. Si elle n'a pas encore de compte, elle reçoit
              un email pour en créer un, sans passer par une demande d'accès.
            </p>
          </div>
        </header>

        {managers.length === 0 && pendingManagers.length === 0 ? (
          <p className="text-[12px] text-[#62666d]" style={sans}>Aucun gestionnaire pour l'instant.</p>
        ) : (
          <ul className="divide-y divide-[rgba(255,255,255,0.05)]">
            {managers.map((m) => (
              <li key={m.user_id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] text-[#f7f8f8] truncate" style={sans}>{m.label || m.full_name || m.email}</p>
                  <p className="text-[11px] text-[#62666d] truncate" style={mono}>{m.email}</p>
                </div>
                {canEditManagers && (
                  <button
                    type="button"
                    onClick={() => handleRemoveManager(m.user_id)}
                    aria-label={`Retirer ${m.label || m.email}`}
                    className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#8a8f98] hover:text-[#f87171] hover:bg-[rgba(255,255,255,0.04)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                )}
              </li>
            ))}
            {pendingManagers.map((p) => (
              <li key={p.email} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] text-[var(--t-fg)] truncate" style={sans}>{p.label || p.email}</p>
                  <p className="text-[11px] text-[var(--t-fg-3)] truncate" style={mono}>{p.email}</p>
                </div>
                <span
                  className="inline-flex items-center h-[22px] px-2 rounded-full text-[11px] whitespace-nowrap shrink-0"
                  style={{ ...sans, fontWeight: 510, color: 'var(--t-warning)', background: 'var(--t-warning-muted-bg)', border: '1px solid var(--t-warning-muted-border)' }}
                >
                  Invitation envoyée
                </span>
                {canEditManagers && (
                  <button
                    type="button"
                    onClick={() => handleRemovePendingManager(p.email)}
                    aria-label={`Annuler l'invitation de ${p.label || p.email}`}
                    className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#8a8f98] hover:text-[#f87171] hover:bg-[rgba(255,255,255,0.04)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canEditManagers && (
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
            <Input label="Email de l'association" type="email" value={mgrEmail} onChange={(e) => setMgrEmail(e.target.value)}
              placeholder="contact@association.sn" />
            <Input label="Nom affiché" value={mgrLabel} onChange={(e) => setMgrLabel(e.target.value)}
              placeholder="Association Wax" />
            <Button onClick={handleAddManager} disabled={addingMgr || !mgrEmail.trim()}>
              {addingMgr ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
              Ajouter
            </Button>
          </div>
        )}
      </section>

      {/* Locuteurs par email */}
      <section className="rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4 space-y-4">
        <header className="flex items-start gap-2.5">
          <MailPlus className="w-4 h-4 mt-0.5 text-[#8a8f98]" strokeWidth={1.75} />
          <div>
            <h2 className="text-[14px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 590 }}>Ajouter des locuteurs</h2>
            <p className="text-[12px] text-[#8a8f98] mt-0.5" style={sans}>
              Collez les emails de vos membres. Ceux qui ont déjà un compte reçoivent l'invitation tout de suite ;
              les autres peuvent créer leur compte locuteur et la reçoivent à l'inscription.
            </p>
          </div>
        </header>

        <Textarea
          label="Emails (un par ligne, ou séparés par des virgules)"
          value={emailsRaw}
          onChange={(e) => setEmailsRaw(e.target.value)}
          rows={5}
          placeholder={'awa.diop@gmail.com\nmamadou.ba@gmail.com'}
        />
        <Textarea
          label="Message joint à l'invitation (facultatif)"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={2}
          maxLength={1000}
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-[#8a8f98]" style={mono}>{emails.length} email(s)</span>
          <Button variant="primary" onClick={handleAddSpeakers} disabled={addingSpeakers || emails.length === 0}>
            {addingSpeakers ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
            Ajouter {emails.length > 0 ? emails.length : ''} locuteur{emails.length > 1 ? 's' : ''}
          </Button>
        </div>

        {lastResult && (lastResult.not_speaker.length > 0 || lastResult.invalid.length > 0) && (
          <div className="rounded-md border border-[rgba(251,191,36,0.25)] bg-[rgba(251,191,36,0.06)] p-3 text-[12px] text-[#d0d6e0] space-y-1" style={sans}>
            {lastResult.invalid.length > 0 && (
              <p>Emails invalides, ignorés : <span style={mono}>{lastResult.invalid.join(', ')}</span></p>
            )}
            {lastResult.not_speaker.length > 0 && (
              <p>Comptes non locuteurs, ignorés : <span style={mono}>{lastResult.not_speaker.join(', ')}</span></p>
            )}
          </div>
        )}
      </section>

      {/* En attente */}
      <section className="rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
        <h2 className="text-[14px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 590 }}>
          En attente d'inscription <span className="text-[#62666d]" style={mono}>· {pending.length}</span>
        </h2>
        {pending.length === 0 ? (
          <p className="text-[12px] text-[#62666d] mt-2" style={sans}>Tous les locuteurs ajoutés ont créé leur compte.</p>
        ) : (
          <ul className="mt-2 divide-y divide-[rgba(255,255,255,0.05)]">
            {pending.map((p) => (
              <li key={p.email} className="flex items-center gap-3 py-2">
                <span className="flex-1 min-w-0 truncate text-[13px] text-[#d0d6e0]" style={mono}>{p.email}</span>
                <button
                  type="button"
                  onClick={() => handleRemovePending(p.email)}
                  aria-label={`Retirer ${p.email}`}
                  className="w-8 h-8 inline-flex items-center justify-center rounded-md text-[#8a8f98] hover:text-[#f87171] hover:bg-[rgba(255,255,255,0.04)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
