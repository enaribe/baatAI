import type { UserRole } from '../types/database'
import { getIdleState, parseActivity, serializeActivity } from './idle-timeout'
import type { IdleState } from './idle-timeout'

// Partagé entre les onglets : travailler dans l'un garde les autres ouverts.
const STORAGE_KEY = 'daande-last-activity'

// Repli si localStorage est indisponible (navigation privée stricte).
let memory: string | null = null
let pendingTasks = 0

function read(): string | null {
  try { return localStorage.getItem(STORAGE_KEY) } catch { return memory }
}

export function recordActivity(userId: string): void {
  memory = serializeActivity({ userId, at: Date.now() })
  try { localStorage.setItem(STORAGE_KEY, memory) } catch { /* repli : memory */ }
}

/** À appeler à chaque connexion et déconnexion : le décompte repart de zéro. */
export function clearActivity(): void {
  memory = null
  try { localStorage.removeItem(STORAGE_KEY) } catch { /* repli : memory */ }
}

export function readIdleState(userId: string, role: UserRole): IdleState {
  return getIdleState(parseActivity(read()), userId, role, Date.now())
}

export function hasActivity(userId: string): boolean {
  return parseActivity(read())?.userId === userId
}

/** Un envoi ou un import en cours compte comme une activité. */
export async function runAsActivity<T>(task: () => Promise<T>): Promise<T> {
  pendingTasks++
  try {
    return await task()
  } finally {
    pendingTasks--
  }
}

export function hasPendingTask(): boolean {
  return pendingTasks > 0
}
