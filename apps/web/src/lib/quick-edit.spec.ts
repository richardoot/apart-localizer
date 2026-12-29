/** Lot 37 (ADR 0055) : la saisie rapide du tri. Données fictives. */
import { describe, expect, it } from 'vitest'
import { fakeEvaluated } from '@/test/fixtures'
import { quickChanges, quickDraft, quickPatch, quickValue } from './quick-edit'
import type { QuickFieldKey } from './quick-edit'

const listing = {
  ...fakeEvaluated().listing,
  annualCharges: null,
  propertyTax: 900,
  floor: 2,
  floorLabel: '2e sur 5',
  elevator: null,
}

function patchOf(
  values: Partial<Record<QuickFieldKey, string>>,
  period: 'year' | 'quarter' | 'month' = 'year'
) {
  const before = quickDraft(listing, Object.keys(values) as QuickFieldKey[])
  return quickPatch(listing, before, {
    values: { ...before.values, ...values },
    period,
  })
}

describe('la saisie rapide', () => {
  it('lit la fiche : vide pour ce qui manque, un prix à zéro n’en est pas un', () => {
    expect(quickDraft(listing, ['annualCharges', 'propertyTax'])).toEqual({
      values: { annualCharges: '', propertyTax: '900' },
      period: 'year',
    })
    expect(quickValue({ ...listing, price: 0 }, 'price')).toBeNull()
  })

  it('n’envoie que ce qui a changé', () => {
    expect(patchOf({ propertyTax: '1 200', annualCharges: '' })).toEqual({
      patch: { propertyTax: 1200 },
      errors: {},
    })
    expect(patchOf({ propertyTax: '900' })).toEqual({ patch: null, errors: {} })
    expect(patchOf({ elevator: 'false', dpeClass: 'C' }).patch).toEqual({
      elevator: false,
      dpeClass: 'C',
    })
  })

  it('des charges au mois ou au trimestre deviennent annuelles', () => {
    expect(patchOf({ annualCharges: '120' }, 'month').patch).toEqual({
      annualCharges: 1440,
    })
    expect(patchOf({ annualCharges: '360' }, 'quarter').patch).toEqual({
      annualCharges: 1440,
    })
  })

  it('la période seule ne change rien sans montant', () => {
    const before = quickDraft(listing, ['annualCharges'])
    expect(quickChanges(before, { ...before, period: 'month' })).toEqual([])
  })

  it('un étage corrigé efface le texte lu sur la page', () => {
    expect(patchOf({ floor: '3' }).patch).toEqual({
      floor: 3,
      floorLabel: null,
    })
  })

  it('une adresse part avec toute la localisation : la commune et le point restent', () => {
    const { patch } = patchOf({ addressRaw: '12 rue Fictive' })
    expect(patch?.location).toEqual({
      addressRaw: '12 rue Fictive',
      commune: listing.location.commune,
      district: listing.location.district,
      point: listing.location.point,
      precision: listing.location.point ? listing.location.precision : null,
    })
  })

  it('refuse l’illisible, l’impossible et un prix vidé, sans rien envoyer', () => {
    expect(patchOf({ propertyTax: 'douze' })).toMatchObject({
      patch: null,
      errors: { propertyTax: expect.any(String) },
    })
    expect(patchOf({ propertyTax: '-5' })).toMatchObject({
      patch: null,
      errors: { propertyTax: expect.any(String) },
    })
    expect(patchOf({ price: '' }).errors.price).toContain('Le prix')
    expect(patchOf({ outdoor: 'x'.repeat(5000) }).errors.outdoor).toBe(
      'Ce texte est trop long.'
    )
  })
})
