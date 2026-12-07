import { supabase } from './supabase'
import type { ClientReview, Recording } from '../types/database'

/**
 * Statut unique d'un enregistrement côté client. Depuis la migration 067,
 * `is_valid` porte la décision finale (avis du client s'il existe, sinon QC
 * automatique) : c'est ce que lisent l'export, les heures et le paiement.
 */
export type ReviewStatus = 'processing' | 'failed' | 'to_review' | 'validated' | 'refused'

export function getReviewStatus(r: Recording): ReviewStatus {
  if (r.processing_status === 'failed') return 'failed'
  if (r.processing_status !== 'completed') return 'processing'
  if (r.is_valid === true) return 'validated'
  if (r.is_valid === false) return 'refused'
  return 'to_review'
}

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  to_review: 'À écouter',
  validated: 'Validé',
  refused: 'Refusé',
  processing: 'Analyse en cours',
  failed: 'Échec technique',
}

/*
 * Signaux automatiques : ils ne décident rien, ils indiquent où tendre
 * l'oreille. Seuils provisoires, alignés sur baat-ia-server
 * (quality_profiles.py) : écart d'alignement > 0,3, DNSMOS global < 2.
 */
export const ALIGNMENT_GAP_ALERT = 0.3
export const MOS_OVERALL_ALERT = 2.0

export interface QualitySignal {
  key: 'text_mismatch' | 'low_quality'
  label: string
}

export function getQualitySignals(r: Recording): QualitySignal[] {
  const signals: QualitySignal[] = []
  if (r.alignment_gap != null && r.alignment_gap > ALIGNMENT_GAP_ALERT) {
    signals.push({ key: 'text_mismatch', label: 'Texte douteux' })
  }
  if (r.mos_overall != null && r.mos_overall < MOS_OVERALL_ALERT) {
    signals.push({ key: 'low_quality', label: 'Son médiocre' })
  }
  return signals
}

/** Motifs de refus en un clic : ce texte est ce que le locuteur lira. */
export const REJECTION_PRESETS: readonly string[] = [
  'Ce n\'est pas la phrase affichée',
  'Phrase incomplète ou mots sautés',
  'Trop de bruit de fond',
  'Prononciation à reprendre',
  'Son saturé ou coupé',
]

/**
 * Avis du client (propriétaire, gestionnaire ou admin) via la RPC
 * review_recording : la table recordings n'a aucune policy d'écriture.
 * Lève une Error au message affichable.
 */
export async function reviewRecording(
  recordingId: string,
  review: ClientReview,
  feedback?: string,
): Promise<void> {
  const { data, error } = await (supabase.rpc as unknown as (
    fn: string, args: Record<string, unknown>,
  ) => Promise<{ data: { success?: boolean; error?: string } | null; error: { message: string } | null }>)(
    'review_recording',
    { p_recording_id: recordingId, p_review: review, p_feedback: feedback ?? null },
  )
  if (error) throw new Error(error.message)
  if (data?.error) throw new Error(data.error)
}
