import { describe, expect, it } from 'vitest'
import { annualAmount, orderTriageQueue } from '../src/index.js'
import type { TriageOrder } from '../src/index.js'

/** Lot 37 (ADR 0055) : l'ordre du tri, les montants au mois. */
describe('la file du tri', () => {
  const item = (id: string, order: TriageOrder) => ({ id, ...order })
  const ids = (items: ReturnType<typeof item>[]) =>
    orderTriageQueue(items, i => i).map(i => i.id)

  it('dans les critères d’abord, puis les plus rentables', () => {
    expect(
      ids([
        item('marge', { fit: 'margin', verdict: 'target' }),
        item('hors', { fit: 'out', verdict: 'target' }),
        item('confirmer', { fit: 'to_confirm', verdict: null }),
        item('dedans-hors-cible', { fit: 'in', verdict: 'off_target' }),
        item('dedans-sans-loyer', { fit: 'in', verdict: null }),
        item('dedans-cible', { fit: 'in', verdict: 'target' }),
      ])
    ).toEqual([
      'dedans-cible',
      'dedans-sans-loyer',
      'dedans-hors-cible',
      'confirmer',
      'marge',
      'hors',
    ])
  })

  it('à égalité, l’ordre reçu', () => {
    const same = { fit: 'in', verdict: 'to_dig' } as const
    expect(ids([item('b', same), item('a', same)])).toEqual(['b', 'a'])
  })
})

describe('un montant lu au mois ou au trimestre', () => {
  it('ramené à l’année', () => {
    expect(annualAmount(120, 'month')).toBe(1440)
    expect(annualAmount(360, 'quarter')).toBe(1440)
    expect(annualAmount(1440, 'year')).toBe(1440)
    expect(annualAmount(33.335, 'month')).toBe(400.02)
  })
})
