import { useState, useRef, useCallback } from 'react'
import type { ChangeEvent } from 'react'
import { FileUp, File, X, Loader2, Languages } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { runAsActivity } from '../lib/session-activity'
import {
  IMPORT_DOC_MAX_BYTES, SUBTOPIC_TITLE_MIN, SUBTOPIC_TITLE_MAX,
} from '../lib/quotas'

const sans = { fontFamily: 'var(--font-body)', fontFeatureSettings: "'cv01','ss03'" }
const mono = { fontFamily: 'var(--font-mono)' }

interface ImportDocumentPanelProps {
  projectId: string
  /** Rechargement des sous-thèmes une fois l'import terminé. */
  onImported: () => void
}

/**
 * Import d'un document (txt/pdf/docx) traduit vers la langue du projet par l'IA.
 *
 * Ce flux n'existait qu'à la création de projet (new-project-page). Il est ici
 * rendu disponible sur un projet déjà actif, pour enrichir un corpus existant.
 * Le document devient un nouveau sous-thème, éditable avant validation.
 */
export function ImportDocumentPanel({ projectId, onImported }: ImportDocumentPanelProps) {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const reset = useCallback(() => {
    setFile(null); setTitle(''); setError(''); setOpen(false)
    if (inputRef.current) inputRef.current.value = ''
  }, [])

  const onPick = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0]
    if (!picked) return
    if (picked.size > IMPORT_DOC_MAX_BYTES) {
      setError(`Fichier trop volumineux (max ${IMPORT_DOC_MAX_BYTES / (1024 * 1024)} Mo)`)
      return
    }
    setError('')
    setFile(picked)
    // Titre par défaut : le nom du fichier sans extension.
    if (!title.trim()) setTitle(picked.name.replace(/\.[^.]+$/, '').slice(0, SUBTOPIC_TITLE_MAX))
  }, [title])

  const submit = useCallback(async () => {
    const trimmed = title.trim()
    if (!file || trimmed.length < SUBTOPIC_TITLE_MIN) return
    setImporting(true); setError('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('Session expirée, reconnectez-vous.')

      const formData = new FormData()
      formData.append('file', file)
      formData.append('project_id', projectId)
      formData.append('subtopic_title', trimmed)

      const fnUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/import-document-translate`
      const res = await runAsActivity(() => fetch(fnUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: formData,
      }))
      const json = await res.json() as { error?: string }
      if (!res.ok) throw new Error(json.error ?? "Erreur lors de l'import")

      reset()
      onImported()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'import")
    } finally {
      setImporting(false)
    }
  }, [file, title, projectId, reset, onImported])

  const titleOk = title.trim().length >= SUBTOPIC_TITLE_MIN

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 h-[30px] px-3 text-[12px] rounded-md text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors"
        style={{
          ...sans, fontWeight: 510,
          background: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <Languages className="w-3.5 h-3.5" strokeWidth={1.75} />
        Importer un document
      </button>
    )
  }

  return (
    <div
      className="rounded-lg p-4"
      style={{
        background: 'rgba(255,255,255,0.02)',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <div className="flex items-center gap-2 mb-1">
        <Languages className="w-4 h-4 text-[#7170ff]" strokeWidth={1.75} />
        <h3 className="text-[14px] text-[#f7f8f8] m-0" style={{ ...sans, fontWeight: 590 }}>
          Importer un document à traduire
        </h3>
        <button
          onClick={reset}
          className="ml-auto w-7 h-7 flex items-center justify-center rounded-md text-[#8a8f98] hover:text-[#f7f8f8] transition-colors"
          aria-label="Fermer"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>
      <p className="text-[12px] text-[#8a8f98] m-0 mb-4" style={sans}>
        Le texte est découpé en phrases puis traduit dans la langue du projet.
        Un sous-thème est créé : vous pourrez relire et corriger avant validation.
      </p>

      <input
        ref={inputRef}
        type="file"
        accept=".txt,.md"
        onChange={onPick}
        className="hidden"
        id="import-doc-input"
      />

      {file ? (
        <div
          className="flex items-center gap-2 px-3 py-2.5 rounded-md mb-3"
          style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)' }}
        >
          <File className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" strokeWidth={1.75} />
          <span className="text-[12px] text-[#d0d6e0] truncate" style={sans}>{file.name}</span>
          <span className="text-[11px] text-[#62666d] shrink-0 ml-auto tabular-nums" style={mono}>
            {(file.size / 1024).toFixed(0)} Ko
          </span>
          <button
            onClick={() => { setFile(null); if (inputRef.current) inputRef.current.value = '' }}
            className="w-6 h-6 flex items-center justify-center rounded text-[#8a8f98] hover:text-[#f7f8f8] transition-colors shrink-0"
            aria-label="Retirer le fichier"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      ) : (
        <label
          htmlFor="import-doc-input"
          className="flex flex-col items-center justify-center gap-2 py-6 rounded-md cursor-pointer mb-3 transition-colors hover:bg-[rgba(255,255,255,0.02)]"
          style={{ border: '1px dashed rgba(255,255,255,0.12)' }}
        >
          <FileUp className="w-5 h-5 text-[#8a8f98]" strokeWidth={1.5} />
          <span className="text-[12px] text-[#d0d6e0]" style={sans}>
            Choisir un fichier .txt ou .md
          </span>
          <span className="text-[11px] text-[#62666d]" style={mono}>
            max {IMPORT_DOC_MAX_BYTES / (1024 * 1024)} Mo
          </span>
        </label>
      )}

      <label className="block text-[11px] text-[#8a8f98] mb-1.5" style={sans}>
        Nom du sous-thème
      </label>
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value.slice(0, SUBTOPIC_TITLE_MAX))}
        placeholder="Ex. Guide d'accompagnement"
        className="w-full rounded-md px-2.5 h-[34px] text-[13px] text-[#f7f8f8] outline-none mb-3"
        style={{
          ...sans,
          background: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      />

      {error && (
        <p className="text-[11px] text-[#fca5a5] m-0 mb-3" style={sans}>{error}</p>
      )}

      <div className="flex items-center gap-2">
        <button
          onClick={submit}
          disabled={!file || !titleOk || importing}
          className="inline-flex items-center gap-1.5 h-[32px] px-3.5 text-[12px] rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          style={{
            ...sans, fontWeight: 510,
            color: '#f7f8f8',
            background: '#5e6ad2',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          {importing
            ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Import et traduction…</>
            : <><Languages className="w-3.5 h-3.5" strokeWidth={2} /> Importer et traduire</>}
        </button>
        {importing && (
          <span className="text-[11px] text-[#8a8f98]" style={sans}>
            Cela peut prendre un moment sur un long document.
          </span>
        )}
      </div>
    </div>
  )
}
