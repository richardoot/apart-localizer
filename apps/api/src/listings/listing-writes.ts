import {
  DEFAULT_TASKS,
  missingListingFields,
  taskFieldForLabel,
} from '@apart/contracts'
import type {
  ActivityChannel,
  DuplicateCandidate,
  FieldProvenanceMap,
  FieldSource,
  ListingInput,
  ListingLinkOrigin,
  ListingPlacement,
  RenovationInput,
  RentalPlanInput,
} from '@apart/contracts'
import {
  duplicatePairOf,
  linkKey,
  normalizeSeller,
  portalOfListingSource,
} from '@apart/domain'
import { Prisma } from '../generated/prisma'
import { assertLinkFree, syncPrimaryLink } from './link-writes'
import type { Tx } from './link-writes'
import { missingFieldTaskLabels } from './missing-field-tasks'

/**
 * Les écritures d'une ligne d'annonce, partagées par la création (formulaire,
 * connecteur), les annonces à valider qu'une exploration ou une alerte
 * enregistre, et la conversion des brouillons d'avant le lot 34 (ADR 0052) :
 * une seule façon de passer d'une fiche (`ListingInput`) à une annonce avec
 * son lien, son vendeur, son historique de prix et ses questions de doublon.
 * Fonctions sans état, dans la transaction de l'appelant.
 */

export const dec = (value: number | null | undefined): Prisma.Decimal | null =>
  value == null ? null : new Prisma.Decimal(value)

/** Le placement en colonne JSON (null : colonne vide). */
export function placementJson(
  placement: ListingPlacement | null
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return placement
    ? (placement as unknown as Prisma.InputJsonValue)
    : Prisma.DbNull
}

/** Ce que le journal garde d'un placement : méthode, précision, zone retenue. */
export function placementDigest(placement: ListingPlacement | null): {
  method: string
  precision: string
  area: string | null
  toVerify: boolean
} | null {
  return placement
    ? {
        method: placement.method,
        precision: placement.precision,
        area: placement.area?.name ?? null,
        toVerify: placement.toVerify,
      }
    : null
}

export type ScalarInput = Omit<
  Partial<ListingInput>,
  'renovation' | 'rentalPlan' | 'location' | 'fieldSources'
> & {
  fieldSources?: ListingInput['fieldSources']
  location?: ListingInput['location']
}

/**
 * Les colonnes scalaires d'une annonce à partir du contrat. Des valeurs
 * simples (pas de `{ set }`), donc acceptées telles quelles par `create`
 * comme par `update`.
 */
export type ScalarData = Partial<Prisma.ListingUncheckedCreateInput>

export function scalarData(input: ScalarInput): ScalarData {
  const data: ScalarData = {}
  const set = <K extends keyof ScalarData>(
    key: K,
    value: ScalarData[K] | undefined
  ): void => {
    if (value !== undefined) data[key] = value
  }
  set('source', input.source)
  set('sourceLabel', input.sourceLabel)
  set('url', input.url)
  set('externalId', input.externalId)
  set('title', input.title)
  set(
    'publishedAt',
    input.publishedAt === undefined ? undefined : toDate(input.publishedAt)
  )
  set(
    'sourceUpdatedAt',
    input.sourceUpdatedAt === undefined
      ? undefined
      : toDate(input.sourceUpdatedAt)
  )
  set('description', input.description)
  // Lot 32 : les liens des photos du portail (jamais téléchargées).
  set(
    'portalPhotos',
    input.portalPhotos === undefined
      ? undefined
      : (input.portalPhotos as Prisma.InputJsonValue)
  )
  set('notes', input.notes)
  set('sourceText', input.sourceText)
  set(
    'price',
    input.price === undefined ? undefined : new Prisma.Decimal(input.price)
  )
  set(
    'feesAmount',
    input.feesAmount === undefined ? undefined : dec(input.feesAmount)
  )
  set('feesPercent', input.feesPercent)
  set('feesPayer', input.feesPayer)
  set('surface', input.surface === undefined ? undefined : dec(input.surface))
  set(
    'surfaceTotal',
    input.surfaceTotal === undefined ? undefined : dec(input.surfaceTotal)
  )
  set('rooms', input.rooms)
  set('bedrooms', input.bedrooms)
  set('floor', input.floor)
  set('floorsTotal', input.floorsTotal)
  set('floorLabel', input.floorLabel)
  set('elevator', input.elevator)
  set('constructionYear', input.constructionYear)
  set('constructionPeriod', input.constructionPeriod)
  set('dpeClass', input.dpeClass)
  set('dpeConsumption', input.dpeConsumption)
  set('gesClass', input.gesClass)
  set(
    'dpeDate',
    input.dpeDate === undefined ? undefined : toDate(input.dpeDate)
  )
  set('heatingType', input.heatingType)
  set('heatingCollective', input.heatingCollective)
  set('outdoor', input.outdoor)
  set('parking', input.parking)
  set('cellar', input.cellar)
  set('orientation', input.orientation)
  set('condition', input.condition)
  set(
    'annualCharges',
    input.annualCharges === undefined ? undefined : dec(input.annualCharges)
  )
  set(
    'nonRecoverableChargesMonthly',
    input.nonRecoverableChargesMonthly === undefined
      ? undefined
      : dec(input.nonRecoverableChargesMonthly)
  )
  set('lotsCount', input.lotsCount)
  set('proceedings', input.proceedings)
  set('votedWorks', input.votedWorks)
  set('syndic', input.syndic)
  set(
    'propertyTax',
    input.propertyTax === undefined ? undefined : dec(input.propertyTax)
  )
  set(
    'furnitureValue',
    input.furnitureValue === undefined ? undefined : dec(input.furnitureValue)
  )
  set('status', input.status)
  set('discardReason', input.discardReason)
  set(
    'fieldSources',
    input.fieldSources === undefined
      ? undefined
      : (input.fieldSources as Prisma.InputJsonValue)
  )
  // Lot 19 : plus d'hypothèses propres à une annonce ; la colonne
  // `assumptions_override` n'est plus écrite ni lue.
  if (input.location) Object.assign(data, locationData(input.location))
  return data
}

/** Les colonnes d'adresse (le point lui-même passe par GeoService). */
export function locationData(
  location: Partial<ListingInput['location']>
): ScalarData {
  const data: ScalarData = {}
  if (location.addressRaw !== undefined) data.addressRaw = location.addressRaw
  if (location.addressNormalized !== undefined) {
    data.addressNormalized = location.addressNormalized
  }
  if (location.banId !== undefined) data.banId = location.banId
  if (location.commune !== undefined) data.commune = location.commune
  if (location.inseeCode !== undefined) data.inseeCode = location.inseeCode
  if (location.district !== undefined) data.district = location.district
  return data
}

export function renovationData(input: RenovationInput) {
  return {
    active: input.active,
    level: input.level,
    durationMonths: input.durationMonths,
    notes: input.notes,
    items: {
      create: input.items.map((item, position) => ({
        label: item.label,
        amount: dec(item.amount),
        position,
      })),
    },
  }
}

/**
 * La phase 2 d'une annonce. L'année et le type de location ne s'écrivent plus
 * (lot 19) : ils viennent des hypothèses de l'espace ; les colonnes gardent
 * leur valeur (défaut ou ancienne saisie) sans être lues.
 */
export function rentalPlanData(input: RentalPlanInput) {
  return {
    rentControl: input.rentControl,
    referenceRentPerM2: dec(input.referenceRentPerM2),
    targetRent: dec(input.targetRent),
    marketRent: dec(input.marketRent),

    demand: input.demand,
    coOwnershipAllowsRental: input.coOwnershipAllowsRental,
    decencyCompliant: input.decencyCompliant,
    rentalPermitRequired: input.rentalPermitRequired,
    notes: input.notes,
  }
}

function toDate(value: string | null): Date | null {
  return value === null ? null : new Date(value)
}

/** Une tâche à créer avec une annonce. */
export interface NewTask {
  label: string
  origin: 'default' | 'missing_field'
  position: number
  field: string | null
}

/** Les libellés des tâches « champ indispensable manquant » d'une fiche lue par l'IA. */
export function missingTaskLabelsOf(
  listing: ListingInput,
  fieldSources: FieldProvenanceMap,
  provenance: FieldSource | null = null
): string[] {
  const aiSourced =
    provenance === 'ai' ||
    Object.values(fieldSources).some(p => p.source === 'ai')
  return aiSourced
    ? missingFieldTaskLabels(
        missingListingFields(listing, fieldSources),
        DEFAULT_TASKS
      )
    : []
}

/**
 * La checklist d'une annonce suivie : les tâches par défaut, puis une tâche
 * par champ indispensable manquant. Une annonce à valider n'en a pas ; elle
 * la reçoit quand un membre la garde (lot 34).
 */
export function checklistOf(missingTaskLabels: readonly string[]): NewTask[] {
  return [
    ...DEFAULT_TASKS.map((label, position) => ({
      label,
      origin: 'default' as const,
      position,
      // Lot 17 : le champ de la fiche que la tâche demande.
      field: taskFieldForLabel(label),
    })),
    ...missingTaskLabels.map((label, index) => ({
      label,
      origin: 'missing_field' as const,
      position: DEFAULT_TASKS.length + index,
      field: taskFieldForLabel(label),
    })),
  ]
}

/** Ce qu'il faut pour écrire une annonce, fiche déjà localisée. */
export interface ListingRowInput {
  id?: string
  workspaceId: string
  /** L'auteur ; null pour le système (alerte e-mail). */
  memberId: string | null
  listing: ListingInput
  placement: ListingPlacement | null
  provenance: FieldSource
  channel: ActivityChannel
  linkOrigin: ListingLinkOrigin
  tasks: readonly NewTask[]
  /** Lot 34 : personne ne l'a encore gardée. */
  neverKept: boolean
  /** Les doublons probables à demander au membre (lot 30). */
  ask: readonly Pick<DuplicateCandidate, 'listingId'>[]
  createdAt?: Date
}

/**
 * Écrit l'annonce : ses colonnes, son vendeur, travaux et phase 2, ses
 * tâches, son premier prix, les questions de doublon et son lien d'origine
 * (refusé s'il est déjà sur une autre fiche). Le point géographique passe
 * ensuite par `GeoService.setListingPoint`.
 */
export async function insertListing(
  tx: Tx,
  row: ListingRowInput
): Promise<string> {
  const input = row.listing
  const seller = normalizeSeller(input)
  const at = row.createdAt ? { createdAt: row.createdAt } : {}
  const created = await tx.listing.create({
    data: {
      ...scalarData(input),
      ...(row.id ? { id: row.id } : {}),
      ...at,
      sellerType: seller.sellerType,
      sellerName: seller.sellerName,
      sellerReference: seller.sellerReference,
      sellerReferenceKey: seller.sellerReferenceKey,
      locationPlacement: placementJson(row.placement),
      title: input.title,
      price: new Prisma.Decimal(input.price),
      workspaceId: row.workspaceId,
      createdById: row.memberId,
      neverKept: row.neverKept,
      renovation: input.renovation
        ? { create: renovationData(input.renovation) }
        : undefined,
      rentalPlan: input.rentalPlan
        ? { create: rentalPlanData(input.rentalPlan) }
        : undefined,
      tasks: { create: row.tasks.map(task => ({ ...task })) },
      // Une annonce trouvée sans prix lu (0) n'a pas de premier prix.
      priceEvents:
        row.neverKept && input.price <= 0
          ? undefined
          : {
              create: {
                oldPrice: null,
                newPrice: new Prisma.Decimal(input.price),
                source: row.provenance,
                ...(row.createdAt ? { occurredAt: row.createdAt } : {}),
              },
            },
    },
    select: { id: true },
  })
  if (row.ask.length) {
    await tx.duplicatePair.createMany({
      data: row.ask.map(other => ({
        workspaceId: row.workspaceId,
        ...duplicatePairOf(created.id, other.listingId),
        verdict: 'pending' as const,
        askedById: row.memberId,
        askedChannel: row.channel,
      })),
      skipDuplicates: true,
    })
  }
  // Lot 18 : le lien de l'annonce devient son lien d'origine.
  if (input.url) {
    const normalizedUrl = linkKey(input.url) as string
    await assertLinkFree(tx, row.workspaceId, normalizedUrl, null)
    const now = row.createdAt ?? new Date()
    await tx.listingLink.create({
      data: {
        workspaceId: row.workspaceId,
        listingId: created.id,
        portal: portalOfListingSource(
          input.source,
          input.sourceLabel,
          input.url
        ),
        url: input.url.trim(),
        normalizedUrl,
        externalId: input.externalId,
        price: input.price > 0 ? new Prisma.Decimal(input.price) : null,
        priceAt: input.price > 0 ? now : null,
        firstSeenAt: now,
        origin: row.linkOrigin,
        readSellerName: seller.sellerName,
        readReference: seller.sellerReference,
        addedById: row.memberId,
      },
    })
    await syncPrimaryLink(tx, created.id)
  }
  return created.id
}
