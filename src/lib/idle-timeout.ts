import type { UserRole } from '../types/database'

const MINUTE = 60_000

/**
 * Durée d'inactivité avant déconnexion. `null` = jamais : le locuteur utilise
 * son téléphone personnel, et se reconnecter sans cesse le découragerait.
 */
export const IDLE_LIMIT_MS: Record<UserRole, number | null> = {
  admin: 15 * MINUTE,
  client: 60 * MINUTE,
  speaker: null,
}

/** Le message d'avertissement s'affiche pendant cette dernière minute. */
export const IDLE_WARNING_MS = MINUTE

export interface ActivityRecord {
  userId: string
  at: number
}

export type IdleState =
  | { phase: 'active' }
  | { phase: 'warning'; secondsLeft: number }
  | { phase: 'expired' }

export function serializeActivity(record: ActivityRecord): string {
  return `${record.userId}:${record.at}`
}

/** Une valeur absente ou illisible donne `null`, traité comme « pas d'historique ». */
export function parseActivity(raw: string | null): ActivityRecord | null {
  if (!raw) return null
  const sep = raw.lastIndexOf(':')
  const at = Number(raw.slice(sep + 1))
  if (sep <= 0 || !Number.isFinite(at) || at <= 0) return null
  return { userId: raw.slice(0, sep), at }
}

/**
 * Seule règle d'expiration. L'activité d'un autre compte sur le même
 * navigateur ne compte pas : elle déconnecterait à tort celui qui arrive.
 */
export function getIdleState(
  record: ActivityRecord | null,
  userId: string,
  role: UserRole,
  now: number,
): IdleState {
  const limit = IDLE_LIMIT_MS[role]
  if (limit === null || !record || record.userId !== userId) return { phase: 'active' }
  const left = limit - (now - record.at)
  if (left <= 0) return { phase: 'expired' }
  if (left <= IDLE_WARNING_MS) return { phase: 'warning', secondsLeft: Math.ceil(left / 1000) }
  return { phase: 'active' }
}
