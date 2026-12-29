/**
 * Lot 35 (ADR 0053) : précision et rappel de la détection des doublons sur le
 * corpus synthétique, avant et après. Les chiffres sont verrouillés : un poids
 * changé qui fait perdre un doublon ou accuse un voisin casse ce test.
 */
import { describe, expect, it } from 'vitest'
import { DUPLICATE_SCORES } from '@apart/contracts'
import { assessDuplicate, probeFactsOf } from '../src/index.js'
import type { DuplicateRow } from '../src/index.js'
import { DUPLICATE_CORPUS } from './fixtures/duplicate-corpus.js'
import type { CorpusPair, CorpusSide } from './fixtures/duplicate-corpus.js'
import { legacyAssessDuplicate } from './fixtures/legacy-same-listing.js'

const rowOf = (side: CorpusSide): DuplicateRow => ({
  id: 'cccccccc-0000-4000-8000-000000000001',
  title: '[Exemple]',
  status: 'to_study',
  price: 0,
  surface: null,
  commune: null,
  url: null,
  addressRaw: null,
  addressNormalized: null,
  ...side,
})

const probeOf = (side: CorpusSide) => {
  const {
    addressRaw,
    addressNormalized: _n,
    sellerReference,
    locationPrecision,
    ...rest
  } = side
  return probeFactsOf({
    ...rest,
    address: addressRaw,
    reference: sellerReference,
    precision: locationPrecision,
    portalPhotos: side.portalPhotos ? [...side.portalPhotos] : undefined,
    previousPrices: side.previousPrices ? [...side.previousPrices] : undefined,
  })
}

const scoreOf = (pair: CorpusPair, swapped = false): number => {
  const [a, b] = swapped ? [pair.b, pair.a] : [pair.a, pair.b]
  return assessDuplicate(probeOf(a), rowOf(b), pair.distance, pair.zoneGap)
    .score
}

const legacyScoreOf = (pair: CorpusPair): number =>
  Math.max(
    0,
    ...legacyAssessDuplicate(
      probeOf(pair.a) as Parameters<typeof legacyAssessDuplicate>[0],
      rowOf(pair.b),
      pair.distance,
      pair.zoneGap
    ).reasons.map(r => r.score)
  )

/** Précision et rappel, en pour cent, d'une règle à un seuil. */
function measure(score: (pair: CorpusPair) => number, threshold: number) {
  const found = DUPLICATE_CORPUS.filter(p => score(p) >= threshold)
  const right = found.filter(p => p.same).length
  const all = DUPLICATE_CORPUS.filter(p => p.same).length
  return {
    precision: Math.round((100 * right) / found.length),
    recall: Math.round((100 * right) / all),
    wrong: found.filter(p => !p.same).map(p => p.name),
    missed: DUPLICATE_CORPUS.filter(p => p.same && !found.includes(p)).map(
      p => p.name
    ),
  }
}

describe('corpus des doublons', () => {
  it('compte assez de paires des deux côtés, toutes nommées', () => {
    const same = DUPLICATE_CORPUS.filter(p => p.same).length
    expect(same).toBeGreaterThanOrEqual(25)
    expect(DUPLICATE_CORPUS.length - same).toBeGreaterThanOrEqual(25)
    expect(new Set(DUPLICATE_CORPUS.map(p => p.name)).size).toBe(
      DUPLICATE_CORPUS.length
    )
  })

  it('avant (ADR 0041) : un doublon sur deux perdu, un signalement sur trois à tort', () => {
    const { precision, recall } = measure(
      legacyScoreOf,
      DUPLICATE_SCORES.blocking
    )
    expect({ precision, recall }).toEqual({ precision: 67, recall: 41 })
  })

  it('la question posée (0,7) : aucun voisin accusé, presque tous les doublons trouvés', () => {
    expect(measure(scoreOf, DUPLICATE_SCORES.blocking)).toEqual({
      precision: 100,
      recall: 93,
      wrong: [],
      // Rien ne les distingue de deux T3 voisins : signal, ou rien.
      missed: [
        'deux portails, presque rien de connu, chiffres ronds',
        'prix et surface à 2 % près, rien d’autre',
      ],
    })
  })

  it('le signal (0,5) : plus large, encore précis', () => {
    expect(measure(scoreOf, DUPLICATE_SCORES.minimum)).toEqual({
      precision: 80,
      recall: 97,
      wrong: [
        'même surface ronde, prix à 3 %',
        'même surface ronde, prix à 0,5 %, mêmes pièces et DPE',
        'même prix rond et mêmes pièces, surface à 2 %',
        'jumeaux du même immeuble, étages voisins, même agence, textes communs',
        'programme neuf vendu par deux agences, deux lots',
        // Une référence partagée se demande toujours, elle ne rattache plus.
        'réseau nommé seul et l’une de ses agences, même référence, autre bien',
        'programme neuf, une seule référence pour tous les lots',
      ],
      missed: ['prix et surface à 2 % près, rien d’autre'],
    })
  })

  it.each(DUPLICATE_CORPUS.map(pair => [pair.name, pair] as const))(
    '%s : le même jugement dans les deux sens',
    (_name, pair) => {
      expect(scoreOf(pair, true)).toBeCloseTo(scoreOf(pair), 5)
    }
  )

  it('un doublon certain ne vient que du lien, ou de l’agence et de la référence', () => {
    const certain = DUPLICATE_CORPUS.filter(p => scoreOf(p) === 1)
    expect(certain.map(p => p.name)).toEqual([
      'même agence, même référence, autre portail',
      'même annonce, le même lien, prix baissé de 13 %',
    ])
  })
})
