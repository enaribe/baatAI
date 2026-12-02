/**
 * Durée lisible pour un suivi d'heures d'audio :
 *   42 s → « 42 s » · 754 s → « 12 min » · 5 400 s → « 1 h 30 » · 36 000 s → « 10 h »
 */
export function formatHours(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(seconds ?? 0))
  if (s < 60) return `${s} s`
  const totalMin = Math.floor(s / 60)
  if (totalMin < 60) return `${totalMin} min`
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`
}

/** Part en pourcentage, bornée à [0, 100]. */
export function percentOf(part: number, total: number): number {
  if (!total || total <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((part / total) * 100)))
}
