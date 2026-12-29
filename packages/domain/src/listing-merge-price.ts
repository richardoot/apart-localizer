import type { DuplicateSide, FieldSource } from '@apart/contracts'
import { formatEuros } from './format.js'
import { fichePriceDecision, lowestOnlinePrice } from './listing-links.js'
import type { FichePriceDecision } from './listing-links.js'

/**
 * Lot 36 (ADR 0054) : le prix de la fiche gardée à la fusion. Il se choisit
 * et s'annonce comme les autres valeurs : un prix saisi par un membre, qui
 * n'est pas celui de ses liens (lot 18), ne cède qu'à un choix.
 */

export type MergePriceSide = Pick<
  DuplicateSide,
  'id' | 'price' | 'priceSource'
> & { links: Parameters<typeof lowestOnlinePrice>[0] }

/** Un prix saisi à la main, que ses propres liens n'affichent pas. */
const isTyped = (side: MergePriceSide): boolean =>
  side.priceSource === 'user' &&
  lowestOnlinePrice(side.links)?.price !== side.price

/**
 * La fiche dont le prix est retenu d'office : le prix saisi par un membre
 * (celui de la gardée d'abord), sinon celui qui est le plus bas en ligne,
 * sinon celui de la gardée. Un prix de 0 n'a pas été lu.
 */
export function preferredPriceOwner(
  sides: readonly MergePriceSide[],
  keepId: string
): string {
  const known = [...sides]
    .sort((a, b) => Number(b.id === keepId) - Number(a.id === keepId))
    .filter(side => side.price > 0)
  const lowest = lowestOnlinePrice(known.flatMap(side => [...side.links]))
  const owner =
    known.find(isTyped) ??
    known.find(side => side.price === lowest?.price) ??
    known[0]
  return owner?.id ?? keepId
}

/** Vrai si les fiches réunies n'affichent pas toutes le même prix. */
export function mergePricesDiffer(sides: readonly MergePriceSide[]): boolean {
  return new Set(sides.map(side => side.price)).size > 1
}

/**
 * Ce que devient le prix de la gardée. `take` : le choix du membre (prendre
 * celui de l'absorbée, ou garder le sien) ; sans choix, la règle ci-dessus,
 * puis le plus bas des liens réunis si ce prix les suivait.
 */
export function mergePriceDecision(
  keep: MergePriceSide,
  absorb: MergePriceSide,
  take?: boolean
): FichePriceDecision {
  const taken = take ?? preferredPriceOwner([keep, absorb], keep.id) !== keep.id
  if (taken) {
    return absorb.price === keep.price || absorb.price === 0
      ? { kind: 'none' }
      : {
          kind: 'apply',
          from: keep.price,
          to: absorb.price,
          portal: null,
          linkId: null,
        }
  }
  if (take === false || isTyped(keep)) return { kind: 'none' }
  return fichePriceDecision({
    fichePrice: keep.price,
    priceSource: keep.priceSource as FieldSource | null,
    before: keep.links,
    after: [...keep.links, ...absorb.links],
  })
}

/** « Prix retenu : 209 000 €, au lieu de 214 000 € » ; null si rien ne diffère. */
export function mergePriceText(
  kept: number,
  retained: number,
  others: readonly number[]
): string | null {
  if (retained !== kept) {
    return `Prix retenu : ${formatEuros(retained)}, au lieu de ${formatEuros(kept)} sur la fiche gardée.`
  }
  const different = [...new Set(others)].filter(price => price !== kept)
  if (different.length === 0) return null
  return `Prix gardé : ${formatEuros(kept)} (${different.map(formatEuros).join(' et ')} sur ${different.length > 1 ? 'les autres fiches' : 'l’autre fiche'}).`
}

/** La même phrase pour un groupe, selon la fiche dont le prix est retenu. */
export function mergeGroupPriceText(
  sides: readonly MergePriceSide[],
  keepId: string,
  absorbedIds: readonly string[],
  ownerId: string | undefined
): string | null {
  const keep = sides.find(side => side.id === keepId)
  if (!keep) return null
  const owner = sides.find(side => side.id === ownerId) ?? keep
  return mergePriceText(
    keep.price,
    owner.price,
    sides.filter(s => absorbedIds.includes(s.id)).map(s => s.price)
  )
}
