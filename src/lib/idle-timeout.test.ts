import { describe, expect, it } from 'vitest'
import { getIdleState, parseActivity, serializeActivity } from './idle-timeout'

const NOW = 1_800_000_000_000
const MIN = 60_000
const ago = (ms: number, userId = 'u1') => ({ userId, at: NOW - ms })

describe('getIdleState', () => {
  it('admin : actif, averti la dernière minute, expiré à 15 min', () => {
    expect(getIdleState(ago(14 * MIN - 1), 'u1', 'admin', NOW)).toEqual({ phase: 'active' })
    expect(getIdleState(ago(14 * MIN), 'u1', 'admin', NOW)).toEqual({ phase: 'warning', secondsLeft: 60 })
    expect(getIdleState(ago(15 * MIN - 1), 'u1', 'admin', NOW)).toEqual({ phase: 'warning', secondsLeft: 1 })
    expect(getIdleState(ago(15 * MIN), 'u1', 'admin', NOW)).toEqual({ phase: 'expired' })
  })

  it('client : 60 min', () => {
    expect(getIdleState(ago(15 * MIN), 'u1', 'client', NOW).phase).toBe('active')
    expect(getIdleState(ago(60 * MIN), 'u1', 'client', NOW).phase).toBe('expired')
  })

  it('locuteur : jamais déconnecté', () => {
    expect(getIdleState(ago(90 * 24 * 60 * MIN), 'u1', 'speaker', NOW).phase).toBe('active')
  })

  it('ignore l\'absence d\'historique et l\'activité d\'un autre compte', () => {
    expect(getIdleState(null, 'u1', 'admin', NOW).phase).toBe('active')
    expect(getIdleState(ago(60 * MIN, 'u2'), 'u1', 'admin', NOW).phase).toBe('active')
  })
})

describe('parseActivity', () => {
  it('relit ce qui a été écrit', () => {
    expect(parseActivity(serializeActivity(ago(0)))).toEqual(ago(0))
  })

  it('rejette les valeurs illisibles', () => {
    for (const raw of [null, '', 'u1', 'u1:', ':123', 'u1:abc']) expect(parseActivity(raw)).toBeNull()
  })
})
