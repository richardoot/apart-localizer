/**
 * Lot 31 (ADR 0044) : les phrases du journal des brouillons, encore lues pour
 * les écritures d'avant le lot 34. Données fictives.
 */
import { describe, expect, it } from 'vitest'
import { describeActivity } from '../src/index.js'

type ActivityInput = Parameters<typeof describeActivity>[0]

describe('Lot 31 : le journal des brouillons', () => {
  it('une correction dit les champs corrigés', () => {
    const line = describeActivity({
      action: 'draft.updated',
      before: null,
      after: {
        origin: 'exploration',
        title: '[Exemple] T3 Bacalan',
        fields: ['price', 'floor'],
      },
    } as ActivityInput)
    expect(line.summary).toBe(
      'a corrigé une annonce trouvée par Claude « [Exemple] T3 Bacalan » : Prix, Étage'
    )
    const bare = describeActivity({
      action: 'draft.updated',
      before: null,
      after: { origin: 'email' },
    } as ActivityInput)
    expect(bare.summary).toBe('a corrigé une annonce reçue par e-mail')
  })

  it('une fusion de brouillons nomme les deux', () => {
    const line = describeActivity({
      action: 'draft.absorbed',
      before: null,
      after: {
        origin: 'exploration',
        absorbedTitle: '[Exemple] Appartement 3 pièces',
        keptTitle: '[Exemple] T3 Bacalan',
      },
    } as ActivityInput)
    expect(line.summary).toBe(
      'a fusionné une annonce trouvée par Claude « [Exemple] Appartement 3 pièces » dans le brouillon « [Exemple] T3 Bacalan » (même bien)'
    )
  })
})
