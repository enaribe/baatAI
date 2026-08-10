import { describe, it, expect } from 'vitest'
import { parseTextToPhrases } from './text-parser'

// Ce parser est le point d'entrée de TOUTES les phrases uploadées par les
// clients. Une erreur ici corrompt silencieusement un dataset entier : le bug
// ne se voit qu'au moment où un locuteur lit une phrase mal découpée.

describe('parseTextToPhrases', () => {
  it('découpe une phrase par ligne', () => {
    expect(parseTextToPhrases('Première\nDeuxième\nTroisième')).toEqual([
      'Première',
      'Deuxième',
      'Troisième',
    ])
  })

  it('ignore les lignes vides et les lignes blanches', () => {
    expect(parseTextToPhrases('Salut\n\n\n   \nÇa va')).toEqual(['Salut', 'Ça va'])
  })

  it('trim les espaces autour de chaque phrase', () => {
    expect(parseTextToPhrases('   Bonjour   \n\tMerci\t')).toEqual(['Bonjour', 'Merci'])
  })

  it('gère les retours chariot Windows (CRLF)', () => {
    // Un client sous Windows uploade un .txt en CRLF. Sans nettoyage du \r,
    // chaque phrase se retrouverait suffixée d'un caractère invisible qui
    // polluerait le dataset exporté.
    expect(parseTextToPhrases('Première\r\nDeuxième')).toEqual(['Première', 'Deuxième'])
  })

  it("ne laisse aucun caractère de contrôle résiduel en bord de phrase", () => {
    const result = parseTextToPhrases('Bonjour\r\nMerci\r\n')
    expect(result).toEqual(['Bonjour', 'Merci'])
    // Vérification explicite : un \r résiduel est invisible dans un diff
    // et ne se manifesterait qu'au moment de l'export du dataset.
    for (const phrase of result) {
      expect(phrase).not.toMatch(/[\r\n\t]/)
      expect(phrase).toBe(phrase.trim())
    }
  })

  it('gère un fichier entier en CRLF sans phrase vide ni résidu', () => {
    const crlfFile = 'Ligne un\r\n\r\nLigne deux\r\n   \r\nLigne trois\r\n'
    expect(parseTextToPhrases(crlfFile)).toEqual(['Ligne un', 'Ligne deux', 'Ligne trois'])
  })

  it('préserve les caractères spécifiques aux langues africaines', () => {
    // Wolof (ñ, ë), Pulaar (ɓ, ɗ, ƴ, ŋ) — si le parser les altère, le dataset
    // est inexploitable pour l'entraînement.
    const input = 'Ñu ngi fi\nJërëjëf waay\nMi ɗon yahde\nƴeewndo ŋakkere'
    expect(parseTextToPhrases(input)).toEqual([
      'Ñu ngi fi',
      'Jërëjëf waay',
      'Mi ɗon yahde',
      'ƴeewndo ŋakkere',
    ])
  })

  it('préserve la ponctuation interne et les apostrophes', () => {
    expect(parseTextToPhrases("L'enfant, qui dort — est-il là ?")).toEqual([
      "L'enfant, qui dort — est-il là ?",
    ])
  })

  it('retourne un tableau vide pour une chaîne vide', () => {
    expect(parseTextToPhrases('')).toEqual([])
  })

  it('retourne un tableau vide pour un texte uniquement blanc', () => {
    expect(parseTextToPhrases('   \n\t\n   \n')).toEqual([])
  })

  it('conserve les doublons (la déduplication est une décision métier, pas du parsing)', () => {
    expect(parseTextToPhrases('Bonjour\nBonjour')).toEqual(['Bonjour', 'Bonjour'])
  })

  it('ne fusionne jamais deux lignes en une seule phrase', () => {
    const input = Array.from({ length: 100 }, (_, i) => `Phrase ${i + 1}`).join('\n')
    expect(parseTextToPhrases(input)).toHaveLength(100)
  })
})
