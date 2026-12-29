/**
 * Lot 35, relecture (ADR 0053) : quand « même agence, même référence » est
 * certain, quand il faut demander, et ce qu'une page lue au même lien n'a pas
 * le droit d'écraser. Données fictives.
 */
import { describe, expect, it } from 'vitest'
import type { ListingCheckChange } from '@apart/contracts'
import {
  assessDuplicate,
  duplicatePrefilter,
  duplicateQuestionsPlan,
  duplicatesToAsk,
  heldCheckChanges,
  heldCheckObserved,
  isHeldCheck,
  pendingHeldCheck,
  isNetworkName,
  knownLineText,
  passesPrefilter,
  probeOfRow,
} from '../src/index.js'
import type { DuplicateRow } from '../src/index.js'

const AGENCY = '[Exemple] Agence du Parc'
const row = (over: Partial<DuplicateRow> = {}): DuplicateRow => ({
  id: 'cccccccc-0000-4000-8000-000000000001',
  title: '[Exemple] T3',
  status: 'to_visit',
  price: 600_000,
  surface: 80,
  rooms: 3,
  floor: 4,
  commune: 'Talence',
  url: null,
  addressRaw: null,
  addressNormalized: null,
  sellerName: AGENCY,
  sellerReference: 'P-12',
  ...over,
})
const judge = (a: Partial<DuplicateRow>, b: Partial<DuplicateRow> = {}) =>
  assessDuplicate(probeOfRow(row(a)), row(b), undefined)

describe('même agence, même référence', () => {
  it('certain sans contradiction, même après une baisse ou un arrondi', () => {
    expect(judge({ price: 570_000, surface: 81.4 }).certain).toBe(true)
    // Un seul écart de lecture (étage) n'enlève rien.
    expect(judge({ floor: 5 }).certain).toBe(true)
  })

  it.each([
    ['le réseau d’un côté', 'Laforêt', 'Laforêt Bègles'],
    ['le réseau des deux côtés', 'Orpi', 'Orpi'],
    ['un promoteur', 'Nexity', 'Nexity'],
  ])('%s : à confirmer, jamais certain', (_name, a, b) => {
    const result = judge({ sellerName: a }, { sellerName: b })
    expect(result.certain).toBe(false)
    expect(result.reasons.map(r => r.kind)).toContain(
      'same_reference_to_confirm'
    )
    expect(result.score).toBeGreaterThanOrEqual(0.7)
  })

  it('la même agence nommée d’un réseau reste identifiée', () => {
    expect(
      judge({ sellerName: 'Orpi Bègles' }, { sellerName: 'ORPI BEGLES' })
        .certain
    ).toBe(true)
  })

  it.each([
    ['une surface sans rapport', { surface: 42, price: 330_000, rooms: 2 }],
    ['une autre commune', { commune: 'Mérignac' }],
    ['deux écarts de structure', { surface: 75, floor: 2 }],
  ])('%s : une question, pas une certitude', (_name, over) => {
    const result = judge(over)
    expect(result.certain).toBe(false)
    expect(result.score).toBeGreaterThanOrEqual(0.5)
    expect(result.reasons[0]).toMatchObject({
      kind: 'same_reference_to_confirm',
    })
    expect(result.reasons[0]?.detail).toContain('mais')
  })

  it('se demande toujours, même quand les faits font baisser la note', () => {
    const { reasons, score, certain } = judge({ surface: 42, rooms: 2 })
    const candidate = {
      listingId: 'x',
      status: 'to_visit' as const,
      reasons,
      score,
      certain,
    }
    expect(score).toBeLessThan(0.7)
    expect(duplicatesToAsk([candidate])).toEqual([candidate])
    expect(
      duplicateQuestionsPlan({
        status: 'to_validate',
        candidates: [candidate],
        pending: [],
      }).ask
    ).toEqual(['x'])
  })

  it('reconnaît un réseau à son nom seul', () => {
    expect(
      ['Laforêt', 'Laforet Immobilier', 'Century 21', 'IAD France'].map(
        isNetworkName
      )
    ).toEqual([true, true, true, true])
    expect(isNetworkName('Laforêt Bègles')).toBe(false)
    expect(isNetworkName(null)).toBe(false)
  })
})

describe('le tri d’un lot, sur des lignes déjà lues', () => {
  const filter = duplicatePrefilter(
    probeOfRow(row({ url: 'https://exemple.fr/a/123456' }))
  )
  const far = { price: 100_000, surface: 20, sellerReference: null }

  it('garde ce qui est proche ou inconnu, écarte le reste', () => {
    expect(passesPrefilter(filter, row({ sellerReference: null }))).toBe(true)
    expect(
      passesPrefilter(filter, row({ ...far, price: 0, surface: null }))
    ).toBe(true)
    expect(passesPrefilter(filter, row(far))).toBe(false)
    expect(passesPrefilter(null, row(far))).toBe(true)
  })

  it('garde la même référence, d’une autre agence de la fiche aussi, et le même lien', () => {
    expect(
      passesPrefilter(filter, row({ ...far, sellerReference: 'P12' }))
    ).toBe(true)
    expect(
      passesPrefilter(
        filter,
        row({
          ...far,
          otherSellers: [{ sellerName: 'Autre', sellerReference: 'P-12' }],
        } as Partial<DuplicateRow>)
      )
    ).toBe(true)
    expect(
      passesPrefilter(
        filter,
        row({ ...far, links: ['https://exemple.fr/a/123456'] })
      )
    ).toBe(true)
  })
})

describe('une page qui contredit la fiche au même lien', () => {
  const change = (
    field: ListingCheckChange['field'],
    before: number | string | null,
    after: number | string,
    disposition: ListingCheckChange['disposition'] = 'applied'
  ): ListingCheckChange => ({
    field,
    label: field,
    before,
    after,
    disposition,
    text: `${field} ${before} → ${after}`,
  })

  it('une baisse, une correction ou un premier prix s’appliquent', () => {
    expect(heldCheckChanges([change('price', 400_000, 340_000)])).toBeNull()
    expect(heldCheckChanges([change('surface', 60, 62)])).toBeNull()
    expect(heldCheckChanges([change('rooms', 3, 4)])).toBeNull()
    expect(heldCheckChanges([change('price', 0, 340_000)])).toBeNull()
    expect(heldCheckChanges([change('price', null, 340_000)])).toBeNull()
    expect(heldCheckChanges([change('dpeClass', 'D', 'C')])).toBeNull()
  })

  it.each([
    ['prix', [change('linkPrice', 400_000, 150_000)]],
    ['surface', [change('surface', 100, 41)]],
    ['pièces', [change('rooms', 2, 4)]],
    ['pièces et surface', [change('rooms', 3, 4), change('surface', 60, 65)]],
  ])('%s : rien ne s’applique, tout est proposé', (_name, changes) => {
    const held = heldCheckChanges([
      ...changes,
      change('publishedAt', null, '2026-01-01', 'noted'),
    ])
    expect(held?.summary).toContain('À confirmer')
    expect(held?.changes.map(c => c.disposition)).toEqual([
      ...changes.map(() => 'proposed'),
      'noted',
    ])
    const check = { outcome: 'unchanged' as const, changes: held!.changes }
    expect(isHeldCheck(check)).toBe(true)
    expect(isHeldCheck({ ...check, outcome: 'changed' })).toBe(false)
    expect(isHeldCheck({ outcome: 'unchanged', changes })).toBe(false)
    // Une lecture d'un autre portail ne répond pas à la place du membre.
    const pap = { ...check, link: { id: 'pap' } }
    const same = { outcome: 'unchanged' as const, changes: [] }
    expect(pendingHeldCheck([{ ...same, link: { id: 'lbc' } }, pap])).toBe(pap)
    expect(pendingHeldCheck([{ ...same, link: { id: 'pap' } }, pap])).toBeNull()
    expect(
      knownLineText({
        ...check,
        summary: held!.summary,
        problem: null,
        checkId: null,
      })
    ).toMatch(/^Même lien\. À confirmer/)
  })

  it('confirmer reprend les valeurs lues, le prix du lien à défaut', () => {
    expect(
      heldCheckObserved([
        change('linkPrice', 400_000, 150_000, 'proposed'),
        change('surface', 100, 41, 'proposed'),
        change('description', 'a', 'b', 'proposed'),
      ])
    ).toEqual({ online: true, price: 150_000, surface: 41 })
  })
})
