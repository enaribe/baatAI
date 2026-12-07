import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// Zone argent : ces tests ne vérifient pas un comportement runtime (il vit dans
// Postgres et dans Deno), mais l'INVARIANT le plus fragile de la feature —
// le montant minimum de retrait, aujourd'hui hardcodé à plusieurs endroits
// sans constante partagée.
//
// Un seuil relevé côté front mais oublié côté Edge Function laisserait passer
// des retraits sous le minimum. L'inverse afficherait un formulaire dont chaque
// soumission est rejetée par le serveur. Aucun des deux cas ne casse un build.

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p: string) => readFileSync(resolve(root, p), 'utf-8')

/** Montant minimum de retrait, en FCFA. Référence unique pour ces tests. */
const MIN_WITHDRAWAL_FCFA = 5000

describe('Montant minimum de retrait', () => {
  it("est appliqué par l'Edge Function request-withdrawal", () => {
    const source = read('supabase/functions/request-withdrawal/index.ts')
    const match = source.match(/MIN_WITHDRAWAL_FCFA\s*=\s*(\d+)/)

    expect(
      match,
      'La constante MIN_WITHDRAWAL_FCFA a disparu de request-withdrawal',
    ).not.toBeNull()
    expect(Number(match![1])).toBe(MIN_WITHDRAWAL_FCFA)
    expect(
      source,
      'request-withdrawal ne compare plus le montant au seuil',
    ).toMatch(/amount\s*<\s*MIN_WITHDRAWAL_FCFA/)
  })

  it('est appliqué par le hook use-wallet avant tout appel réseau', () => {
    const source = read('src/hooks/use-wallet.ts')
    const match = source.match(/amount\s*<\s*(\d+)/)

    expect(
      match,
      'La validation du montant minimum a disparu de use-wallet',
    ).not.toBeNull()
    expect(Number(match![1])).toBe(MIN_WITHDRAWAL_FCFA)
  })

  it('est appliqué par le formulaire de la page wallet', () => {
    const source = read('src/pages/speaker-wallet-page.tsx')
    const match = source.match(/n\s*<\s*(\d+)/)

    expect(
      match,
      'La validation de saisie a disparu de speaker-wallet-page',
    ).not.toBeNull()
    expect(Number(match![1])).toBe(MIN_WITHDRAWAL_FCFA)
  })

  it('est cohérent entre le front et le backend', () => {
    const edge = read('supabase/functions/request-withdrawal/index.ts')
      .match(/MIN_WITHDRAWAL_FCFA\s*=\s*(\d+)/)
    const hook = read('src/hooks/use-wallet.ts').match(/amount\s*<\s*(\d+)/)

    // Le vrai risque : deux seuils qui divergent sans que rien ne le signale.
    expect(Number(edge![1])).toBe(Number(hook![1]))
  })
})

describe('Protection SQL des retraits (migration 036)', () => {
  const sql = read('supabase/migrations/036_withdrawal_balance_check.sql')

  it('verrouille la ligne speaker_profiles avec FOR UPDATE', () => {
    // Sans FOR UPDATE, deux requêtes concurrentes lisent le même solde et
    // peuvent chacune créer un retrait : double-spend.
    expect(sql).toMatch(/FOR\s+UPDATE/i)
  })

  it('refuse un montant nul ou négatif', () => {
    expect(sql).toMatch(/amount_fcfa\s*<=\s*0/)
  })

  it('refuse un retrait dépassant le solde disponible', () => {
    expect(sql).toMatch(/amount_fcfa\s*>\s*v_balance/)
  })

  it('bloque un nouveau retrait si un autre est pending ou approved', () => {
    expect(sql).toMatch(/status\s+IN\s*\(\s*'pending'\s*,\s*'approved'\s*\)/i)
  })

  it('est branché en BEFORE INSERT sur withdrawals', () => {
    // En AFTER INSERT, la ligne serait déjà écrite avant le contrôle.
    expect(sql).toMatch(/BEFORE\s+INSERT\s+ON\s+public\.withdrawals/i)
  })
})

describe("Mapping des erreurs du trigger vers l'UI", () => {
  const edge = read('supabase/functions/request-withdrawal/index.ts')
  const sql = read('supabase/migrations/036_withdrawal_balance_check.sql')

  // L'Edge Function reconnaît les erreurs du trigger par correspondance de
  // texte. Reformuler un RAISE EXCEPTION côté SQL sans toucher à l'Edge
  // Function ferait retomber l'utilisateur sur un « Erreur de création » opaque.
  it.each([
    ['Solde insuffisant', /Solde insuffisant/],
    ['déjà en cours de traitement', /déjà en cours de traitement/],
    ['strictement positif', /strictement positif/],
  ])('le message « %s » existe des deux côtés', (needle, pattern) => {
    expect(sql, `Message absent du SQL : ${needle}`).toMatch(pattern)
    expect(edge, `Message absent de l'Edge Function : ${needle}`).toMatch(pattern)
  })
})
