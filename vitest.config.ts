import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Les tests portent sur de la logique pure (parsing, quotas, cohérence
    // des constantes) — pas de DOM nécessaire.
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
  },
})
