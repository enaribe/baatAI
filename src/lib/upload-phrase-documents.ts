import { supabase } from './supabase'
import { runAsActivity } from './session-activity'

/** Nombre de documents envoyables en une fois (envoi un par un). */
export const MAX_PHRASE_DOCUMENTS = 10

export const PHRASE_DOCUMENT_EXTENSIONS = ['.txt', '.md', '.pdf', '.docx']

export function isPhraseDocument(file: File): boolean {
  const ext = '.' + (file.name.split('.').pop() ?? '').toLowerCase()
  return PHRASE_DOCUMENT_EXTENSIONS.includes(ext)
}

/**
 * Ajoute des fichiers à une sélection : écarte les formats refusés et les
 * fichiers déjà choisis (même nom et même taille), plafonne le total.
 * Renvoie la nouvelle sélection et, s'il y a lieu, un message pour l'utilisateur.
 */
export function mergeDocumentSelection(current: File[], incoming: File[]): { files: File[]; warning: string } {
  const key = (f: File) => `${f.name}:${f.size}`
  const known = new Set(current.map(key))
  const accepted: File[] = []
  let rejected = 0
  for (const file of incoming) {
    if (!isPhraseDocument(file)) { rejected++; continue }
    if (known.has(key(file))) continue
    known.add(key(file))
    accepted.push(file)
  }
  const merged = [...current, ...accepted]
  const files = merged.slice(0, MAX_PHRASE_DOCUMENTS)
  const warnings: string[] = []
  if (rejected > 0) warnings.push(`${rejected} fichier${rejected > 1 ? 's' : ''} ignoré${rejected > 1 ? 's' : ''} (formats acceptés : .txt, .md, .pdf, .docx).`)
  if (merged.length > files.length) warnings.push(`${MAX_PHRASE_DOCUMENTS} documents maximum par envoi.`)
  return { files, warning: warnings.join(' ') }
}

export interface PhraseDocumentResult {
  fileName: string
  added: number
  duplicatesSkipped: number
}

/**
 * Envoie un document à l'Edge Function upload-phrases. Le serveur ajoute ses
 * phrases à la suite de celles du projet et ignore celles déjà présentes.
 * Les documents d'un même projet doivent partir l'un après l'autre : deux
 * envois simultanés calculeraient les mêmes positions.
 */
export async function uploadPhraseDocument(file: File, projectId: string): Promise<PhraseDocumentResult> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Session expirée, reconnectez-vous.')

  const formData = new FormData()
  formData.append('file', file)
  formData.append('project_id', projectId)

  const res = await runAsActivity(() => fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/upload-phrases`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
    },
    body: formData,
  }))
  const json = (await res.json()) as {
    data?: { total_phrases?: number; duplicates_skipped?: number }
    error?: string
  }
  if (!res.ok) throw new Error(json.error ?? 'Erreur du serveur')
  return {
    fileName: file.name,
    added: json.data?.total_phrases ?? 0,
    duplicatesSkipped: json.data?.duplicates_skipped ?? 0,
  }
}

/** « 12 phrases ajoutées (3 doublons ignorés) » */
export function describeDocumentResult(r: PhraseDocumentResult): string {
  const added = `${r.added} phrase${r.added > 1 ? 's' : ''} ajoutée${r.added > 1 ? 's' : ''}`
  if (r.duplicatesSkipped === 0) return added
  const d = r.duplicatesSkipped
  return `${added} (${d} doublon${d > 1 ? 's' : ''} ignoré${d > 1 ? 's' : ''})`
}
