import { describe, expect, it } from 'vitest'
import type { FieldSource } from '@apart/contracts'
import {
  duplicateQuestionsText,
  mergeGroupPriceText,
  mergePriceDecision,
  mergePriceText,
  mergePricesDiffer,
  preferredPriceOwner,
} from '../src/index.js'
import type { MergePriceSide } from '../src/index.js'

/** Lot 36 (ADR 0054) : le prix de la fiche gardée se choisit et s'annonce. */
const side = (
  id: string,
  price: number,
  priceSource: FieldSource | null,
  linkPrice: number | null = price
): MergePriceSide => ({
  id,
  price,
  priceSource,
  links:
    linkPrice === null
      ? []
      : [
          {
            id: `lien-${id}`,
            portal: 'seloger',
            online: true,
            price: linkPrice,
            createdAt: '2026-12-01T10:00:00.000Z',
          } as MergePriceSide['links'][number],
        ],
})
const spaces = (text: string | null) => text?.replace(/\s/g, ' ')

describe('preferredPriceOwner', () => {
  it('retient le plus bas en ligne', () => {
    const sides = [side('b', 209, 'user'), side('a', 214, 'user')]
    expect(preferredPriceOwner(sides, 'a')).toBe('b')
    expect(preferredPriceOwner(sides, 'b')).toBe('b')
  })
  it('laisse un prix saisi que les liens n’affichent pas', () => {
    expect(
      preferredPriceOwner(
        [side('a', 200, 'user', 214), side('b', 190, 'ai')],
        'a'
      )
    ).toBe('a')
    expect(
      preferredPriceOwner(
        [side('a', 214, 'ai'), side('b', 220, 'user', null)],
        'a'
      )
    ).toBe('b')
  })
  it('garde celui de la gardée sans lien, sauf s’il n’a pas été lu', () => {
    const b = side('b', 190, null, null)
    expect(preferredPriceOwner([b, side('a', 214, null, null)], 'a')).toBe('a')
    expect(preferredPriceOwner([side('a', 0, null, null), b], 'a')).toBe('b')
    expect(preferredPriceOwner([side('a', 0, null, null)], 'a')).toBe('a')
  })
})

describe('mergePriceDecision', () => {
  const keep = side('a', 214, 'listing')
  const absorb = side('b', 209, 'listing')
  it('suit le choix du membre', () => {
    expect(mergePriceDecision(keep, absorb, true)).toMatchObject({
      kind: 'apply',
      from: 214,
      to: 209,
    })
    expect(mergePriceDecision(keep, absorb, false)).toEqual({ kind: 'none' })
    expect(mergePriceDecision(keep, side('b', 214, null), true)).toEqual({
      kind: 'none',
    })
    expect(mergePriceDecision(keep, side('b', 0, null, null), true)).toEqual({
      kind: 'none',
    })
  })
  it('sans choix : la règle, puis les liens réunis', () => {
    expect(mergePriceDecision(keep, absorb)).toMatchObject({ to: 209 })
    expect(mergePriceDecision(side('a', 230, 'user', 214), absorb)).toEqual({
      kind: 'none',
    })
    // L'autre fiche affiche encore 212 000 €, son lien est déjà à 209 000 €.
    expect(mergePriceDecision(keep, side('b', 212_000, null, 209_000))).toEqual(
      { kind: 'none' }
    )
    expect(
      mergePriceDecision(
        side('a', 214_000, 'listing'),
        side('b', 212_000, null, 209_000)
      )
    ).toMatchObject({ kind: 'apply', to: 209_000, linkId: 'lien-b' })
  })
})

describe('ce qui en est dit', () => {
  it('le prix retenu, gardé, ou rien', () => {
    expect(spaces(mergePriceText(214_000, 209_000, [209_000]))).toBe(
      'Prix retenu : 209 000 €, au lieu de 214 000 € sur la fiche gardée.'
    )
    expect(spaces(mergePriceText(214_000, 214_000, [209_000]))).toBe(
      'Prix gardé : 214 000 € (209 000 € sur l’autre fiche).'
    )
    expect(spaces(mergePriceText(214, 214, [209, 216, 214]))).toBe(
      'Prix gardé : 214 € (209 € et 216 € sur les autres fiches).'
    )
    expect(mergePriceText(214, 214, [214])).toBeNull()
  })
  it('une seule bannière par annonce', () => {
    expect(duplicateQuestionsText(['A', 'B', 'C'])).toBe(
      'Peut-être le même bien que 3 fiches'
    )
    expect(duplicateQuestionsText(['A'])).toBe(
      'Peut-être le même bien que « A »'
    )
    expect(duplicateQuestionsText([])).toContain('une autre fiche')
  })
  it('pour un groupe, selon la fiche choisie', () => {
    const sides = [side('a', 214, null), side('b', 209, null)]
    expect(mergePricesDiffer(sides)).toBe(true)
    expect(mergePricesDiffer([sides[0] as MergePriceSide])).toBe(false)
    expect(mergeGroupPriceText(sides, 'a', ['b'], 'b')).toContain('retenu')
    expect(mergeGroupPriceText(sides, 'a', ['b'], undefined)).toContain('gardé')
    expect(mergeGroupPriceText(sides, 'x', ['b'], 'b')).toBeNull()
  })
})
