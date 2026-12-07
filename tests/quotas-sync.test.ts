import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as front from '../src/lib/quotas'

// Les quotas de génération IA sont écrits à TROIS endroits qui doivent rester
// synchronisés :
//   1. src/lib/quotas.ts                      (front)
//   2. supabase/functions/_shared/quotas.ts   (Deno ne peut pas importer le front)
//   3. les migrations SQL qui les hardcodent  (045, 049, 050, 056, 072)
//
// Rien dans le code n'empêche une divergence, et une divergence ne casse rien
// visiblement : le front autorise une valeur que la base refuse ensuite, ou
// l'inverse. Ces tests transforment ce piège silencieux en échec immédiat.

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const denoQuotasSource = readFileSync(
  resolve(root, 'supabase/functions/_shared/quotas.ts'),
  'utf-8',
)

/**
 * Extrait la valeur numérique d'une constante exportée depuis le source Deno.
 * On lit le fichier en texte plutôt que de l'importer : il utilise la syntaxe
 * Deno et n'est pas résolvable depuis le runtime Node de Vitest.
 */
function readDenoConstant(name: string): number {
  const match = denoQuotasSource.match(
    new RegExp(`export const ${name}\\s*=\\s*([^;\\n]+)`),
  )
  if (!match) {
    throw new Error(`Constante "${name}" introuvable dans _shared/quotas.ts`)
  }
  const raw = match[1].trim()

  // Gère les valeurs calculées présentes dans le fichier (ex: 5 * 1024 * 1024)
  if (/^[\d\s*+]+$/.test(raw)) {
    return raw
      .split('*')
      .map((n) => Number(n.trim()))
      .reduce((a, b) => a * b, 1)
  }
  // Gère les alias (ex: AI_PLAN_MAX_TOTAL = PROJECT_PHRASE_QUOTA)
  if (/^[A-Z_]+$/.test(raw)) return readDenoConstant(raw)

  return Number(raw)
}

// Constantes partagées entre le front et les Edge Functions.
// Ne pas y mettre celles qui n'existent que d'un seul côté.
const SHARED_CONSTANTS = [
  'PROJECT_PHRASE_QUOTA',
  'AI_PLAN_MIN_TOTAL',
  'AI_PLAN_MAX_TOTAL',
  'SUBTOPIC_MIN_PHRASES',
  'SUBTOPIC_MAX_PHRASES',
  'SUBTOPIC_TITLE_MIN',
  'SUBTOPIC_TITLE_MAX',
  'SUBTOPIC_DESC_MAX',
  'PHRASE_MAX_LENGTH',
  'IMPORT_DOC_MAX_BYTES',
  'IMPORT_DOC_MAX_PHRASES',
  'APPEND_MIN',
  'APPEND_MAX',
  'APPEND_DEFAULT',
] as const

describe('Synchronisation front ↔ Edge Functions', () => {
  it.each(SHARED_CONSTANTS)(
    '%s a la même valeur dans src/lib/quotas.ts et _shared/quotas.ts',
    (name) => {
      const frontValue = (front as Record<string, unknown>)[name]
      expect(
        frontValue,
        `${name} est absente de src/lib/quotas.ts`,
      ).toBeTypeOf('number')
      expect(readDenoConstant(name)).toBe(frontValue)
    },
  )
})

describe('Synchronisation avec les migrations SQL', () => {
  // Migrations qui hardcodent le quota projet (`v_quota CONSTANT INT`) :
  // 056 (validate_subtopic, add_manual_subtopic) puis 072 (validate_subtopic
  // redéfinie, trigger enforce_project_phrase_quota sur toute insertion).
  it.each([
    '056_raise_project_phrase_quota.sql',
    '072_phrases_integrity_and_email_budget.sql',
  ])('PROJECT_PHRASE_QUOTA correspond au v_quota de la migration %s', (file) => {
    const sql = readFileSync(resolve(root, 'supabase/migrations', file), 'utf-8')
    const declarations = [...sql.matchAll(/v_quota\s+CONSTANT\s+INT\s*:=\s*(\d+)/gi)]

    expect(
      declarations.length,
      'Aucune déclaration v_quota trouvée — la migration a-t-elle changé de forme ?',
    ).toBeGreaterThan(0)

    for (const [, value] of declarations) {
      expect(Number(value)).toBe(front.PROJECT_PHRASE_QUOTA)
    }
  })
})

describe('Cohérence interne des quotas', () => {
  it('le minimum de génération est inférieur au maximum', () => {
    expect(front.AI_PLAN_MIN_TOTAL).toBeLessThan(front.AI_PLAN_MAX_TOTAL)
  })

  it('le maximum de génération ne dépasse pas le quota projet', () => {
    expect(front.AI_PLAN_MAX_TOTAL).toBeLessThanOrEqual(front.PROJECT_PHRASE_QUOTA)
  })

  it('les bornes par sous-thème sont ordonnées', () => {
    expect(front.SUBTOPIC_MIN_PHRASES).toBeLessThan(front.SUBTOPIC_MAX_PHRASES)
  })

  it('un seul sous-thème ne peut pas remplir le quota projet à lui seul', () => {
    expect(front.SUBTOPIC_MAX_PHRASES).toBeLessThan(front.PROJECT_PHRASE_QUOTA)
  })

  it('le quota projet est atteignable par empilement de sous-thèmes', () => {
    // Sinon un client ne pourrait jamais utiliser son quota complet.
    expect(front.PROJECT_PHRASE_QUOTA % front.SUBTOPIC_MAX_PHRASES).toBe(0)
  })

  it('tous les presets respectent les bornes de génération', () => {
    for (const preset of front.AI_PLAN_PRESETS) {
      expect(preset).toBeGreaterThanOrEqual(front.AI_PLAN_MIN_TOTAL)
      expect(preset).toBeLessThanOrEqual(front.AI_PLAN_MAX_TOTAL)
    }
  })

  it('les presets sont strictement croissants', () => {
    const presets = [...front.AI_PLAN_PRESETS]
    expect(presets).toEqual([...presets].sort((a, b) => a - b))
    expect(new Set(presets).size).toBe(presets.length)
  })

  it("les bornes d'ajout de phrases sont ordonnées et le défaut est dedans", () => {
    expect(front.APPEND_MIN).toBeLessThan(front.APPEND_MAX)
    expect(front.APPEND_DEFAULT).toBeGreaterThanOrEqual(front.APPEND_MIN)
    expect(front.APPEND_DEFAULT).toBeLessThanOrEqual(front.APPEND_MAX)
  })

  it("l'import de document ne peut pas dépasser le quota projet", () => {
    expect(front.IMPORT_DOC_MAX_PHRASES).toBeLessThanOrEqual(front.PROJECT_PHRASE_QUOTA)
  })
})
