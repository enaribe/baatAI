import { useState, useRef, useCallback } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import {
  FileText, ChevronDown, ChevronUp, Plus, Upload, File, X, Loader2,
  CheckCircle2,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { parseTextToPhrases } from '../lib/text-parser'
import {
  MAX_PHRASE_DOCUMENTS, describeDocumentResult, mergeDocumentSelection, uploadPhraseDocument,
} from '../lib/upload-phrase-documents'
import type { Phrase, Recording } from '../types/database'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

interface PhraseListProps {
  phrases: Phrase[]
  recordings: Recording[]
  projectId: string
  onPhrasesAdded: () => void
  /** Total réel (project_coverage) : `phrases` est plafonné à 1 000 lignes. */
  totalCount?: number
}

export function PhraseList({ phrases, recordings, projectId, onPhrasesAdded, totalCount }: PhraseListProps) {
  const total = Math.max(totalCount ?? 0, phrases.length)
  const truncated = total > phrases.length
  const [expanded, setExpanded] = useState(false)
  const [showAddPanel, setShowAddPanel] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [manualText, setManualText] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
  const [addSuccess, setAddSuccess] = useState('')

  const recordedPhraseIds = new Set(recordings.map((r) => r.phrase_id))
  const visiblePhrases = expanded ? phrases : phrases.slice(0, 15)

  const handleFilesSelect = useCallback((incoming: File[]) => {
    if (incoming.length === 0) return
    setAddSuccess('')
    setSelectedFiles((current) => {
      const { files, warning } = mergeDocumentSelection(current, incoming)
      setAddError(warning)
      return files
    })
    setManualText('')
    // Permet de re-choisir le même fichier après l'avoir retiré.
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [])

  const handleFileInputChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => handleFilesSelect(Array.from(e.target.files ?? [])),
    [handleFilesSelect],
  )

  const handleDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault(); setDragOver(false)
      handleFilesSelect(Array.from(e.dataTransfer.files ?? []))
    },
    [handleFilesSelect],
  )

  const removeFile = useCallback((index: number) => {
    setSelectedFiles((files) => files.filter((_, i) => i !== index))
  }, [])

  const resetPanel = useCallback(() => {
    setSelectedFiles([]); setManualText(''); setAddError(''); setAddSuccess('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [])

  const handleClosePanel = useCallback(() => {
    setShowAddPanel(false); resetPanel()
  }, [resetPanel])

  const handleAddPhrases = useCallback(async () => {
    setAdding(true); setAddError(''); setAddSuccess('')
    try {
      if (selectedFiles.length > 0) {
        // Un document après l'autre : le serveur calcule les positions à la
        // suite des phrases existantes, deux envois parallèles se marcheraient dessus.
        const done: string[] = []
        for (let i = 0; i < selectedFiles.length; i++) {
          const file = selectedFiles[i]!
          try {
            const result = await uploadPhraseDocument(file, projectId)
            done.push(`${file.name} : ${describeDocumentResult(result)}`)
          } catch (err) {
            // Les documents déjà envoyés sont bien ajoutés : on les signale,
            // et on garde dans la sélection ceux qui restent à envoyer.
            setSelectedFiles(selectedFiles.slice(i))
            if (done.length > 0) { setAddSuccess(done.join('\n')); onPhrasesAdded() }
            throw new Error(`${file.name} : ${err instanceof Error ? err.message : "échec de l'envoi"}`)
          }
        }
        setAddSuccess(done.join('\n'))
      } else if (manualText.trim()) {
        const parsed = parseTextToPhrases(manualText)
        if (parsed.length === 0) throw new Error('Aucune phrase détectée.')

        const existingNormalized = new Set(
          phrases.map((p) => p.normalized_content?.toLowerCase().trim() ?? p.content.toLowerCase().trim()),
        )
        const newPhrases = parsed.filter((p) => !existingNormalized.has(p.toLowerCase().trim()))

        if (newPhrases.length === 0) {
          throw new Error('Toutes les phrases saisies existent déjà.')
        }

        // Position max lue en base : la liste chargée côté client est plafonnée
        // à 1 000 lignes par Supabase, au-delà le max local collisionnait avec
        // UNIQUE(project_id, position).
        const { data: lastRow, error: lastErr } = await (supabase
          .from('phrases')
          .select('position')
          .eq('project_id', projectId)
          .order('position', { ascending: false })
          .limit(1)
          .maybeSingle() as unknown as Promise<{ data: { position: number } | null; error: { message: string } | null }>)
        if (lastErr) throw new Error(lastErr.message)
        const nextPosition = (lastRow?.position ?? 0) + 1

        const batchSize = 500
        for (let i = 0; i < newPhrases.length; i += batchSize) {
          const batch = newPhrases.slice(i, i + batchSize).map((content, idx) => ({
            project_id: projectId,
            position: nextPosition + i + idx,
            content,
            normalized_content: content.toLowerCase().trim(),
          }))
          const { error: insertError } = await supabase.from('phrases').insert(batch as never)
          if (insertError) throw insertError
        }

        const skipped = parsed.length - newPhrases.length
        setAddSuccess(
          `${newPhrases.length} phrase${newPhrases.length > 1 ? 's' : ''} ajoutée${newPhrases.length > 1 ? 's' : ''}.` +
          (skipped > 0 ? ` (${skipped} doublon${skipped > 1 ? 's' : ''} ignoré${skipped > 1 ? 's' : ''})` : ''),
        )
      } else {
        throw new Error('Choisissez un fichier ou saisissez des phrases.')
      }

      setSelectedFiles([]); setManualText('')
      if (fileInputRef.current) fileInputRef.current.value = ''
      onPhrasesAdded()
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Erreur lors de l\'ajout')
    } finally {
      setAdding(false)
    }
  }, [selectedFiles, manualText, phrases, projectId, onPhrasesAdded])

  return (
    <div>
      {/* Section header */}
      <div className="flex items-center gap-2 h-[36px] mb-2 -mx-5 lg:-mx-8 px-5 lg:px-8 border-b border-[rgba(255,255,255,0.05)]">
        <ChevronDown className="w-3 h-3 text-[#8a8f98]" strokeWidth={2} />
        <span className="text-[12px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 510 }}>
          Phrases
        </span>
        <span className="text-[11px] text-[#62666d]" style={mono}>
          {total}
        </span>
        {phrases.length > 0 && (
          <>
            <span className="text-[#3e3e44]">·</span>
            <span className="text-[11px] text-[#10b981] tabular-nums" style={mono}>
              {recordedPhraseIds.size} enregistrées
            </span>
          </>
        )}
        <button
          onClick={() => { setShowAddPanel(!showAddPanel); setAddError(''); setAddSuccess('') }}
          className="ml-auto inline-flex items-center gap-1 h-[26px] px-2.5 text-[12px] rounded-md transition-colors"
          style={{
            ...sans,
            fontWeight: 510,
            color: 'var(--t-fg)',
            background: showAddPanel ? 'rgba(255,255,255,0.08)' : 'var(--t-surface-active)',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <Plus className="w-3 h-3" strokeWidth={2} />
          Ajouter
        </button>
      </div>

      {/* Panel ajout */}
      {showAddPanel && (
        <div
          className="rounded-[8px] p-4 mb-3 animate-scale-in"
          style={{
            background: 'var(--t-surface)',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <div className="flex items-center justify-between mb-3">
            <p className="text-[13px] text-[#f7f8f8]" style={{ ...sans, fontWeight: 510 }}>
              Ajouter des phrases
            </p>
            <button
              onClick={handleClosePanel}
              className="w-[22px] h-[22px] flex items-center justify-center rounded-sm text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[rgba(255,255,255,0.04)] transition-colors"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>

          {/* Zone fichiers : plusieurs documents possibles, envoyés l'un après l'autre */}
          {selectedFiles.length > 0 && (
            <ul className="flex flex-col gap-1.5 mb-2 list-none p-0 m-0">
              {selectedFiles.map((file, i) => (
                <li
                  key={`${file.name}:${file.size}`}
                  className="flex items-center gap-2 rounded-md px-3 py-2"
                  style={{
                    background: 'var(--t-accent-muted-bg)',
                    border: '1px solid var(--t-accent-muted-border)',
                  }}
                >
                  <File className="w-4 h-4 text-[var(--t-accent-text)] shrink-0" strokeWidth={1.75} />
                  <span className="text-[12px] text-[var(--t-fg)] flex-1 truncate" style={sans}>
                    {file.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeFile(i)}
                    disabled={adding}
                    aria-label={`Retirer ${file.name}`}
                    className="text-[var(--t-fg-3)] hover:text-[#fca5a5] transition-colors disabled:opacity-40"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {selectedFiles.length < MAX_PHRASE_DOCUMENTS && (
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click() } }}
              onDrop={handleDrop}
              onDragOver={(e: DragEvent<HTMLDivElement>) => { e.preventDefault(); setDragOver(true) }}
              onDragLeave={() => setDragOver(false)}
              className={`rounded-md text-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--t-accent)] ${selectedFiles.length > 0 ? 'p-2.5' : 'p-5'}`}
              style={{
                background: dragOver ? 'var(--t-accent-muted-bg)' : 'var(--t-surface)',
                border: `1px dashed ${dragOver ? 'var(--t-accent-muted-border)' : 'rgba(255,255,255,0.15)'}`,
              }}
            >
              {selectedFiles.length === 0 ? (
                <>
                  <Upload className="w-5 h-5 mx-auto mb-2 text-[#8a8f98]" strokeWidth={1.75} />
                  <p className="text-[12px] text-[#d0d6e0]" style={sans}>
                    Déposer un ou plusieurs documents, ou cliquer
                  </p>
                  <p className="text-[11px] text-[#62666d] mt-0.5" style={mono}>
                    .txt · .md · .pdf · .docx · {MAX_PHRASE_DOCUMENTS} max
                  </p>
                </>
              ) : (
                <p className="flex items-center justify-center gap-1.5 text-[12px] text-[#d0d6e0] m-0" style={sans}>
                  <Plus className="w-3 h-3" strokeWidth={2} />
                  Ajouter un autre document
                </p>
              )}
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".txt,.md,.pdf,.docx"
                onChange={handleFileInputChange}
                className="hidden"
              />
            </div>
          )}

          {/* Séparateur */}
          <div className="flex items-center gap-2 my-4">
            <div className="flex-1 h-px" style={{ background: 'rgba(255,255,255,0.08)' }} />
            <span className="text-[10px] text-[#62666d] uppercase" style={{ ...sans, fontWeight: 510, letterSpacing: '0.08em' }}>
              ou
            </span>
            <div className="flex-1 h-px" style={{ background: 'rgba(255,255,255,0.08)' }} />
          </div>

          {/* Saisie manuelle */}
          <div>
            <label className="block text-[12px] text-[#d0d6e0] mb-1.5" style={{ ...sans, fontWeight: 510 }}>
              Saisie manuelle (une phrase par ligne)
            </label>
            <div
              className="rounded-md px-3 py-2.5"
              style={{
                background: 'var(--t-surface)',
                border: '1px solid rgba(255,255,255,0.08)',
              }}
            >
              <textarea
                value={manualText}
                onChange={(e) => { setManualText(e.target.value); setSelectedFiles([]) }}
                placeholder={'Nanga def ?\nMaa ngi fi rekk.'}
                rows={4}
                className="w-full bg-transparent border-0 outline-none text-[#f7f8f8] text-[13px] resize-y"
                style={{ ...sans, lineHeight: 1.5, minHeight: 80 }}
              />
            </div>
          </div>

          {addError && (
            <div
              className="mt-3 flex items-start gap-2 px-3 py-2 rounded-md text-[12px] text-[#fca5a5]"
              style={{
                ...sans,
                background: 'var(--t-danger-muted-bg)',
                border: '1px solid var(--t-danger-muted-border)',
              }}
            >
              {addError}
            </div>
          )}
          {addSuccess && (
            <div
              className="mt-3 flex items-start gap-2 px-3 py-2 rounded-md text-[12px] text-[#10b981]"
              style={{
                ...sans,
                background: 'var(--t-success-muted-bg)',
                border: '1px solid var(--t-success-muted-border)',
              }}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.75} />
              <span className="whitespace-pre-line">{addSuccess}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 mt-4">
            <button
              onClick={handleClosePanel}
              disabled={adding}
              className="h-[30px] px-3 text-[12px] rounded-md text-[#d0d6e0] hover:bg-[rgba(255,255,255,0.04)] transition-colors"
              style={{ ...sans, fontWeight: 510 }}
            >
              Annuler
            </button>
            <button
              onClick={handleAddPhrases}
              disabled={adding || (selectedFiles.length === 0 && !manualText.trim())}
              className="inline-flex items-center gap-1.5 h-[30px] px-3 text-[12px] rounded-md transition-colors disabled:opacity-40"
              style={{
                ...sans,
                fontWeight: 510,
                color: '#ffffff',
                background: '#5e6ad2',
              }}
            >
              {adding ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" strokeWidth={2} />}
              {adding ? 'Ajout…' : 'Ajouter les phrases'}
            </button>
          </div>
        </div>
      )}

      {/* Liste */}
      {truncated && (
        <p className="mb-3 px-3 py-2 rounded-md text-[12px] text-[#8a8f98]" style={{ ...sans, background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)' }}>
          {phrases.length.toLocaleString('fr-FR')} premières phrases affichées sur {total.toLocaleString('fr-FR')}. Les autres sont bien dans le projet et dans les exports.
        </p>
      )}

      {phrases.length === 0 ? (
        <EmptyState />
      ) : (
        <div
          className="rounded-[8px] overflow-hidden"
          style={{
            background: 'var(--t-surface)',
            border: '1px solid rgba(255,255,255,0.05)',
          }}
        >
          {visiblePhrases.map((phrase, idx) => {
            const isRecorded = recordedPhraseIds.has(phrase.id)
            const last = idx === visiblePhrases.length - 1
            return (
              <div
                key={phrase.id}
                className="flex items-start gap-3 px-4 py-2.5 hover:bg-[rgba(255,255,255,0.025)] transition-colors"
                style={{
                  borderBottom: last ? 'none' : '1px solid rgba(255,255,255,0.04)',
                }}
              >
                <span
                  className="text-[11px] text-[#62666d] tabular-nums shrink-0 w-8 text-right"
                  style={mono}
                >
                  #{phrase.position}
                </span>
                {isRecorded ? (
                  <CheckCircle2 className="w-3 h-3 text-[#10b981] shrink-0 mt-0.5" strokeWidth={2} />
                ) : (
                  <span className="w-3 h-3 rounded-full border border-[#3e3e44] shrink-0 mt-0.5" />
                )}
                <span className="text-[13px] text-[#f7f8f8] flex-1" style={sans}>
                  {phrase.content}
                </span>
              </div>
            )
          })}
        </div>
      )}

      {phrases.length > 15 && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="inline-flex items-center gap-1 mt-3 text-[12px] text-[#8a8f98] hover:text-[#f7f8f8] transition-colors"
          style={{ ...sans, fontWeight: 510 }}
        >
          {expanded ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.75} />
              Réduire
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
              Voir les {phrases.length - 15} autres
            </>
          )}
        </button>
      )}
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div
        className="w-10 h-10 rounded-md flex items-center justify-center mb-3"
        style={{
          background: 'linear-gradient(135deg, rgba(255,255,255,0.08), rgba(255,255,255,0.02))',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <FileText className="w-4 h-4 text-[#8a8f98]" strokeWidth={1.5} />
      </div>
      <p className="text-[13px] text-[#8a8f98]" style={sans}>
        Aucune phrase dans ce projet.
      </p>
    </div>
  )
}
