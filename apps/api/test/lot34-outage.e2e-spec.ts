/**
 * Lot 34 (ADR 0052) : un service externe muet (géocodeur, ADEME) ne dégrade
 * pas une annonce et n'est pas « fait ». Données fictives, aucun réseau.
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import request from 'supertest'
import { ListingInputSchema } from '@apart/contracts'
import type { ListingInput } from '@apart/contracts'
import { FoundListingsService } from '../src/listings/found-listings.service'
import { PlacementService } from '../src/opendata/placement.service'
import {
  ISOCHRONE_DOWN,
  NO_DPE_RESULT,
  createE2eApp,
  e2eIdentity,
} from './e2e-app'
import type { E2eContext } from './e2e-app'

const richard = e2eIdentity('richard')
const DOWN = ISOCHRONE_DOWN
const EXACT: [number, number] = [-0.5792, 44.8378]
const FOUND: [number, number] = [-0.5801, 44.8391]

/** Une adresse trouvée au numéro. */
const HOUSE = () =>
  Promise.resolve({
    ok: true,
    status: 200,
    json: () =>
      Promise.resolve({
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: FOUND },
            properties: {
              id: '33063_0000_00012',
              label: '12 Rue Fictive 33000 Bordeaux',
              score: 0.97,
              type: 'housenumber',
              city: 'Bordeaux',
              citycode: '33063',
              postcode: '33000',
            },
          },
        ],
      }),
  })

describe('Lot 34 : services externes muets (e2e)', () => {
  let ctx: E2eContext
  let workspaceId: string
  const api = () => request(ctx.server)
  const get = async (url: string) =>
    (await api().get(url).set(ctx.auth(richard)).expect(200)).body
  const post = async (url: string, body: object = {}, status = 200) =>
    (await api().post(url).set(ctx.auth(richard)).send(body).expect(status))
      .body
  const services = (geocoder: () => unknown, ademe: () => unknown) => {
    const calls = {
      geocoder: vi.fn(geocoder),
      ademe: vi.fn(ademe),
    }
    ctx.geocoding.fetchImpl = calls.geocoder as never
    ctx.dpe.fetchImpl = calls.ademe as never
    return calls
  }
  const later = (minutes: number) =>
    vi.setSystemTime(new Date(Date.now() + minutes * 60_000))

  /** Le quartier se reconnaît sans réseau : son centre, moins précis. */
  const districtOffline = () =>
    vi
      .spyOn(ctx.app.get(PlacementService), 'locateDistrict')
      .mockResolvedValue({
        located: {
          point: { type: 'Point', coordinates: [-0.57, 44.83] },
          placement: {
            method: 'neighbourhood_match',
            precision: 'district',
            matchedText: 'Quartier Fictif',
            area: null,
            toVerify: false,
            reasons: [],
            computedAt: new Date().toISOString(),
          },
          area: null as never,
          commune: 'Bordeaux',
          inseeCode: '33063',
        },
        reasons: [],
        inseeCode: '33063',
      } as never)

  /** Une annonce trouvée, avec un point donné et sans placement connu. */
  const foundAt = async (
    location: Partial<ListingInput['location']>
  ): Promise<string> => {
    const service = ctx.app.get(FoundListingsService)
    const prepared = await service.prepare({
      input: ListingInputSchema.parse({
        title: '[Exemple] T3',
        price: 180_000,
        surface: 60,
        location: {
          addressRaw: '12 rue Fictive',
          commune: 'Bordeaux',
          inseeCode: '33063',
          district: 'Quartier Fictif',
          ...location,
        },
      }),
      placement: null,
      duplicates: [],
      warnings: [],
      url: null,
      origin: 'email',
      extractedBy: 'parser',
      receivedAt: new Date(),
    })
    const actor = { workspaceId, id: null }
    const { id } = await ctx.prisma.$transaction(tx =>
      service.create(tx, actor, prepared, { channel: 'system' })
    )
    await service.complete(actor, [id], 'system')
    return id
  }

  beforeAll(async () => {
    ctx = await createE2eApp([richard])
  })
  afterAll(async () => {
    await ctx?.close()
  })
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await ctx.db.truncateAll()
    const workspace = await ctx.prisma.workspace.create({
      data: {
        name: 'Espace fictif',
        decideTogether: false,
        members: {
          create: {
            handle: 'richard',
            displayName: 'Richard',
            email: richard.email,
            role: 'owner',
          },
        },
      },
    })
    workspaceId = workspace.id
    await get('/workspace')
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  for (const route of ['seen', 'complete'] as const) {
    it(`géocodeur en panne (${route}) : le point exact reste, puis l’adresse est cherchée de nouveau`, async () => {
      const id = await foundAt({
        point: { type: 'Point', coordinates: EXACT },
        precision: 'exact',
      })
      services(DOWN, NO_DPE_RESULT)
      districtOffline()
      const during = await post(`/listings/${id}/${route}`)
      expect(during.listing.location).toMatchObject({
        point: { coordinates: EXACT },
        precision: 'exact',
      })
      expect(during.listing.openDataContext.dpe.status).toBe('unavailable')

      // Aussitôt après : pas de nouvel appel. Dix minutes plus tard : oui.
      const back = services(HOUSE, NO_DPE_RESULT)
      await post(`/listings/${id}/${route}`)
      expect(back.geocoder).not.toHaveBeenCalled()
      later(11)
      const after = await post(`/listings/${id}/${route}`)
      expect(after.listing.location).toMatchObject({
        point: { coordinates: FOUND },
        precision: 'exact',
        banId: '33063_0000_00012',
      })
      expect(after.listing.openDataContext.dpe.status).toBe('none')
      // Fait : plus rien n'est demandé.
      later(11)
      const calls =
        back.geocoder.mock.calls.length + back.ademe.mock.calls.length
      await post(`/listings/${id}/${route}`)
      expect(
        back.geocoder.mock.calls.length + back.ademe.mock.calls.length
      ).toBe(calls)
    })
  }

  it('ADEME en panne : la recherche du DPE est refaite, avec une limite', async () => {
    const id = await foundAt({})
    const down = services(HOUSE, DOWN)
    const first = await post(`/listings/${id}/seen`)
    expect(first.listing.openDataContext.dpe.status).toBe('unavailable')
    expect(first.listing.location.precision).toBe('exact')
    await post(`/listings/${id}/seen`)
    expect(down.ademe).toHaveBeenCalledTimes(1)
    later(11)
    const back = services(HOUSE, NO_DPE_RESULT)
    const after = await post(`/listings/${id}/seen`)
    expect(after.listing.openDataContext.dpe.status).toBe('none')
    expect(back.ademe).toHaveBeenCalledTimes(1)
    // L'adresse était déjà connue.
    expect(back.geocoder).not.toHaveBeenCalled()
  })

  it('annonce suivie enregistrée pendant une panne : complétée à une ouverture suivante', async () => {
    services(DOWN, DOWN)
    const { listing } = await post(
      '/listings',
      {
        title: '[Exemple] suivie',
        price: 210_000,
        surface: 55,
        location: { addressRaw: '12 rue Fictive', commune: 'Bordeaux' },
      },
      201
    )
    expect(listing.location.point).toBeNull()
    services(HOUSE, NO_DPE_RESULT)
    later(11)
    const after = await post(`/listings/${listing.id}/seen`)
    expect(after.listing.location).toMatchObject({
      point: { coordinates: FOUND },
      precision: 'exact',
    })
    expect(after.listing.openDataContext.dpe.status).toBe('none')
    // Une annonce suivie complète ne rappelle personne à l'ouverture.
    const quiet = services(HOUSE, NO_DPE_RESULT)
    later(60)
    await post(`/listings/${listing.id}/seen`)
    expect(quiet.geocoder).not.toHaveBeenCalled()
    expect(quiet.ademe).not.toHaveBeenCalled()
  })

  it('« Géocoder de nouveau » pendant une panne ne perd ni le point ni le DPE trouvé', async () => {
    services(HOUSE, NO_DPE_RESULT)
    const { listing } = await post(
      '/listings',
      {
        title: '[Exemple] suivie',
        price: 210_000,
        surface: 55,
        location: {
          addressRaw: '12 rue Fictive',
          commune: 'Bordeaux',
          district: 'Quartier Fictif',
        },
      },
      201
    )
    services(DOWN, DOWN)
    districtOffline()
    later(60 * 24 * 8)
    const after = await post(`/listings/${listing.id}/geocode`)
    expect(after.listing.location).toMatchObject({
      point: { coordinates: FOUND },
      precision: 'exact',
    })
    expect(after.listing.openDataContext.dpe.status).toBe('none')
  })
})
