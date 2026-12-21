/** Ce que renvoie match_speakers_for_project (074) pour expliquer un score. */
export interface MatchSignals {
  speaks_all_languages: boolean
  dialect_match: boolean | null
  dialects: Record<string, string[]>
  judged_count: number
  accepted_count: number
  avg_mos: number | null
  sample_storage_path: string | null
  recently_active: boolean
}

/** Raisons lisibles d'une suggestion, dans l'ordre où elles comptent. */
export function matchReasons(s: MatchSignals): string[] {
  const reasons: string[] = []
  if (!s.speaks_all_languages) reasons.push('Une partie des langues')
  if (s.dialect_match === true) reasons.push('Dialecte demandé')
  if (s.dialect_match === false) {
    const declared = Object.values(s.dialects ?? {}).some((list) => Array.isArray(list) && list.length > 0)
    reasons.push(declared ? 'Autre dialecte' : 'Dialecte non précisé')
  }
  reasons.push(s.judged_count > 0
    ? `${Math.round((s.accepted_count / s.judged_count) * 100)} % acceptées (${s.judged_count})`
    : 'Aucune prise jugée')
  if (s.avg_mos !== null) reasons.push(`Voix ${s.avg_mos.toFixed(1).replace('.', ',')}/5`)
  if (s.sample_storage_path) reasons.push('Échantillon')
  if (s.recently_active) reasons.push('Actif ce mois-ci')
  return reasons
}
