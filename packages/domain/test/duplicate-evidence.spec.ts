/**
 * Lot 35 (ADR 0053) : les faits qui pèsent dans un doublon, un par un, et la
 * comparaison des descriptions et des photos. Données fictives.
 */
import { describe, expect, it } from 'vitest'
import {
  assessDuplicate,
  descriptiveSentences,
  duplicateEvidence,
  duplicateFactsOfInput,
  duplicateScore,
  fingerprintSimilarity,
  photoIdentity,
  sharedPhotos,
  textFingerprint,
} from '../src/index.js'
import type { DuplicateRow, ProbeFacts } from '../src/index.js'
import { ListingInputSchema } from '@apart/contracts'

const row = (over: Partial<DuplicateRow> = {}): DuplicateRow => ({
  id: 'dddddddd-0000-4000-8000-000000000001',
  title: '[Exemple] T3',
  status: 'to_study',
  price: 0,
  surface: null,
  commune: null,
  url: null,
  addressRaw: null,
  addressNormalized: null,
  ...over,
})

const fact = (
  probe: ProbeFacts,
  over: Partial<DuplicateRow>,
  kind: string,
  distance?: number
) => {
  const found = duplicateEvidence(probe, row(over), distance).facts.find(
    f => f.kind === kind
  )
  return found ? [found.points, found.text.replace(/\s/g, ' ')] : null
}

const TEXTE =
  'Séjour traversant de 24 m² avec loggia au sud, cuisine séparée carrelée, deux chambres sur cour, cellier et cave voûtée au sous-sol.'

describe('descriptions', () => {
  it('retire les formules d’agence avant de comparer', () => {
    expect(
      descriptiveSentences(
        `${TEXTE} Honoraires à la charge du vendeur. Une visite s’impose ! Informations sur les risques : georisques.gouv.fr`
      )
    ).toHaveLength(1)
    expect(descriptiveSentences(null)).toEqual([])
  })

  it('un texte coupé par un portail reste reconnu ; un texte trop court ne dit rien', () => {
    const full = textFingerprint(
      `${TEXTE} Immeuble en pierre de trois étages, gardien, local à vélos fermé.`
    )
    expect(fingerprintSimilarity(textFingerprint(TEXTE), full)).toBe(1)
    expect(
      fingerprintSimilarity(full, textFingerprint('Bel appartement'))
    ).toBe(null)
  })

  it('le même texte pèse moins au sein de la même agence', () => {
    const points = (probe: ProbeFacts, over: Partial<DuplicateRow>) =>
      duplicateEvidence(
        { description: TEXTE, ...probe },
        row({ description: TEXTE, ...over })
      ).facts.find(f => f.kind === 'description')
    expect(points({}, {})).toMatchObject({ points: 4.5, proof: true })
    const same = points(
      { sellerName: '[Exemple] Lune' },
      { sellerName: '[Exemple] Lune' }
    )
    expect(same?.points).toBeCloseTo(2.7)
    expect(same?.proof).toBeUndefined()
    const other = points(
      { sellerName: '[Exemple] Lune', reference: 'AAA1' },
      { sellerName: '[Exemple] Lune', sellerReference: 'BBB2' }
    )
    expect(other?.points).toBeCloseTo(1.35)
  })

  it('ressemblances partielles : de moins en moins de poids', () => {
    const part = (shared: number) => {
      const words = (prefix: string, from: number, count: number) =>
        Array.from({ length: count }, (_, i) => `${prefix}${from + i}`)
      const a = [...words('mot', 0, shared), ...words('un', 0, 40 - shared)]
      const b = [...words('mot', 0, shared), ...words('deux', 0, 40 - shared)]
      return fact(
        { description: a.join(' ') },
        { description: b.join(' ') },
        'description'
      )?.[0]
    }
    expect(part(20)).toBe(3)
    expect(part(12)).toBe(1.5)
    expect(part(4)).toBeUndefined()
  })
})

describe('photos', () => {
  const name = '0123456789abcdef0123456789abcdef01234567'
  it('la même image se reconnaît à son empreinte, à toute taille', () => {
    expect(photoIdentity(`https://a.invalid/ad/${name}.jpg?rule=large`)).toBe(
      photoIdentity(`https://a.invalid/thumb/${name}.jpg?rule=small`)
    )
    expect(
      photoIdentity(
        'https://b.invalid/6/11111111-2222-4333-8444-555555555555.jpg'
      )
    ).toBe('11111111-2222-4333-8444-555555555555')
  })

  it('Bien’ici recopie le lien de l’agence', () => {
    expect(
      photoIdentity(
        'https://file.bienici.com/photo/exemple-1-990_cdn.exemple.invalid_biens_990_2.jpg'
      )
    ).toBe(photoIdentity('https://cdn.exemple.invalid/biens/990/2.jpg?v=3'))
    expect(photoIdentity('https://file.bienici.com/photo/seule.jpg')).toBe(
      'file.bienici.com/photo/seule.jpg'
    )
  })

  it('compte les photos communes, sans doublon ni lien illisible', () => {
    const url = 'https://a.invalid/1.jpg'
    expect(photoIdentity('pas un lien')).toBeNull()
    expect(sharedPhotos([url, url, 'x'], [url, 'x'])).toBe(1)
    expect(sharedPhotos([], [url])).toBe(0)
    expect(sharedPhotos(null, undefined)).toBe(0)
    expect(
      fact({ portalPhotos: [url] }, { portalPhotos: [url] }, 'photos')
    ).toEqual([2, '1 photo commune'])
  })
})

describe('le poids des faits', () => {
  it('un prix exact distingue plus qu’un prix rond', () => {
    const same = (price: number) => fact({ price }, { price }, 'price')?.[0]
    expect([same(234_567), same(234_500), same(234_000)]).toEqual([
      3.2, 2.4, 1.8,
    ])
  })

  it('un autre prix s’explique par l’historique ou les honoraires', () => {
    expect(
      fact(
        { price: 200_000 },
        { price: 180_000, previousPrices: [200_000] },
        'price'
      )
    ).toEqual([
      1.8,
      '180 000 € contre 200 000 € : un prix déjà affiché pour ce bien',
    ])
    expect(
      fact({ price: 210_000, feesAmount: 10_000 }, { price: 200_000 }, 'price')
    ).toEqual([
      1.8,
      '200 000 € contre 210 000 € : le même prix hors honoraires',
    ])
    expect(
      fact(
        { price: 210_000, feesPercent: 0.05 },
        { price: 208_000, feesPercent: 0.04 },
        'price'
      )?.[0]
    ).toBe(1.8)
    // Sans explication : de plus en plus lourd.
    expect(
      [199_000, 193_000, 180_000, 160_000, 140_000].map(
        price => fact({ price: 200_000 }, { price }, 'price')?.[0]
      )
    ).toEqual([0.8, 0.3, -1, -2.5, -4])
  })

  it('surface : exacte, arrondie, proche, au sol, éloignée', () => {
    const points = (a: number, b: number, total?: number) =>
      fact(
        { surface: a, ...(total ? { surfaceTotal: total } : {}) },
        { surface: b },
        'surface'
      )?.[0]
    expect(points(61.37, 61.37)).toBe(2.8)
    expect(points(61, 61)).toBe(1.5)
    expect(points(61.37, 61)).toBe(1.3)
    expect(points(60.6, 60.4)).toBe(0.9)
    expect(points(74, 75.8)).toBe(0.4)
    expect(points(61, 63.9)).toBe(-0.5)
    expect(points(61, 67)).toBe(-2)
    expect(points(61, 80)).toBe(-4.5)
    expect(points(61, 72, 72)).toBe(1)
  })

  it('étages, immeuble, lots, charges, taxe foncière', () => {
    expect(fact({ floor: 6 }, { floor: 6 }, 'floor')?.[0]).toBe(1.2)
    expect(fact({ floor: 0 }, { floor: 1 }, 'floor')?.[0]).toBe(-0.8)
    expect(fact({ floor: 2 }, { floor: 3 }, 'floor')?.[0]).toBe(-2.2)
    expect(fact({ rooms: 5 }, { rooms: 5 }, 'rooms')?.[0]).toBe(0.7)
    expect(
      fact({ floorsTotal: 1 }, { floorsTotal: 1 }, 'floors_total')
    ).toEqual([0.3, 'Même immeuble de 1 étage'])
    expect(
      fact({ floorsTotal: 8 }, { floorsTotal: 8 }, 'floors_total')?.[0]
    ).toBe(0.6)
    expect(fact({ floorsTotal: 4 }, { floorsTotal: 5 }, 'floors_total')).toBe(
      null
    )
    expect(
      fact({ floorsTotal: 4 }, { floorsTotal: 9 }, 'floors_total')
    ).toEqual([-1.2, 'Immeuble de 9 étages, pas de 4'])
    expect(fact({ lotsCount: 5 }, { lotsCount: 5 }, 'lots')?.[0]).toBe(0.6)
    expect(fact({ lotsCount: 50 }, { lotsCount: 54 }, 'lots')).toBeNull()
    expect(
      fact({ propertyTax: 1_135 }, { propertyTax: 1_135 }, 'property_tax')?.[0]
    ).toBe(2)
    expect(
      fact({ annualCharges: 1_000 }, { annualCharges: 1_300 }, 'charges')
    ).toBeNull()
    expect(
      fact({ constructionYear: 1970 }, { constructionYear: 1971 }, 'year')
    ).toEqual([0.2, 'Construit en 1971 ou 1970'])
  })

  it('le diagnostic : numéro, date, consommation', () => {
    expect(
      fact(
        { dpeNumber: '2533E0000001X' },
        { dpeNumber: '2533e0000001x' },
        'dpe_measure'
      )?.[0]
    ).toBe(6)
    expect(
      fact(
        { dpeDate: '2025-03-14' },
        { dpeDate: '2025-03-14T00:00:00.000Z' },
        'dpe_measure'
      )
    ).toEqual([2, 'Même diagnostic DPE du 14/03/2025'])
    expect(
      fact({ dpeConsumption: 191 }, { dpeConsumption: 191.2 }, 'dpe_measure')
    ).toEqual([1.2, 'Même diagnostic DPE à 191 kWh/m²'])
  })

  it('l’adresse : même numéro, même rue, autre numéro', () => {
    const at = (address: string, addressRaw: string, distance?: number) =>
      fact({ address }, { addressRaw }, 'same_address', distance)?.[0]
    expect(at('12 rue de l’Exemple', '12 r. de l’Exemple')).toBe(3.2)
    expect(at('rue de l’Exemple', '12 rue de l’Exemple')).toBe(1.2)
    expect(at('12 rue de l’Exemple', '48 rue de l’Exemple')).toBe(-2.5)
    expect(at('12 rue de l’Exemple', '7 place du Modèle')).toBe(-2.5)
    expect(at('rue de l’Exemple', 'place du Modèle')).toBeUndefined()
    // La même adresse et le voisinage disent la même chose, une fois.
    expect(
      fact(
        { address: '12 rue de l’Exemple' },
        { addressRaw: '12 rue de l’Exemple' },
        'distance',
        3
      )?.[0]
    ).toBe(0)
  })

  it('une référence longue citée dans le texte de l’autre, jamais un nombre banal', () => {
    const cited = (reference: string, description: string) =>
      duplicateEvidence({ reference }, row({ description })).reasons.map(
        r => r.kind
      )
    expect(cited('PRC-20417', 'Balcon. Réf : PRC 20417.')).toEqual([
      'reference_cited',
    ])
    expect(cited('33400', 'Talence 33400')).toEqual([])
    expect(cited('ABCDE', 'le quartier abcde')).toEqual([])
    expect(
      duplicateEvidence(
        { description: 'Mandat PRC20417' },
        row({ otherSellers: [{ sellerReference: 'PRC-20417' }] })
      ).reasons.map(r => r.kind)
    ).toEqual(['reference_cited'])
  })
})

describe('le verdict', () => {
  const t3 = {
    price: 234_567,
    surface: 63.2,
    commune: 'Talence',
    floor: 2,
  }
  it('sans motif nommé, dit les faits qui concordent', () => {
    const { reasons } = assessDuplicate(
      { ...t3, price: 215_000, annualCharges: 1_234, rooms: 3 },
      row({ ...t3, annualCharges: 1_234, rooms: 3 }),
      undefined
    )
    expect(reasons.map(r => r.kind)).toEqual(['same_facts'])
    expect(reasons[0]?.detail).toContain('Même surface (63,2 m²)')
  })

  it('une contradiction forte écarte ; une preuve la ramène à un signal ; deux, jamais', () => {
    const photos = ['https://a.invalid/1.jpg', 'https://a.invalid/2.jpg']
    const score = (probe: ProbeFacts, over: Partial<DuplicateRow> = {}) =>
      assessDuplicate({ ...t3, ...probe }, row({ ...t3, ...over }), undefined)
    expect(score({ floor: 5 }).reasons).toEqual([])
    const contested = score(
      { floor: 5, portalPhotos: photos },
      { portalPhotos: photos }
    )
    expect(contested.score).toBe(0.69)
    expect(contested.differences[0]).toBe('Au 2e étage, pas au 5e étage')
    expect(
      score(
        { floor: 5, rooms: 5, portalPhotos: photos },
        { rooms: 3, portalPhotos: photos }
      ).score
    ).toBeLessThan(0.5)
    expect(duplicateScore({ facts: [], reasons: [] })).toBe(0)
  })

  it('une annonce à créer se compare avec les mêmes faits qu’une fiche', () => {
    const input = ListingInputSchema.parse({
      title: '[Exemple] T3',
      price: 234_567,
      surface: 63.2,
      location: { commune: 'Talence' },
      dpeDate: '2025-03-14',
    })
    expect(duplicateFactsOfInput(input)).toMatchObject({
      price: 234_567,
      surface: 63.2,
      commune: 'Talence',
    })
  })
})
