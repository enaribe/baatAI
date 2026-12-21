export type ProjectUsageType = 'asr' | 'tts' | 'both'
export type ProjectStatus = 'draft' | 'active' | 'processing' | 'completed' | 'archived'
export type SessionStatus = 'pending' | 'active' | 'completed'
export type RecordingStatus = 'pending' | 'processing' | 'completed' | 'failed'
export type ExportFormat = 'ljspeech' | 'huggingface' | 'csv_wav'
export type ExportStatus = 'pending' | 'generating' | 'ready' | 'failed'
export type UserRole = 'client' | 'admin' | 'speaker'

// ── Locuteurs ──────────────────────────────────────────────────────────────
export type Gender = 'male' | 'female' | 'other' | 'prefer_not_to_say'
export type VerificationStatus = 'pending' | 'approved' | 'rejected'
export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'cancelled'

export type NotificationType =
  | 'invitation_received'
  | 'invitation_reminder'
  | 'invitation_accepted'
  | 'invitation_declined'
  | 'recording_rejected'
  | 'project_completed'

export interface Notification {
  id: string
  user_id: string
  type: NotificationType
  payload: Record<string, unknown>
  read_at: string | null
  created_at: string
}
export type WalletTransactionType =
  | 'recording_validated'
  | 'validation_reward'
  | 'bonus'
  | 'withdrawal_request'
  | 'withdrawal_paid'
  | 'withdrawal_refund'
export type WalletTransactionStatus = 'pending' | 'confirmed' | 'failed'
export type WithdrawalMethod = 'wave' | 'orange_money' | 'free_money' | 'bank'
export type WithdrawalStatus = 'pending' | 'approved' | 'paid' | 'rejected' | 'failed'
export type RequiredGender = 'male' | 'female' | 'any'

export interface Profile {
  id: string
  full_name: string | null
  organization: string | null
  role: UserRole
  created_at: string
}

export interface SpeakerProfile {
  id: string
  phone: string | null
  avatar_url: string | null
  bio: string | null
  date_of_birth: string | null
  gender: Gender | null
  city: string | null
  country: string
  languages: string[]
  dialects: Record<string, string[]>
  /** Part des prises jugées qui sont valides ; null sans prise jugée (073). */
  reliability_score: number | null
  total_recordings: number
  total_validated: number
  total_duration_seconds: number
  is_certified: boolean
  certified_at: string | null
  certified_by: string | null
  wallet_balance_fcfa: number
  total_earned_fcfa: number
  total_withdrawn_fcfa: number
  is_available: boolean
  verification_status: VerificationStatus
  /** Échantillon de voix (démo facultative) */
  sample_storage_path: string | null
  sample_duration_seconds: number | null
  sample_recorded_at: string | null
  created_at: string
  updated_at: string
}

export interface Project {
  id: string
  owner_id: string
  name: string
  description: string | null
  target_language: string
  language_label: string | null
  usage_type: ProjectUsageType
  status: ProjectStatus
  settings: Record<string, unknown>
  // Champs marketplace locuteurs
  is_public: boolean
  rate_per_hour_fcfa: number
  min_speakers: number | null
  max_speakers: number | null
  required_languages: string[]
  required_dialects: string[]
  required_gender: RequiredGender | null
  age_min: number | null
  age_max: number | null
  funding_source: string | null
  // Consentement exigé avant d'enregistrer (migration 061)
  consent_required: boolean
  consent_text: string | null
  created_at: string
  updated_at: string
}

/** Droits de l'utilisateur sur un projet (miroir de _shared/project-access.ts). */
export type ProjectRole = 'owner' | 'manager' | 'admin'

/** Gestionnaire d'un projet (ex. association), renvoyé par list_project_managers. */
export interface ProjectManager {
  user_id: string
  label: string | null
  full_name: string | null
  email: string
  created_at: string
}

/** Gestionnaire invité sans compte, en attente d'inscription (migration 065). */
export interface PendingManager {
  project_id: string
  email: string
  label: string | null
  added_by: string | null
  created_at: string
}

export interface PendingSpeaker {
  project_id: string
  email: string
  added_by: string | null
  created_at: string
}

/** Heures enregistrées / validées (project_hours_stats, migration 061). */
export interface HoursBucket {
  speakers: number
  recorded_seconds: number
  validated_seconds: number
}

export interface ProjectHoursStats {
  totals: {
    recorded_seconds: number
    validated_seconds: number
    recordings: number
    validated_recordings: number
    speakers: number
  }
  by_speaker: {
    speaker_id: string | null
    full_name: string
    gender: string
    region: string
    recorded_seconds: number
    validated_seconds: number
    recordings: number
  }[]
  by_gender: (HoursBucket & { gender: string })[]
  by_region: (HoursBucket & { region: string })[]
}

export interface MyProjectHours {
  project_id: string
  project_name: string
  recorded_seconds: number
  validated_seconds: number
  recordings: number
}

export interface Phrase {
  id: string
  project_id: string
  position: number
  content: string
  normalized_content: string | null
  created_at: string
}

export type SubtopicStatus = 'pending' | 'generating' | 'ready' | 'validated' | 'failed'
export type SubtopicSource = 'ai' | 'manual' | 'imported'

export interface Subtopic {
  id: string
  project_id: string
  position: number
  title: string
  description: string | null
  target_count: number
  source: SubtopicSource
  status: SubtopicStatus
  generated_count: number
  failed_reason: string | null
  created_at: string
  generated_at: string | null
  validated_at: string | null
}

export interface PhraseDraft {
  id: string
  subtopic_id: string
  project_id: string
  position: number
  content: string
  source_text: string | null
  edited: boolean
  created_at: string
}

export interface RecordingSession {
  id: string
  project_id: string
  token: string
  speaker_name: string | null
  speaker_metadata: {
    age?: number
    gender?: string
    dialect?: string
    city?: string
  }
  status: SessionStatus
  total_recorded: number
  // Nullable pour compat rétro : NULL = session anonyme token
  speaker_id: string | null
  invitation_id: string | null
  created_at: string
  expires_at: string
}

export type ClientReview = 'approved' | 'rejected'

export interface Recording {
  id: string
  session_id: string
  project_id: string
  phrase_id: string
  raw_storage_path: string
  processed_storage_path: string | null
  duration_seconds: number | null
  file_size_bytes: number | null
  processing_status: RecordingStatus
  is_valid: boolean | null
  snr_db: number | null
  clipping_pct: number | null
  silence_ratio: number | null
  speech_energy: number | null
  dc_offset: number | null
  mos_signal: number | null
  mos_noise: number | null
  /** Écart d'alignement texte ↔ audio (066) : 0 = la prise dit exactement la phrase. */
  alignment_gap: number | null
  mos_overall: number | null
  rejection_reasons: string[] | null
  qc_profile_used: string | null
  /** Avis du client owner du projet. Indépendant de is_valid (QC auto + pairs). */
  client_review: ClientReview | null
  /** Motif du refus, transmis au locuteur. Non nul quand client_review = 'rejected'. */
  client_feedback: string | null
  client_reviewed_at: string | null
  client_reviewed_by: string | null
  uploaded_at: string
  processed_at: string | null
}

export interface Export {
  id: string
  project_id: string
  format: ExportFormat
  storage_path: string | null
  total_segments: number | null
  total_duration_seconds: number | null
  file_size_bytes: number | null
  filters_applied: Record<string, unknown>
  status: ExportStatus
  completed_at: string | null
  error_message: string | null
  recording_count: number | null
  /** Parties ZIP (069). NULL pour un export antérieur : un seul ZIP dans storage_path. */
  parts: ExportPart[] | null
  created_at: string
}

export interface ExportPart {
  index: number
  path: string
  size_bytes: number
}

export interface ProjectInvitation {
  id: string
  project_id: string
  speaker_id: string
  invited_by: string | null
  message: string | null
  status: InvitationStatus
  responded_at: string | null
  created_at: string
  expires_at: string
  rate_snapshot_fcfa: number | null
  estimated_duration_minutes: number | null
  cancelled_at: string | null
  cancelled_by: string | null
  reminded_at: string | null
}

export interface WalletTransaction {
  id: string
  speaker_id: string
  amount_fcfa: number
  type: WalletTransactionType
  status: WalletTransactionStatus
  reference_table: string | null
  reference_id: string | null
  description: string | null
  created_at: string
}

export interface Withdrawal {
  id: string
  speaker_id: string
  amount_fcfa: number
  method: WithdrawalMethod
  destination: string
  status: WithdrawalStatus
  processed_by: string | null
  processed_at: string | null
  rejection_reason: string | null
  transaction_reference: string | null
  created_at: string
}

// Résultat de la RPC get_available_projects
export interface AvailableProject {
  project_id: string
  project_name: string
  language_label: string | null
  target_language: string
  usage_type: ProjectUsageType
  rate_per_hour_fcfa: number
  is_public: boolean
  phrase_count: number
  funding_source: string | null
  /** Seulement une invitation utilisable (075) : refusée ou expirée → null. */
  invitation_status: 'pending' | 'accepted' | null
  /** Phrases que personne n'a encore lues. */
  remaining_phrases: number
  /** Session du locuteur sur ce projet s'il y est déjà inscrit. */
  session_id: string | null
  my_recordings: number
}

