import { useState } from 'react'
import {
  Download, Package, Loader2, CheckCircle2, XCircle, Clock, Info, Check,
} from 'lucide-react'
import { Button } from './ui/button'
import { useExports, useProjectExports } from '../hooks/use-exports'
import type {
  Export, ExportFormat, ExportPart, ExportStatus, ProjectUsageType,
} from '../types/database'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

interface ExportPanelProps {
  projectId: string
  exports: Export[]
  usageType: ProjectUsageType
  /** Rafraîchit le projet (compteur de l'onglet) après une demande d'export. */
  onExportRequested: () => void
  validRecordingsCount?: number
}

interface FormatInfo {
  value: ExportFormat
  label: string
  description: string
  audio: string
}

const FORMATS: FormatInfo[] = [
  {
    value: 'ljspeech',
    label: 'LJSpeech',
    description: 'Le standard de la synthèse vocale (Coqui, Piper, VITS).',
    audio: 'WAV 22 kHz',
  },
  {
    value: 'huggingface',
    label: 'Hugging Face',
    description: 'Se charge directement avec la bibliothèque datasets. Reconnaissance et synthèse.',
    audio: 'WAV à la fréquence du projet',
  },
  {
    value: 'csv_wav',
    label: 'CSV + WAV',
    description: 'Un tableur et les fichiers audio, pour tout autre outil.',
    audio: 'WAV à la fréquence du projet',
  },
]

/** Format conseillé : LJSpeech pour la synthèse, Hugging Face sinon. */
function recommendedFormat(usage: ProjectUsageType): ExportFormat {
  return usage === 'tts' ? 'ljspeech' : 'huggingface'
}

const STATUS: Record<ExportStatus, { label: string; color: string; Icon: typeof Clock }> = {
  pending: { label: 'En attente', color: 'var(--t-fg-3)', Icon: Clock },
  generating: { label: 'Génération…', color: 'var(--t-fg-2)', Icon: Loader2 },
  ready: { label: 'Prêt', color: 'var(--t-success)', Icon: CheckCircle2 },
  failed: { label: 'Échec', color: 'var(--t-danger-text)', Icon: XCircle },
}

/** Parties d'un export ; un export antérieur à 069 n'a qu'un ZIP (storage_path). */
function exportParts(exp: Export): ExportPart[] {
  if (exp.parts && exp.parts.length > 0) return exp.parts
  if (!exp.storage_path) return []
  return [{ index: 1, path: exp.storage_path, size_bytes: exp.file_size_bytes ?? 0 }]
}

function partFileName(exp: Export, part: ExportPart, total: number): string {
  const base = `daande-${exp.format}-${exp.id.slice(0, 8)}`
  if (total === 1) return `${base}.zip`
  return `${base}-partie-${String(part.index).padStart(2, '0')}-sur-${String(total).padStart(2, '0')}.zip`
}

function formatDuration(seconds: number): string {
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')}`
  if (m > 0) return `${m} min ${String(total % 60).padStart(2, '0')} s`
  return `${total} s`
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`
  if (bytes < 1024 ** 3) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`
  return `${(bytes / 1024 ** 3).toFixed(2)} Go`
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  })
}

const FORMAT_LABELS: Record<ExportFormat, string> = {
  ljspeech: 'LJSpeech', huggingface: 'Hugging Face', csv_wav: 'CSV + WAV',
}

export function ExportPanel({
  projectId, exports: initialExports, usageType, onExportRequested, validRecordingsCount,
}: ExportPanelProps) {
  const [format, setFormat] = useState<ExportFormat>(() => recommendedFormat(usageType))
  const [requesting, setRequesting] = useState(false)
  const { requestExport, downloadExport, downloadingPath, error } = useExports()
  const { exports, refresh } = useProjectExports(projectId, initialExports)
  const recommended = recommendedFormat(usageType)
  const nothingToExport = validRecordingsCount === 0

  const handleRequest = async () => {
    setRequesting(true)
    const ok = await requestExport(projectId, format)
    setRequesting(false)
    if (ok) {
      await refresh()
      onExportRequested()
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Nouvel export */}
      <section className="rounded-lg border border-[var(--t-border)] bg-[var(--t-surface)] p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-1">
          <Package className="w-4 h-4 text-[var(--t-fg-3)]" strokeWidth={1.75} />
          <h3 className="text-[14px] text-[var(--t-fg)] m-0" style={{ ...sans, fontWeight: 590 }}>
            Nouvel export
          </h3>
        </div>
        <p className="text-[12px] text-[var(--t-fg-3)] m-0 mb-4 leading-relaxed" style={sans}>
          Le dataset contient les prises validées
          {typeof validRecordingsCount === 'number' && (
            <> (<span className="tabular-nums text-[var(--t-fg-2)]" style={mono}>{validRecordingsCount}</span> aujourd'hui)</>
          )}
          , c'est-à-dire approuvées à l'écoute ou acceptées par le contrôle automatique.
          Les prises refusées n'y sont jamais. Chaque export inclut une fiche descriptive
          (README) et la liste des locuteurs.
        </p>

        <fieldset className="m-0 p-0 border-0">
          <legend className="text-[11px] text-[var(--t-fg-3)] uppercase tracking-wider mb-2" style={{ ...mono }}>
            Format
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {FORMATS.map((f) => {
              const selected = f.value === format
              return (
                <button
                  key={f.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setFormat(f.value)}
                  className="text-left rounded-md p-3 transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--t-accent-ring)]"
                  style={{
                    background: selected ? 'var(--t-accent-muted-bg)' : 'var(--t-surface)',
                    border: `1px solid ${selected ? 'var(--t-accent-muted-border)' : 'var(--t-border)'}`,
                  }}
                >
                  <span className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[13px] text-[var(--t-fg)]" style={{ ...sans, fontWeight: 590 }}>
                      {f.label}
                    </span>
                    {f.value === recommended && (
                      <span
                        className="text-[10px] px-1.5 h-[16px] inline-flex items-center rounded-full text-[var(--t-fg-2)] border border-[var(--t-border)]"
                        style={{ ...sans, fontWeight: 510 }}
                      >
                        Conseillé
                      </span>
                    )}
                    {selected && <Check className="w-3.5 h-3.5 ml-auto text-[var(--t-accent)]" strokeWidth={2} />}
                  </span>
                  <span className="block text-[12px] text-[var(--t-fg-3)] mt-1 leading-snug" style={sans}>
                    {f.description}
                  </span>
                  <span className="block text-[11px] text-[var(--t-fg-4)] mt-1.5" style={mono}>
                    {f.audio}
                  </span>
                </button>
              )
            })}
          </div>
        </fieldset>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 mt-4">
          <Button
            variant="primary"
            onClick={handleRequest}
            loading={requesting}
            disabled={requesting || nothingToExport}
            icon={<Download className="w-3.5 h-3.5" />}
            className="w-full sm:w-auto"
          >
            Générer l'export
          </Button>
          {nothingToExport && (
            <span className="text-[12px] text-[var(--t-fg-3)]" style={sans}>
              Aucune prise validée pour l'instant : écoutez les enregistrements pour en valider.
            </span>
          )}
        </div>

        {error && (
          <p className="text-[12px] text-[var(--t-danger-text)] m-0 mt-3" style={sans}>{error}</p>
        )}
      </section>

      {/* Exports générés */}
      <section>
        <h3 className="text-[11px] text-[var(--t-fg-3)] uppercase tracking-wider m-0 mb-2" style={mono}>
          Exports générés
        </h3>

        {exports.length === 0 ? (
          <p className="text-[13px] text-[var(--t-fg-3)] py-6 text-center m-0" style={sans}>
            Aucun export pour l'instant.
          </p>
        ) : (
          <ul className="flex flex-col gap-2 m-0 p-0 list-none">
            {exports.map((exp) => (
              <ExportRow
                key={exp.id}
                exp={exp}
                downloadingPath={downloadingPath}
                onDownload={(part, total) => { void downloadExport(part.path, partFileName(exp, part, total)) }}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

interface ExportRowProps {
  exp: Export
  downloadingPath: string | null
  onDownload: (part: ExportPart, total: number) => void
}

function ExportRow({ exp, downloadingPath, onDownload }: ExportRowProps) {
  const status = STATUS[exp.status]
  const parts = exp.status === 'ready' ? exportParts(exp) : []
  const single = parts.length === 1 ? parts[0] : undefined

  return (
    <li className="rounded-lg border border-[var(--t-border)] bg-[var(--t-surface)] px-4 py-3">
      <div className="flex items-center gap-3">
        <status.Icon
          className={`w-4 h-4 shrink-0 ${exp.status === 'generating' ? 'animate-spin' : ''}`}
          style={{ color: status.color }}
          strokeWidth={1.75}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[13px] text-[var(--t-fg)]" style={{ ...sans, fontWeight: 590 }}>
              {FORMAT_LABELS[exp.format]}
            </span>
            <span className="text-[11px]" style={{ ...sans, fontWeight: 510, color: status.color }}>
              {status.label}
            </span>
          </div>
          <div className="flex items-center gap-x-3 gap-y-0.5 flex-wrap mt-0.5 text-[11px] text-[var(--t-fg-3)]" style={mono}>
            {exp.total_segments != null && <span>{exp.total_segments} segments</span>}
            {exp.total_duration_seconds != null && <span>{formatDuration(exp.total_duration_seconds)}</span>}
            {exp.file_size_bytes != null && <span>{formatSize(exp.file_size_bytes)}</span>}
            <span>{formatDate(exp.created_at)}</span>
          </div>
        </div>

        {single && (
          <Button
            size="sm"
            onClick={() => onDownload(single, 1)}
            loading={downloadingPath === single.path}
            icon={<Download className="w-3.5 h-3.5" />}
          >
            Télécharger
          </Button>
        )}
      </div>

      {exp.status === 'failed' && (
        <p className="text-[12px] text-[var(--t-danger-text)] m-0 mt-2 pl-7" style={sans}>
          {exp.error_message || 'La génération a échoué. Relancez un export ; si le problème persiste, contactez-nous.'}
        </p>
      )}

      {(exp.status === 'pending' || exp.status === 'generating') && (
        <p className="text-[12px] text-[var(--t-fg-3)] m-0 mt-2 pl-7" style={sans}>
          Un gros projet peut prendre plusieurs minutes. Vous pouvez quitter la page : l'export continue.
        </p>
      )}

      {parts.length > 1 && (
        <div className="mt-3 pl-7">
          <p className="flex items-start gap-1.5 text-[12px] text-[var(--t-fg-3)] m-0 mb-2 leading-relaxed" style={sans}>
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.75} />
            <span>
              Livré en {parts.length} parties pour rester téléchargeable. Téléchargez-les toutes puis
              décompressez-les dans un même dossier : la fiche et les métadonnées sont dans la dernière.
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            {parts.map((part) => (
              <Button
                key={part.path}
                size="sm"
                onClick={() => onDownload(part, parts.length)}
                loading={downloadingPath === part.path}
                icon={<Download className="w-3.5 h-3.5" />}
              >
                Partie {part.index} · {formatSize(part.size_bytes)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </li>
  )
}
