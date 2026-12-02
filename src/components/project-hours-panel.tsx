import type { ReactNode } from 'react'
import { Clock, CheckCircle2, Users, Loader2, RefreshCw } from 'lucide-react'
import { useProjectHours } from '../hooks/use-project-hours'
import { formatHours, percentOf } from '../lib/format-hours'
import type { HoursBucket } from '../types/database'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

const GENDER_LABELS: Record<string, string> = {
  male: 'Hommes',
  female: 'Femmes',
  other: 'Autre',
  unknown: 'Non renseigné',
}

interface ProjectHoursPanelProps {
  projectId: string
}

export function ProjectHoursPanel({ projectId }: ProjectHoursPanelProps) {
  const { stats, loading, error, refetch } = useProjectHours(projectId)

  if (loading && !stats) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="w-5 h-5 animate-spin text-[#8a8f98]" />
      </div>
    )
  }

  if (error || !stats) {
    return (
      <p className="text-[13px] text-[#f87171] py-8" style={sans}>
        {error ?? 'Statistiques indisponibles'}
      </p>
    )
  }

  const { totals } = stats

  return (
    <div className="space-y-6 pb-16">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[15px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 590 }}>Heures enregistrées</h2>
          <p className="text-[12px] text-[#8a8f98] mt-0.5" style={sans}>
            Validé = accepté par le contrôle qualité ou les pairs, et non refusé par le client.
          </p>
        </div>
        <button
          type="button"
          onClick={() => refetch()}
          aria-label="Actualiser"
          className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[rgba(255,255,255,0.08)] text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[rgba(255,255,255,0.04)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7170ff]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
        </button>
      </div>

      {/* Totaux */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Metric icon={<Clock className="w-4 h-4" strokeWidth={1.75} />} label="Enregistré" value={formatHours(totals.recorded_seconds)}
          hint={`${totals.recordings} enregistrements`} />
        <Metric icon={<CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />} label="Validé" value={formatHours(totals.validated_seconds)}
          hint={`${percentOf(totals.validated_seconds, totals.recorded_seconds)} % de l'enregistré`} />
        <Metric icon={<Users className="w-4 h-4" strokeWidth={1.75} />} label="Locuteurs actifs" value={String(totals.speakers)}
          hint="ayant au moins un enregistrement traité" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <Breakdown title="Par région" rows={stats.by_region.map((r) => ({ key: r.region, label: r.region, ...r }))} />
        <Breakdown title="Par genre" rows={stats.by_gender.map((g) => ({ key: g.gender, label: GENDER_LABELS[g.gender] ?? g.gender, ...g }))} />
      </div>

      {/* Par locuteur */}
      <div className="rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[rgba(255,255,255,0.05)]">
          <h3 className="text-[13px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 590 }}>Par locuteur</h3>
        </div>
        {stats.by_speaker.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-[#8a8f98]" style={sans}>Aucun enregistrement traité pour l'instant.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]" style={sans}>
              <thead>
                <tr className="text-[11px] text-[#62666d] uppercase tracking-wider" style={mono}>
                  <th className="text-left font-normal px-4 py-2">Locuteur</th>
                  <th className="text-left font-normal px-4 py-2 hidden sm:table-cell">Région</th>
                  <th className="text-right font-normal px-4 py-2">Enregistré</th>
                  <th className="text-right font-normal px-4 py-2">Validé</th>
                </tr>
              </thead>
              <tbody>
                {stats.by_speaker.map((sp) => (
                  <tr key={sp.speaker_id ?? sp.full_name} className="border-t border-[rgba(255,255,255,0.05)]">
                    <td className="px-4 py-2.5 text-[#d0d6e0]">
                      {sp.full_name}
                      <span className="block sm:hidden text-[11px] text-[#62666d]">{sp.region}</span>
                    </td>
                    <td className="px-4 py-2.5 text-[#8a8f98] hidden sm:table-cell">{sp.region}</td>
                    <td className="px-4 py-2.5 text-right text-[#d0d6e0] tabular-nums" style={mono}>{formatHours(sp.recorded_seconds)}</td>
                    <td className="px-4 py-2.5 text-right text-[#f7f8f8] tabular-nums" style={mono}>{formatHours(sp.validated_seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

interface MetricProps {
  icon: ReactNode
  label: string
  value: string
  hint: string
}

function Metric({ icon, label, value, hint }: MetricProps) {
  return (
    <div className="rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
      <div className="flex items-center gap-2 text-[#8a8f98]">
        {icon}
        <span className="text-[12px]" style={sans}>{label}</span>
      </div>
      <p className="mt-2 text-[24px] text-[#f7f8f8] tabular-nums" style={{ ...sans, fontWeight: 590, letterSpacing: '-0.02em' }}>
        {value}
      </p>
      <p className="mt-0.5 text-[11px] text-[#62666d]" style={sans}>{hint}</p>
    </div>
  )
}

interface BreakdownProps {
  title: string
  rows: (HoursBucket & { key: string; label: string })[]
}

function Breakdown({ title, rows }: BreakdownProps) {
  const max = Math.max(1, ...rows.map((r) => r.recorded_seconds))
  return (
    <div className="rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-4">
      <h3 className="text-[13px] text-[#f7f8f8] mb-3" style={{ ...sans, fontWeight: 590 }}>{title}</h3>
      {rows.length === 0 ? (
        <p className="text-[12px] text-[#8a8f98]" style={sans}>Pas encore de données.</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => (
            <li key={r.key}>
              <div className="flex items-baseline justify-between gap-3 text-[12px]" style={sans}>
                <span className="text-[#d0d6e0] truncate">{r.label}
                  <span className="text-[#62666d]"> · {r.speakers} loc.</span>
                </span>
                <span className="text-[#8a8f98] tabular-nums shrink-0" style={mono}>
                  {formatHours(r.validated_seconds)} / {formatHours(r.recorded_seconds)}
                </span>
              </div>
              {/* Barre : enregistré en fond, validé par-dessus */}
              <div className="mt-1.5 h-1.5 rounded-full bg-[rgba(255,255,255,0.04)] overflow-hidden">
                <div className="h-full rounded-full bg-[rgba(255,255,255,0.12)] origin-left"
                  style={{ width: `${percentOf(r.recorded_seconds, max)}%` }}>
                  <div className="h-full rounded-full bg-[#7170ff]"
                    style={{ width: `${percentOf(r.validated_seconds, r.recorded_seconds)}%` }} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
