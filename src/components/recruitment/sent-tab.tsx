import { useState } from 'react'
import {
  Loader2, Mail, MoreHorizontal, X, RotateCw, Check, Clock,
  XCircle, Ban,
} from 'lucide-react'
import { useProjectInvitations, type ProjectInvitationWithSpeaker } from '../../hooks/use-project-invitations'
import { useToast } from '../../hooks/use-toast'
import { supabase } from '../../lib/supabase'
import type { InvitationStatus } from '../../types/database'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

interface SentTabProps {
  projectId: string
}

/* Couleurs en jetons de thème (--t-*) : lisibles en clair comme en sombre. */
const statusMeta: Record<InvitationStatus, { label: string; color: string; bg: string; border: string }> = {
  pending: { label: 'En attente', color: 'var(--t-warning)', bg: 'var(--t-warning-muted-bg)', border: 'var(--t-warning-muted-border)' },
  accepted: { label: 'Acceptée', color: 'var(--t-success)', bg: 'var(--t-success-muted-bg)', border: 'var(--t-success-muted-border)' },
  declined: { label: 'Déclinée', color: 'var(--t-fg-3)', bg: 'var(--t-surface)', border: 'var(--t-border)' },
  expired: { label: 'Expirée', color: 'var(--t-fg-3)', bg: 'var(--t-surface)', border: 'var(--t-border)' },
  cancelled: { label: 'Annulée', color: 'var(--t-fg-3)', bg: 'var(--t-surface)', border: 'var(--t-border)' },
}

function relativeTime(iso: string): string {
  const d = new Date(iso)
  const diff = Date.now() - d.getTime()
  // Date future (échéance d'expiration) : « dans 13 j », pas « à l'instant ».
  const future = diff < 0
  const mins = Math.floor(Math.abs(diff) / 60000)
  const ago = (v: string) => (future ? `dans ${v}` : `il y a ${v}`)
  if (mins < 1) return 'à l\'instant'
  if (mins < 60) return ago(`${mins} min`)
  const hours = Math.floor(mins / 60)
  if (hours < 24) return ago(`${hours} h`)
  const days = Math.floor(hours / 24)
  if (days < 30) return ago(`${days} j`)
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

function isWithinLastWeek(iso: string): boolean {
  return Date.now() - new Date(iso).getTime() < 7 * 24 * 60 * 60 * 1000
}

interface InvitationRowProps {
  inv: ProjectInvitationWithSpeaker
  onCancel: () => void
  onRemind: () => void
  busyAction: 'cancel' | 'remind' | null
  last: boolean
}

function InvitationRow({ inv, onCancel, onRemind, busyAction, last }: InvitationRowProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const meta = statusMeta[inv.status] ?? statusMeta.pending
  const speakerName = inv.speaker?.full_name ?? 'Locuteur'
  const initial = speakerName.trim()[0]?.toUpperCase() ?? '?'

  const remindedRecently = inv.reminded_at ? isWithinLastWeek(inv.reminded_at) : false

  return (
    <div
      className="px-4 py-3.5"
      style={{ borderBottom: last ? 'none' : '1px solid var(--t-border-subtle)' }}
    >
      <div className="flex items-center gap-3">
        <div
          className="w-8 h-8 rounded-full flex items-center justify-center text-[12px] shrink-0 overflow-hidden"
          style={{ ...sans, fontWeight: 590, background: 'var(--t-surface-2)', color: 'var(--t-fg)', border: '1px solid var(--t-border)' }}
        >
          {inv.speaker?.avatar_url
            ? <img src={inv.speaker.avatar_url} alt="" className="w-full h-full object-cover" />
            : initial}
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-[14px] text-[var(--t-fg)] truncate m-0" style={{ ...sans, fontWeight: 510 }}>
            {speakerName}
          </p>
          <p className="text-[12px] text-[var(--t-fg-3)] mt-0.5 m-0" style={sans}>
            Invité {relativeTime(inv.created_at)}
            {inv.status === 'pending' && inv.expires_at && <> · expire {relativeTime(inv.expires_at)}</>}
            {inv.responded_at && <> · répondu {relativeTime(inv.responded_at)}</>}
          </p>
        </div>

        <span
          className="inline-flex items-center gap-1.5 h-[22px] px-2 rounded-full text-[11px] whitespace-nowrap shrink-0"
          style={{ ...sans, fontWeight: 510, color: meta.color, background: meta.bg, border: `1px solid ${meta.border}` }}
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: meta.color }} aria-hidden />
          {meta.label}
        </span>

        {inv.status === 'pending' ? (
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen(v => !v)}
              aria-label="Actions sur l'invitation"
              aria-expanded={menuOpen}
              className="w-8 h-8 flex items-center justify-center rounded-md text-[var(--t-fg-3)] hover:text-[var(--t-fg)] hover:bg-[var(--t-surface-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--t-accent)]"
            >
              {busyAction ? <Loader2 className="w-4 h-4 animate-spin" /> : <MoreHorizontal className="w-4 h-4" />}
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                <div
                  className="absolute right-0 top-full mt-1 z-20 w-44 rounded-lg overflow-hidden animate-scale-in py-1"
                  style={{ background: 'var(--t-modal-bg)', border: '1px solid var(--t-border)', boxShadow: '0 12px 32px -8px rgba(0,0,0,0.35)' }}
                >
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); onRemind() }}
                    disabled={busyAction !== null || remindedRecently}
                    className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-[var(--t-fg)] hover:bg-[var(--t-surface-hover)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    style={sans}
                  >
                    <RotateCw className="w-3.5 h-3.5" strokeWidth={1.75} />
                    {remindedRecently ? 'Déjà relancé cette semaine' : 'Relancer'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); onCancel() }}
                    disabled={busyAction !== null}
                    className="w-full flex items-center gap-2 px-3 py-2 text-[13px] text-[var(--t-danger-text)] hover:bg-[var(--t-danger-muted-bg)] transition-colors disabled:opacity-40"
                    style={sans}
                  >
                    <Ban className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Annuler l'invitation
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <span className="w-8 shrink-0" aria-hidden />
        )}
      </div>

      {inv.message && (
        <p
          className="text-[12px] text-[var(--t-fg-2)] mt-2.5 ml-11 m-0 leading-relaxed rounded-md px-3 py-2"
          style={{ ...sans, background: 'var(--t-surface)', borderLeft: '2px solid var(--t-border-strong)' }}
        >
          « {inv.message} »
        </p>
      )}
    </div>
  )
}

export function SentTab({ projectId }: SentTabProps) {
  const { notify } = useToast()
  const { invitations, loading, error, refetch } = useProjectInvitations(projectId)
  const [busyMap, setBusyMap] = useState<Record<string, 'cancel' | 'remind' | null>>({})
  const [filter, setFilter] = useState<'all' | 'pending' | 'accepted' | 'declined' | 'cancelled'>('all')

  const counts = {
    all: invitations.length,
    pending: invitations.filter(i => i.status === 'pending').length,
    accepted: invitations.filter(i => i.status === 'accepted').length,
    declined: invitations.filter(i => i.status === 'declined').length,
    cancelled: invitations.filter(i => i.status === 'cancelled').length,
  }

  const filtered = filter === 'all' ? invitations : invitations.filter(i => i.status === filter)

  const cancel = async (id: string) => {
    setBusyMap(m => ({ ...m, [id]: 'cancel' }))
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('Session expirée, reconnectez-vous.')
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/cancel-invitation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string },
        body: JSON.stringify({ invitation_id: id }),
      })
      const json = await res.json() as { data?: unknown; error?: string }
      if (json.error) {
        notify({ variant: 'error', title: 'Échec', message: json.error })
      } else {
        notify({ variant: 'success', message: 'Invitation annulée' })
        await refetch()
      }
    } catch (e) {
      notify({ variant: 'error', title: 'Échec', message: e instanceof Error ? e.message : 'Erreur réseau' })
    } finally {
      setBusyMap(m => ({ ...m, [id]: null }))
    }
  }

  const remind = async (id: string) => {
    setBusyMap(m => ({ ...m, [id]: 'remind' }))
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('Session expirée, reconnectez-vous.')
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/remind-invitation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string },
        body: JSON.stringify({ invitation_id: id }),
      })
      const json = await res.json() as { data?: unknown; error?: string }
      if (json.error) {
        notify({ variant: 'warning', message: json.error })
      } else {
        notify({ variant: 'success', message: 'Rappel envoyé' })
        await refetch()
      }
    } catch (e) {
      notify({ variant: 'error', title: 'Échec', message: e instanceof Error ? e.message : 'Erreur réseau' })
    } finally {
      setBusyMap(m => ({ ...m, [id]: null }))
    }
  }

  const filterTabs: { key: typeof filter; label: string; icon: typeof Clock }[] = [
    { key: 'all', label: 'Toutes', icon: Mail },
    { key: 'pending', label: 'En attente', icon: Clock },
    { key: 'accepted', label: 'Acceptées', icon: Check },
    { key: 'declined', label: 'Déclinées', icon: XCircle },
    { key: 'cancelled', label: 'Annulées', icon: X },
  ]

  return (
    <div>
      <SectionHeader
        title="Invitations envoyées"
        subtitle="Suivi des invitations de ce projet, mis à jour en temps réel."
      />

      {/* Filtres */}
      <div className="flex gap-1 mb-4 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Filtrer par statut">
        {filterTabs.map(({ key, label, icon: Icon }) => {
          const on = filter === key
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setFilter(key)}
              className={[
                'inline-flex items-center gap-1.5 h-[30px] px-2.5 rounded-md text-[12px] whitespace-nowrap transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--t-accent)]',
                on
                  ? 'text-[var(--t-fg)] bg-[var(--t-surface-active)] border-[var(--t-border-strong)]'
                  : 'text-[var(--t-fg-3)] border-transparent hover:text-[var(--t-fg)] hover:bg-[var(--t-surface-hover)]',
              ].join(' ')}
              style={{ ...sans, fontWeight: 510 }}
            >
              <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
              {label}
              <span className="tabular-nums text-[11px]" style={{ ...mono, color: on ? 'var(--t-fg-2)' : 'var(--t-fg-4)' }}>
                {counts[key]}
              </span>
            </button>
          )
        })}
      </div>

      {error && !loading && (
        <p
          className="text-[13px] rounded-md px-3 py-2 mb-4 m-0"
          style={{ ...sans, color: 'var(--t-danger-text)', background: 'var(--t-danger-muted-bg)', border: '1px solid var(--t-danger-muted-border)' }}
          role="alert"
        >
          Impossible de charger la liste. Rechargez la page ; si le problème persiste, signalez-le avec le bouton d'avis.
        </p>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-5 h-5 animate-spin text-[var(--t-fg-3)]" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title={filter === 'all' ? 'Aucune invitation envoyée' : 'Aucune invitation dans ce statut'}
          hint={filter === 'all' ? 'Cliquez sur « Inviter des locuteurs » pour commencer.' : ''}
        />
      ) : (
        <div className="rounded-lg overflow-hidden" style={{ background: 'var(--t-surface)', border: '1px solid var(--t-border)' }}>
          {filtered.map((inv, idx) => (
            <InvitationRow
              key={inv.id}
              inv={inv}
              onCancel={() => cancel(inv.id)}
              onRemind={() => remind(inv.id)}
              busyAction={busyMap[inv.id] ?? null}
              last={idx === filtered.length - 1}
            />
          ))}
        </div>
      )}
    </div>
  )
}

interface SectionHeaderProps {
  title: string
  subtitle: string
}

function SectionHeader({ title, subtitle }: SectionHeaderProps) {
  return (
    <div className="mb-4">
      <h2 className="text-[16px] text-[var(--t-fg)] m-0" style={{ ...sans, fontWeight: 590, letterSpacing: '-0.2px' }}>
        {title}
      </h2>
      <p className="text-[13px] text-[var(--t-fg-3)] mt-1 m-0" style={sans}>{subtitle}</p>
    </div>
  )
}

interface EmptyStateProps {
  title: string
  hint: string
}

function EmptyState({ title, hint }: EmptyStateProps) {
  return (
    <div
      className="text-center py-12 px-4 rounded-lg"
      style={{ background: 'var(--t-surface)', border: '1px dashed var(--t-border-strong)' }}
    >
      <Mail className="w-8 h-8 text-[var(--t-fg-4)] mx-auto mb-3" strokeWidth={1.5} />
      <p className="text-[14px] text-[var(--t-fg)] m-0" style={{ ...sans, fontWeight: 510 }}>{title}</p>
      {hint && <p className="text-[13px] text-[var(--t-fg-3)] mt-1 m-0" style={sans}>{hint}</p>}
    </div>
  )
}
