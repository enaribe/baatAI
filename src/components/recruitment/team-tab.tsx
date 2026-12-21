import { Loader2, Users, MapPin, ShieldCheck, Mic, CheckCircle2 } from 'lucide-react'
import { formatReliability } from '../../lib/speaker-stats'
import { useProjectTeam, type TeamMember } from '../../hooks/use-project-team'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

interface TeamTabProps {
  projectId: string
}

interface RosterCardProps {
  member: TeamMember
  totalPhrases: number
  rank: number
}

/* Couleurs en jetons de thème (--t-*) : lisibles en clair comme en sombre. */
function RosterCard({ member, totalPhrases, rank }: RosterCardProps) {
  const progress = totalPhrases > 0
    ? Math.min(100, Math.round((member.total_recorded / totalPhrases) * 100))
    : 0
  const validatedPct = member.total_recorded > 0
    ? Math.round((member.total_validated / member.total_recorded) * 100)
    : 0
  const initial = (member.full_name?.trim()[0] ?? '?').toUpperCase()
  const isTopThree = rank <= 3 && member.total_recorded > 0
  const done = member.session_status === 'completed'

  return (
    <div className="rounded-lg p-4" style={{ background: 'var(--t-surface)', border: '1px solid var(--t-border)' }}>
      <div className="flex items-start gap-3 mb-4">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-[14px] shrink-0 overflow-hidden"
          style={{ ...sans, fontWeight: 590, background: 'var(--t-surface-2)', color: 'var(--t-fg)', border: '1px solid var(--t-border)' }}
        >
          {member.avatar_url
            ? <img src={member.avatar_url} alt="" className="w-full h-full object-cover" />
            : initial}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className="text-[14px] text-[var(--t-fg)] truncate m-0" style={{ ...sans, fontWeight: 590 }}>
              {member.full_name ?? 'Locuteur'}
            </h3>
            {member.is_certified && (
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--t-success)] shrink-0" strokeWidth={2} aria-label="Certifié" />
            )}
          </div>
          <div className="flex items-center gap-2 text-[12px] text-[var(--t-fg-3)] mt-0.5 flex-wrap" style={sans}>
            {member.city && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3 h-3" strokeWidth={1.75} />
                {member.city}
              </span>
            )}
            <span>Fiabilité {formatReliability(member.reliability_score)}</span>
          </div>
        </div>

        {isTopThree && (
          <span
            className="h-[22px] px-2 inline-flex items-center rounded-full text-[11px] shrink-0"
            style={{ ...mono, color: 'var(--t-accent-text)', background: 'var(--t-accent-muted-bg)', border: '1px solid var(--t-accent-muted-border)' }}
          >
            #{rank}
          </span>
        )}
      </div>

      <div className="flex items-center justify-between text-[12px] mb-1.5" style={sans}>
        <span className="text-[var(--t-fg-3)]">Phrases enregistrées</span>
        <span className="tabular-nums text-[var(--t-fg)]" style={{ fontWeight: 590 }}>
          {member.total_recorded}
          <span className="text-[var(--t-fg-4)]" style={{ fontWeight: 400 }}> / {totalPhrases}</span>
        </span>
      </div>
      <div
        className="h-1.5 rounded-full overflow-hidden"
        style={{ background: 'var(--t-surface-active)' }}
        role="progressbar"
        aria-valuenow={progress}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Progression de ${member.full_name ?? 'ce locuteur'}`}
      >
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${progress}%`, background: 'var(--t-accent)' }} />
      </div>

      <div className="flex items-center justify-between gap-2 text-[12px] mt-3 pt-3" style={{ ...sans, borderTop: '1px solid var(--t-border-subtle)' }}>
        <span className="inline-flex items-center gap-1 text-[var(--t-fg-3)]">
          <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span className="tabular-nums text-[var(--t-fg)]" style={{ fontWeight: 590 }}>{member.total_validated}</span>
          validées
          {member.total_recorded > 0 && <span className="tabular-nums">({validatedPct} %)</span>}
        </span>
        <span
          className="inline-flex items-center gap-1.5 h-[22px] px-2 rounded-full text-[11px]"
          style={{
            fontWeight: 510,
            color: done ? 'var(--t-success)' : 'var(--t-fg-2)',
            background: done ? 'var(--t-success-muted-bg)' : 'var(--t-surface-2)',
            border: `1px solid ${done ? 'var(--t-success-muted-border)' : 'var(--t-border)'}`,
          }}
        >
          <Mic className="w-3 h-3" strokeWidth={1.75} />
          {done ? 'Terminé' : 'En cours'}
        </span>
      </div>
    </div>
  )
}

interface StatTileProps {
  label: string
  value: string
  accent?: boolean
}

function StatTile({ label, value, accent }: StatTileProps) {
  return (
    <div className="rounded-lg p-3.5" style={{ background: 'var(--t-surface)', border: '1px solid var(--t-border)' }}>
      <p className="text-[11px] uppercase text-[var(--t-fg-3)] m-0" style={{ ...sans, fontWeight: 590, letterSpacing: '0.05em' }}>
        {label}
      </p>
      <p
        className="text-[22px] tabular-nums mt-1 m-0"
        style={{ ...sans, fontWeight: 590, letterSpacing: '-0.4px', color: accent ? 'var(--t-accent-text)' : 'var(--t-fg)' }}
      >
        {value}
      </p>
    </div>
  )
}

export function TeamTab({ projectId }: TeamTabProps) {
  const { members, totalPhrases, loading, error } = useProjectTeam(projectId)

  const sorted = [...members].sort((a, b) => b.total_recorded - a.total_recorded)

  const totalRecorded = members.reduce((s, m) => s + m.total_recorded, 0)
  const totalValidated = members.reduce((s, m) => s + m.total_validated, 0)
  // Une phrase n'est enregistrée qu'une fois par projet (file partagée, 057) :
  // l'avancement se rapporte au corpus, pas au corpus × nombre de locuteurs.
  const globalProgress = totalPhrases > 0
    ? Math.min(100, Math.round((totalRecorded / totalPhrases) * 100))
    : 0

  return (
    <div>
      <div className="flex items-end justify-between gap-4 mb-4">
        <div>
          <h2 className="text-[16px] text-[var(--t-fg)] m-0" style={{ ...sans, fontWeight: 590, letterSpacing: '-0.2px' }}>
            Équipe
          </h2>
          <p className="text-[13px] text-[var(--t-fg-3)] mt-1 m-0" style={sans}>
            Locuteurs actifs sur ce projet et leur avancement.
          </p>
        </div>
        {members.length > 0 && (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--t-fg-3)] shrink-0" style={sans}>
            <Users className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span className="tabular-nums text-[var(--t-fg)]" style={{ fontWeight: 590 }}>{members.length}</span>
            {members.length > 1 ? 'actifs' : 'actif'}
          </span>
        )}
      </div>

      {members.length > 0 && (
        <div className="grid grid-cols-3 gap-2.5 mb-5">
          <StatTile label="Enregistrées" value={String(totalRecorded)} />
          <StatTile label="Validées" value={String(totalValidated)} />
          <StatTile label="Avancement" value={`${globalProgress} %`} accent />
        </div>
      )}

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
      ) : members.length === 0 ? (
        <div
          className="text-center py-12 px-4 rounded-lg"
          style={{ background: 'var(--t-surface)', border: '1px dashed var(--t-border-strong)' }}
        >
          <Users className="w-8 h-8 text-[var(--t-fg-4)] mx-auto mb-3" strokeWidth={1.5} />
          <p className="text-[14px] text-[var(--t-fg)] m-0" style={{ ...sans, fontWeight: 510 }}>Personne n'a encore rejoint</p>
          <p className="text-[13px] text-[var(--t-fg-3)] mt-1 m-0" style={sans}>
            Les locuteurs qui acceptent une invitation apparaîtront ici.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {sorted.map((m, i) => (
            <RosterCard key={m.session_id} member={m} totalPhrases={totalPhrases} rank={i + 1} />
          ))}
        </div>
      )}
    </div>
  )
}
