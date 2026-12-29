/**
 * Lot 36 (ADR 0054) sur PostGIS réel : les questions de doublon regroupées
 * par bien, un groupe de trois fusionné en une action et annulé d'un coup,
 * « des biens différents » et son annulation, et, point par point, ce que la
 * fusion conserve : liens et leurs agences, photos du portail, historique des
 * prix par source, faits manquants, lieu mieux placé, raison d'écart, notes,
 * scénarios, loyers comparables. Données fictives, aucun appel réseau.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { duplicatePairOf } from '@apart/domain'
import { Prisma } from '../src/generated/prisma'
import { AssumptionsService } from '../src/assumptions/assumptions.service'
import { GeoService } from '../src/geo/geo.service'
import { DuplicateGroupsService } from '../src/listings/duplicate-groups.service'
import { purgeExpiredMerges } from '../src/listings/merge-purge'
import { createE2eApp, e2eIdentity } from './e2e-app'
import type { E2eContext } from './e2e-app'

const richard = e2eIdentity('richard')
const intruder = e2eIdentity('intrus')
const DAY_MS = 86_400_000

const photo = (name: string) => `https://exemple.invalid/photos/${name}.jpg`
const point = (longitude: number, latitude: number) => ({
  type: 'Point',
  coordinates: [longitude, latitude],
})

/** A : suivie, au quartier. B : au numéro, autre agence. C : écartée, dite par Claude. */
const A = {
  title: '[Exemple] T3 61 m² A',
  price: 214_000,
  surface: 61,
  rooms: 3,
  floor: 2,
  url: 'https://www.leboncoin.fr/ad/ventes_immobilieres/0000000101',
  sellerType: 'agency',
  sellerName: '[Exemple] Immobilier des Chartrons',
  sellerReference: 'EX-2041',
  description: 'Appartement lumineux.',
  notes: 'Façade propre.',
  portalPhotos: [photo('a1'), photo('commune')],
  location: {
    commune: 'Bordeaux',
    district: 'Caudéran',
    point: point(-0.61, 44.85),
    precision: 'district',
  },
}
const B = {
  ...A,
  title: '[Exemple] T3 61 m² B',
  price: 209_000,
  surface: 60,
  dpeClass: 'D',
  url: 'https://www.seloger.com/annonces/achat/appartement/bordeaux-33/exemple/0000000202.htm',
  sellerName: '[Exemple] Cabinet Bastide',
  sellerReference: 'CB-77',
  description: 'Appartement lumineux, avec cave et balcon plein sud.',
  notes: 'Cave humide.',
  portalPhotos: [photo('commune'), photo('b1')],
  location: {
    commune: 'Bordeaux',
    addressRaw: '1 rue de l’Exemple',
    point: point(-0.6101, 44.8501),
    precision: 'exact',
  },
  ignoreDuplicates: true,
}
const C = {
  ...A,
  title: '[Exemple] T3 61 m² C',
  price: 216_000,
  propertyTax: 1_100,
  url: 'https://www.bienici.com/annonce/vente/bordeaux/appartement/0000000303',
  sellerName: '[Exemple] Agence du Lac',
  sellerReference: 'AL-900',
  notes: null,
  portalPhotos: [photo('c1')],
  ignoreDuplicates: true,
}

describe('Lot 36 : doublons à confirmer, fusion d’un groupe (e2e)', () => {
  let ctx: E2eContext
  let workspaceId: string
  let memberId: string
  let a: string
  let b: string
  let c: string
  const api = () => request(ctx.server)
  const post = (path: string, body: object, who = richard) =>
    api().post(path).set(ctx.auth(who)).send(body)
  const read = async (path: string) =>
    (await api().get(path).set(ctx.auth(richard)).expect(200)).body
  const get = (id: string) => read(`/listings/${id}`)
  const ask = (x: string, y: string, minutes: number) =>
    ctx.prisma.duplicatePair.create({
      data: {
        workspaceId,
        ...duplicatePairOf(x, y),
        verdict: 'pending',
        askedChannel: 'mcp',
        createdAt: new Date(Date.UTC(2026, 11, 1, 10, minutes)),
      },
    })
  const create = async (body: object) =>
    (await post('/listings', body).expect(201)).body.listing.id as string
  const mergeAll = (over: object = {}) =>
    post(`/listings/${a}/merge-group`, { absorbedIds: [b, c], ...over })
  const snapshot = async () => {
    const rows = await ctx.prisma.$queryRaw`
      SELECT l.id, l.title, l.status::text, l.price::text, l.surface::text, l.notes,
             l.description, l.dpe_class::text, l.property_tax::text, l.address_raw, l.district,
             l.portal_photos, l.location_precision::text, l.location_placement,
             ST_AsText(l.geom) AS geom, l.merged_into_id,
             l.field_sources AS sources,
             (SELECT array_agg(k.id ORDER BY k.id) FROM app.listing_links k WHERE k.listing_id = l.id) AS links,
             (SELECT array_agg(s.seller_name ORDER BY s.seller_name) FROM app.listing_sellers s WHERE s.listing_id = l.id) AS sellers,
             (SELECT array_agg(p.id || coalesce(p.merged_from, '') ORDER BY p.id) FROM app.price_events p WHERE p.listing_id = l.id) AS prices
      FROM app.listings l ORDER BY l.id`
    const pairs = await ctx.prisma.duplicatePair.findMany({
      // La ressemblance A~C, reposée par le recalcul (lot 35), n'en est pas.
      where: { NOT: duplicatePairOf(a, c) },
      orderBy: [{ listingAId: 'asc' }, { listingBId: 'asc' }],
      select: { listingAId: true, listingBId: true, verdict: true },
    })
    return { rows, pairs }
  }

  beforeAll(async () => {
    ctx = await createE2eApp([richard, intruder])
  })
  afterAll(async () => {
    await ctx.close()
  })
  beforeEach(async () => {
    await ctx.db.truncateAll()
    const workspace = await ctx.prisma.workspace.create({
      data: {
        name: 'Espace fictif',
        decideTogether: false,
        members: {
          create: [
            {
              handle: 'richard',
              displayName: 'Richard',
              email: richard.email,
              role: 'owner',
            },
          ],
        },
      },
      include: { members: true },
    })
    workspaceId = workspace.id
    memberId = workspace.members[0]?.id ?? ''
    await ctx.prisma.workspace.create({
      data: {
        name: 'Autre espace',
        members: {
          create: [
            {
              handle: 'intrus',
              displayName: 'Intrus',
              email: intruder.email,
              role: 'owner',
            },
          ],
        },
      },
    })
    a = await create(A)
    b = await create(B)
    c = await create(C)
    await ctx.prisma.duplicatePair.deleteMany({})
    await ctx.prisma.listing.update({
      where: { id: a },
      // Un repère trouvé par le géocodeur, pas posé à la main.
      data: { status: 'to_visit', locationPlacement: Prisma.DbNull },
    })
    await ctx.prisma.listing.update({
      where: { id: c },
      data: {
        status: 'discarded',
        discardReason: 'Trop bruyant',
        discardedAt: new Date(),
      },
    })
    await ask(a, b, 0)
    await ask(b, c, 5)
  })

  describe('les groupes', () => {
    it('A~B et B~C font un seul groupe, comparé sans ouvrir de portail', async () => {
      const { groups, summary } = await read('/duplicates/groups')
      expect(summary).toBe('1 bien en double à confirmer, 3 fiches')
      expect(groups).toHaveLength(1)
      const [group] = groups
      expect(group.sides.map((s: { id: string }) => s.id).sort()).toEqual(
        [a, b, c].sort()
      )
      expect(group).toMatchObject({
        suggestedKeepId: a,
        suggestionReason: 'c’est la plus avancée dans le parcours',
        hidden: 0,
      })
      const side = group.sides.find((s: { id: string }) => s.id === b)
      expect(side).toMatchObject({
        price: 209_000,
        photos: B.portalPhotos,
        excerpt: B.description,
        description: B.description,
        figures: {
          targetRent: null,
          rentEstimated: false,
          targetPrice: null,
          grossYield: null,
          verdict: null,
        },
        address: '1 rue de l’Exemple',
        locationPrecision: 'exact',
        sellers: [
          { sellerName: '[Exemple] Cabinet Bastide', sellerReference: 'CB-77' },
        ],
      })
      expect(side.links[0]).toMatchObject({ portal: 'seloger', online: true })
      expect(group.pairs).toHaveLength(3)
      const asked = group.pairs.filter(
        (p: { verdict: string | null }) => p.verdict === 'pending'
      )
      expect(asked).toHaveLength(2)
      expect(asked[0].matches.length).toBeGreaterThan(0)
      expect(group.fields.map((f: { field: string }) => f.field)).toEqual([
        'description',
        'surface',
      ])
      const overview = await read('/decisions/overview')
      expect(
        overview.agenda.find((i: { key: string }) => i.key === 'duplicates')
      ).toMatchObject({ count: 1, label: 'bien en double à confirmer' })
    })

    it('le nombre de requêtes ne dépend pas du nombre de groupes', async () => {
      const service = ctx.app.get(DuplicateGroupsService)
      const member = await ctx.prisma.member.findUniqueOrThrow({
        where: { id: memberId },
      })
      const calls = { listing: 0, pairs: 0, geo: 0 }
      const counted = new DuplicateGroupsService(
        {
          listing: {
            findMany: (args: never) => {
              calls.listing += 1
              return ctx.prisma.listing.findMany(args)
            },
          },
          duplicatePair: {
            findMany: (args: never) => {
              calls.pairs += 1
              return ctx.prisma.duplicatePair.findMany(args)
            },
          },
        } as never,
        {
          listingPairGaps: (...args: [string, never[]]) => {
            calls.geo += 1
            return ctx.app.get(GeoService).listingPairGaps(...args)
          },
        } as never,
        ctx.app.get(AssumptionsService)
      )
      const d = await create({
        ...A,
        url: null,
        sellerReference: 'EX-1',
        ignoreDuplicates: true,
      })
      const e = await create({
        ...A,
        url: null,
        sellerReference: 'EX-2',
        ignoreDuplicates: true,
      })
      await ctx.prisma.duplicatePair.deleteMany({})
      await ask(a, b, 0)
      await ask(d, e, 1)
      const result = await counted.groups(member)
      expect(result.groups).toHaveLength(2)
      expect(result).toEqual(await service.groups(member))
      expect(calls).toEqual({ listing: 1, pairs: 2, geo: 1 })
    })

    it('compare une sélection à la main, sans question posée', async () => {
      await ctx.prisma.duplicatePair.deleteMany({})
      expect((await read('/duplicates/groups')).groups).toEqual([])
      const group = await read(`/duplicates/compare?ids=${a},${c}`)
      expect(group.sides).toHaveLength(2)
      expect(group.pairs[0].verdict).toBeNull()
      await api()
        .get(`/duplicates/compare?ids=${a}`)
        .set(ctx.auth(richard))
        .expect(400)
      await api()
        .get(`/duplicates/compare?ids=${a},${c}`)
        .set(ctx.auth(intruder))
        .expect(404)
    })
  })

  describe('fusionner un groupe', () => {
    it('ne perd rien : chaque point vérifié', async () => {
      // B a changé de prix ; C porte un scénario et un loyer comparable.
      await post(`/listings/${b}/price-events`, { newPrice: 205_000 }).expect(
        res => expect([200, 201]).toContain(res.status)
      )
      await ctx.prisma.scenario.create({
        data: { workspaceId, listingId: c, name: 'Taux bas' },
      })
      await ctx.prisma.rentComparable.create({
        data: { listingId: c, rent: 900, surface: 60 },
      })
      const res = await mergeAll().expect(200)
      expect(res.body.merges).toHaveLength(2)
      expect(res.body.summary).toBe(
        '3 fiches réunies dans « [Exemple] T3 61 m² A »'
      )
      const kept = await get(a)
      // Liens, et l'agence de chacun.
      expect(
        kept.links
          .map((l: { portal: string; readReference: string }) => [
            l.portal,
            l.readReference,
          ])
          .sort()
      ).toEqual([
        ['bienici', 'AL-900'],
        ['leboncoin', 'EX-2041'],
        ['seloger', 'CB-77'],
      ])
      expect(
        kept.sellers.map((s: { sellerReference: string }) => s.sellerReference)
      ).toEqual(['CB-77', 'AL-900'])
      // Photos réunies, sans la photo commune en double.
      expect(kept.listing.portalPhotos).toEqual([
        photo('a1'),
        photo('commune'),
        photo('b1'),
        photo('c1'),
      ])
      // Prix par source, à part de l'historique de la fiche.
      const drop = kept.sourcePriceEvents.find(
        (e: { newPrice: number }) => e.newPrice === 205_000
      )
      expect(drop).toMatchObject({ oldPrice: 209_000, mergedFrom: B.title })
      expect(
        kept.links.find((l: { id: string }) => l.id === drop.linkId).portal
      ).toBe('seloger')
      expect(kept.priceEvents.every((e: object) => !('mergedFrom' in e))).toBe(
        true
      )
      // Faits manquants, lieu mieux placé, notes et raison d'écart.
      expect(kept.listing).toMatchObject({
        surface: 61,
        dpeClass: 'D',
        propertyTax: 1_100,
        status: 'to_visit',
      })
      expect(kept.listing.location).toMatchObject({
        addressRaw: '1 rue de l’Exemple',
        district: 'Caudéran',
        precision: 'exact',
        point: B.location.point,
      })
      expect(kept.listing.notes).toContain('Façade propre.')
      expect(kept.listing.notes).toContain('Cave humide.')
      expect(kept.listing.notes).toContain(
        'Écartée avant la fusion : Trop bruyant'
      )
      expect(await ctx.prisma.scenario.count({ where: { listingId: a } })).toBe(
        1
      )
      expect(
        await ctx.prisma.rentComparable.count({ where: { listingId: a } })
      ).toBe(1)
      // Une valeur non retenue se relit dans le journal.
      const log = await ctx.prisma.activityLog.findFirst({
        where: { listingId: a, action: 'listing.merged' },
        orderBy: { createdAt: 'asc' },
      })
      expect(
        (log?.after as { notRetained: { field: string }[] }).notRetained.map(
          l => l.field
        )
      ).toEqual(['description', 'surface'])
      // Plus rien à demander, les absorbées cachées.
      expect((await read('/duplicates/groups')).groups).toEqual([])
      expect((await read('/listings?limit=50')).items).toHaveLength(1)

      // Sept jours après, les absorbées partent : ce qu'elles ont donné reste.
      await purgeExpiredMerges(
        ctx.prisma,
        workspaceId,
        new Date(Date.now() + 8 * DAY_MS)
      )
      const later = await get(a)
      expect(later.links).toHaveLength(3)
      expect(later.sourcePriceEvents).toEqual(kept.sourcePriceEvents)
      expect(later.listing.portalPhotos).toHaveLength(4)
      expect(later.listing.location.precision).toBe('exact')
    })

    it('« Annuler » remet tout, questions comprises ; rejouer ne change rien', async () => {
      const before = await snapshot()
      const merged = await mergeAll({
        choices: { surface: b, description: b },
      }).expect(200)
      const kept = await get(a)
      expect(kept.listing).toMatchObject({
        surface: 60,
        description: B.description,
      })
      const mergeIds = merged.body.merges.map((m: { id: string }) => m.id)
      const undone = await post('/listing-merges/undo', { mergeIds }).expect(
        200
      )
      expect(undone.body.summary).toBe(
        'Fusion annulée : 2 fiches redeviennent des fiches à part'
      )
      const after = await snapshot()
      expect(after).toEqual(before)
      const again = await post('/listing-merges/undo', { mergeIds }).expect(200)
      expect(again.body.summary).toBe('Ces fusions étaient déjà annulées')
      expect(await snapshot()).toEqual(before)
    })

    it('la même demande deux fois (double clic, réponse perdue) ne fusionne qu’une fois', async () => {
      const expected = Object.fromEntries(
        await Promise.all(
          [a, b, c].map(async id => [id, (await get(id)).listing.updatedAt])
        )
      )
      const [first, second] = await Promise.all([
        mergeAll({ expected }),
        mergeAll({ expected }),
      ])
      expect([first.status, second.status]).toEqual([200, 200])
      const idsOf = (res: { body: { merges: { id: string }[] } }) =>
        res.body.merges.map(m => m.id).sort()
      expect(idsOf(first)).toEqual(idsOf(second))
      expect(await ctx.prisma.listingMerge.count()).toBe(2)
      // Une troisième fiche ajoutée à un groupe déjà fusionné : elle seule passe.
      expect((await get(a)).links).toHaveLength(3)
    })

    it('tout ou rien : une fiche changée depuis la lecture annule l’ensemble', async () => {
      const before = await snapshot()
      const res = await mergeAll({
        expected: { [c]: '2020-01-01T00:00:00.000Z' },
      }).expect(409)
      expect(res.body.message).toContain('a changé depuis ta lecture')
      expect(await snapshot()).toEqual(before)
      expect(await ctx.prisma.listingMerge.count()).toBe(0)
    })

    it('un repère posé à la main reste, le lieu choisi est suivi', async () => {
      const place = { ...A.location, point: point(-0.62, 44.86) }
      await api()
        .patch(`/listings/${a}`)
        .set(ctx.auth(richard))
        .send({ location: place })
        .expect(200)
      const kept = await get(a)
      expect(kept.listing.location.placement?.method).toBe('manual')
      await mergeAll({ absorbedIds: [b] }).expect(200)
      const after = await get(a)
      expect(after.listing.location.point).toEqual(place.point)
      expect(after.listing.location.addressRaw).toBe('1 rue de l’Exemple')
      await mergeAll({ absorbedIds: [c], choices: { location: c } }).expect(200)
      expect((await get(a)).listing.location.point).toEqual(C.location.point)
    })

    it('la question avec une quatrième fiche passe à la fiche gardée, et revient', async () => {
      const d = await create({
        ...A,
        title: '[Exemple] T3 D',
        url: 'https://www.pap.fr/annonces/appartement-bordeaux-r0000000404',
        sellerReference: 'EX-9999',
        ignoreDuplicates: true,
      })
      await ctx.prisma.duplicatePair.deleteMany({})
      await ask(a, b, 0)
      await post('/duplicates/distinct', {
        pairs: [{ listingId: b, otherId: d }],
      }).expect(200)
      const merged = await mergeAll({ absorbedIds: [b] }).expect(200)
      const pair = await ctx.prisma.duplicatePair.findUnique({
        where: { listingAId_listingBId: duplicatePairOf(a, d) },
      })
      expect(pair).toMatchObject({ verdict: 'distinct', decidedById: memberId })
      await post('/listing-merges/undo', {
        mergeIds: merged.body.merges.map((m: { id: string }) => m.id),
      }).expect(200)
      const left = await ctx.prisma.duplicatePair.findMany({
        where: { verdict: 'distinct' },
      })
      expect(left).toHaveLength(1)
      expect(left[0]).toMatchObject(duplicatePairOf(b, d))
    })

    it('refuse une fiche avec elle-même, une valeur d’ailleurs, un autre espace', async () => {
      await mergeAll({ absorbedIds: [a] }).expect(400)
      await mergeAll({
        absorbedIds: [b],
        choices: { surface: c },
      }).expect(400)
      await post(
        `/listings/${a}/merge-group`,
        { absorbedIds: [b] },
        intruder
      ).expect(404)
      await post(
        '/listing-merges/undo',
        { mergeIds: ['11111111-1111-4111-8111-111111111111'] },
        intruder
      ).expect(404)
    })
  })

  describe('des biens différents', () => {
    it('une fiche à part des autres : le groupe se réduit ; « Annuler » le remet', async () => {
      const pairs = [
        { listingId: c, otherId: a },
        { listingId: c, otherId: b },
      ]
      const res = await post('/duplicates/distinct', { pairs }).expect(200)
      expect(res.body.pairs).toHaveLength(2)
      const asked = res.body.pairs.map((p: { asked: boolean }) => p.asked)
      expect(asked.sort()).toEqual([false, true])
      const { groups } = await read('/duplicates/groups')
      expect(groups[0].sides).toHaveLength(2)
      // Rejouée : rien de plus au journal.
      const logs = () =>
        ctx.prisma.activityLog.count({
          where: { action: 'listing.duplicate_denied' },
        })
      expect(await logs()).toBe(4)
      const again = await post('/duplicates/distinct', { pairs }).expect(200)
      expect(again.body.pairs).toEqual([])
      expect(await logs()).toBe(4)

      await post('/duplicates/reopen', { pairs: res.body.pairs }).expect(200)
      expect((await read('/duplicates/groups')).groups[0].sides).toHaveLength(3)
      const back = await ctx.prisma.duplicatePair.findMany()
      expect(back.map(p => p.verdict)).toEqual(['pending', 'pending'])
      await post('/duplicates/reopen', { pairs: res.body.pairs })
        .expect(200)
        .expect(r => expect(r.body.pairs).toEqual([]))
    })
  })
})
