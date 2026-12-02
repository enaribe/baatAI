export interface LanguageDefinition {
  label: string
  dialects: string[]
}

export const LANGUAGES: Record<string, LanguageDefinition> = {
  // Wolof et pulaar : variétés régionales du projet BAAT (quotas de diversité).
  // Valeur stockée = nom court ; les anciennes valeurs (Thiès, Matam…) restent
  // valides dans les profils existants et dans les exports.
  wol: { label: 'Wolof', dialects: ['Dakar', 'Cayor', 'Baol', 'Djolof', 'Saint-Louis', 'Saloum', 'Gambie'] },
  pul: { label: 'Pulaar', dialects: ['Fouta Toro', 'Ferlo', 'Boundou', 'Fuladu', 'Mauritanie'] },
  srr: { label: 'Sereer', dialects: ['Sine', 'Ndut', 'Saafi', 'Non', 'Fatick', 'Thiès'] },
  bam: { label: 'Bambara', dialects: ['Standard', 'Bamako', 'Ségou', 'Sikasso', 'Mopti'] },
  dyu: { label: 'Dioula', dialects: ['Standard', 'Bouaké', 'Abidjan'] },
  mnk: { label: 'Mandinka', dialects: ['Standard', 'Banjul', 'Casamance'] },
  jola: { label: 'Diola', dialects: ['Fogny', 'Kasa', 'Ziguinchor'] },
}

export function getLanguageLabel(code: string): string {
  return LANGUAGES[code]?.label ?? code
}

export function getDialectsForLanguage(code: string): string[] {
  return LANGUAGES[code]?.dialects ?? []
}
