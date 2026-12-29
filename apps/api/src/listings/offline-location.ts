import { NEIGHBOURHOOD_TERRITORY } from '@apart/contracts'
import type {
  ListingInput,
  ListingPlacement,
  LocationPrecision,
  Point,
} from '@apart/contracts'
import type { GeoService, ListingAreaRef } from '../geo/geo.service'
import { listingAreaRef, metropoleInseeOf } from '../opendata/placement.service'

/**
 * La zone et, faute de repère, un repère hors ligne d'une fiche lue sur un
 * portail ou dans une alerte : le placement enregistré donne la zone ; une
 * fiche sans repère dont la commune est dans la métropole prend le point
 * intérieur et le contour de sa commune (sans géocodeur).
 */
export async function offlineLocation(
  geo: Pick<GeoService, 'communeInteriorPoint'>,
  listing: ListingInput,
  placement: ListingPlacement | null
): Promise<{ listing: ListingInput; area: ListingAreaRef | null }> {
  const location = listing.location
  if (location.point) {
    return {
      listing,
      area: listingAreaRef({
        precision: location.precision,
        inseeCode: location.inseeCode,
        placement,
      }),
    }
  }
  const inseeCode = location.inseeCode ?? metropoleInseeOf(location.commune)
  if (!inseeCode) return { listing, area: null }
  const point: Point | null = await geo
    .communeInteriorPoint(NEIGHBOURHOOD_TERRITORY, inseeCode)
    .catch(() => null)
  if (!point) return { listing, area: null }
  const precision: LocationPrecision = 'commune'
  return {
    listing: { ...listing, location: { ...location, point, precision } },
    area: { kind: 'commune', territory: NEIGHBOURHOOD_TERRITORY, inseeCode },
  }
}
