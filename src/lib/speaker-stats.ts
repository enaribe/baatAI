/**
 * Fiabilité = part des prises jugées qui ont été validées (migration 073).
 * `null` tant qu'aucune prise n'est jugée : on affiche « — », pas 100 %.
 */
export function formatReliability(score: number | null): string {
  return score === null ? '—' : `${Math.round(score * 100)}%`
}
