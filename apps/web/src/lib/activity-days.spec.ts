import { describe, expect, it } from 'vitest'
import { dayLabel, groupByDay } from './activity-days'

const NOW = new Date('2026-12-28T10:00:00.000Z')

describe('Lot 33 : le journal par jour (heure de Paris)', () => {
  it('nomme le jour', () => {
    expect(dayLabel('2026-12-28T06:00:00.000Z', NOW)).toBe('Aujourd’hui')
    // 23 h 30 UTC la veille : déjà le 28 à Paris.
    expect(dayLabel('2026-12-27T23:30:00.000Z', NOW)).toBe('Aujourd’hui')
    expect(dayLabel('2026-12-27T08:00:00.000Z', NOW)).toBe('Hier')
    expect(dayLabel('2026-12-24T08:00:00.000Z', NOW)).toBe('jeudi 24 décembre')
    expect(dayLabel('2025-03-03T08:00:00.000Z', NOW)).toBe('3 mars 2025')
  })

  it('« Hier » reste juste au changement d’heure', () => {
    // 26 octobre 2026, 0 h 30 à Paris : la veille a duré 25 heures.
    const now = new Date('2026-10-25T23:30:00.000Z')
    expect(dayLabel('2026-10-24T22:30:00.000Z', now)).toBe('Hier')
  })

  it('garde l’ordre reçu, un groupe par jour', () => {
    const items = [
      { id: 'a', createdAt: '2026-12-28T08:00:00.000Z' },
      { id: 'b', createdAt: '2026-12-28T07:00:00.000Z' },
      { id: 'c', createdAt: '2026-12-27T07:00:00.000Z' },
    ]
    expect(
      groupByDay(items, NOW).map(g => [g.label, g.items.map(i => i.id)])
    ).toEqual([
      ['Aujourd’hui', ['a', 'b']],
      ['Hier', ['c']],
    ])
    expect(groupByDay([], NOW)).toEqual([])
  })
})
