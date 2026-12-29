/**
 * Lot 35, relecture (ADR 0053) : ce que la détection n'a pas le droit de
 * faire en silence. Une référence partagée ne rattache pas d'office deux
 * biens contradictoires, une page au même lien qui dit tout autre chose
 * n'écrase pas la fiche, une question survit à une fusion annulée. Données
 * fictives.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { ExplorationRecordSchema } from '@apart/contracts'
import { duplicatePairOf } from '@apart/domain'
import { ExplorationsService } from '../src/exploration/explorations.service'
import { InboundEmailService } from '../src/inbound/inbound.service'
import { DuplicatesService } from '../src/listings/duplicates.service'
import { FoundListingsService } from '../src/listings/found-listings.service'
import { DuplicateGroupsService } from '../src/listings/duplicate-groups.service'
import { createE2eApp, e2eIdentity } from './e2e-app'
import type { E2eContext } from './e2e-app'

const richard = e2eIdentity('richard')
const LINK = 'https://www.leboncoin.fr/ad/ventes_immobilieres/0000000501'
const OTHER = 'https://www.pap.fr/annonces/appartement-exemple-r0000000502'

const TRACKED = {
  title: '[Exemple] T2 suivi',
  price: 400_000,
  surface: 105,
  rooms: 2,
  floor: 6,
  url: LINK,
  sellerType: 'agency',
  sellerName: 'Laforêt',
  sellerReference: '1234',
  status: 'to_visit',
  location: { commune: 'Bordeaux' },
}
/** Un tout autre bien d'une autre agence du réseau, à la même référence courte. */
const READ = {
  url: OTHER,
  portal: 'pap',
  title: '[Exemple] T4 Bègles',
  price: 150_000,
  surface: 41,
  rooms: 4,
  floor: 0,
  commune: 'Bègles',
  sellerType: 'agency',
  sellerName: 'Laforêt Bègles',
  reference: '1234',
}

describe('Doublons : rien d’écrasé ni de perdu en silence (e2e)', () => {
  let ctx: E2eContext
  let workspaceId: string
  let trackedId: string
  let run = 0

  const post = (path: string, body: object = {}) =>
    request(ctx.server).post(path).set(ctx.auth(richard)).send(body)
  const get = async (path: string) =>
    (await request(ctx.server).get(path).set(ctx.auth(richard)).expect(200))
      .body
  const create = async (body: object) =>
    (await post('/listings', { ignoreDuplicates: true, ...body }).expect(201))
      .body.listing.id as string
  const patch = (id: string, body: object) =>
    request(ctx.server)
      .patch(`/listings/${id}`)
      .set(ctx.auth(richard))
      .send(body)
      .expect(200)
  const pairs = () => ctx.prisma.duplicatePair.findMany()
  const facts = async (id: string) => {
    const { listing, links } = await get(`/listings/${id}`)
    return {
      price: listing.price,
      surface: listing.surface,
      rooms: listing.rooms,
      floor: listing.floor,
      links: links.length,
    }
  }
  async function explore(candidate: object) {
    const member = await ctx.prisma.member.findFirstOrThrow()
    run += 1
    return ctx.app.get(ExplorationsService).record(
      member,
      ExplorationRecordSchema.parse({
        runKey: `doublons-${String(run).padStart(4, '0')}`,
        portals: [{ portal: 'pap', status: 'read' }],
        candidates: [candidate],
      })
    )
  }

  beforeAll(async () => {
    ctx = await createE2eApp([richard], { ai: false })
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
    })
    workspaceId = workspace.id
    trackedId = await create(TRACKED)
  })

  describe('même référence, faits contradictoires', () => {
    it.each([
      ['deux agences d’un réseau', 'Laforêt', 'Laforêt Bègles'],
      [
        'un programme neuf, la même agence',
        '[Exemple] Promotion Rive',
        '[Exemple] Promotion Rive',
      ],
    ])(
      '%s : une annonce à valider et une question, la fiche intacte',
      async (_name, tracked, read) => {
        await patch(trackedId, { sellerName: tracked })
        const before = await facts(trackedId)
        const result = await explore({ ...READ, sellerName: read })
        expect(result.attached).toEqual([])
        expect(await facts(trackedId)).toEqual(before)
        const found = await ctx.prisma.listing.findFirstOrThrow({
          where: { status: 'to_validate' },
        })
        expect(await pairs()).toEqual([
          expect.objectContaining({
            ...duplicatePairOf(trackedId, found.id),
            verdict: 'pending',
          }),
        ])
      }
    )

    it('la même agence et la même référence, sans contradiction : rattachée d’office', async () => {
      await patch(trackedId, { sellerName: '[Exemple] Agence du Parc' })
      const result = await explore({
        ...READ,
        price: 395_000,
        surface: 105,
        rooms: 2,
        floor: 6,
        commune: 'Bordeaux',
        sellerName: '[Exemple] Agence du Parc',
      })
      expect(result.attached).toEqual([
        expect.objectContaining({ listingId: trackedId, applied: true }),
      ])
    })
  })

  describe('même lien, page très différente', () => {
    it('à l’exploration : une vérification à confirmer, rien d’appliqué', async () => {
      const before = await facts(trackedId)
      const result = await explore({ ...READ, url: LINK, portal: 'leboncoin' })
      expect(await facts(trackedId)).toEqual(before)
      expect(result.checks).toEqual([
        expect.objectContaining({ listingId: trackedId, applied: false }),
      ])
      expect(result.checks[0]?.summary).toContain('À confirmer')
      const check = await ctx.prisma.listingCheck.findFirstOrThrow({
        where: { listingId: trackedId },
      })
      expect(check.summary).toContain('À confirmer')
      const changes = check.changes as { field: string; disposition: string }[]
      expect(changes.length).toBeGreaterThan(0)
      expect(changes.map(c => c.disposition)).not.toContain('applied')
    })

    it('une baisse ordinaire s’applique toujours', async () => {
      const result = await explore({
        url: LINK,
        portal: 'leboncoin',
        title: '[Exemple]',
        price: 380_000,
      })
      expect(result.checks[0]?.applied).toBe(true)
      expect((await facts(trackedId)).price).toBe(380_000)
    })

    it('à l’alerte e-mail : un prix sans rapport n’est pas appliqué', async () => {
      await ctx.app.get(InboundEmailService).receive(workspaceId, {
        from: 'alertes@exemple.invalid',
        subject: 'Une annonce',
        text: `Appartement 2 pièces 105 m² Bordeaux\n150 000 €\n${LINK}`,
      } as Parameters<InboundEmailService['receive']>[1])
      expect((await facts(trackedId)).price).toBe(400_000)
      const check = await ctx.prisma.listingCheck.findFirstOrThrow({
        where: { listingId: trackedId },
      })
      expect(check.summary).toContain('À confirmer')
    })
  })

  describe('une exploration de plusieurs annonces', () => {
    const count = 12
    /** Des jumelles à valider, comparées à une seule adresse exacte et à un « non » déjà dit. */
    async function seedFound(): Promise<string[]> {
      const rows = Array.from({ length: count }, (_, i) => ({
        workspaceId,
        title: `[Exemple] Trouvée ${i}`,
        status: 'to_validate' as const,
        neverKept: true,
        price: 345_678 + 7_000 * Math.floor(i / 3),
        surface: 74.5 + 4 * Math.floor(i / 3),
        rooms: 3,
        floor: 2,
        commune: 'Talence',
        description: `[Exemple] Texte propre au bien ${Math.floor(i / 3)}`,
        updatedAt: new Date('2026-01-01'),
      }))
      await ctx.prisma.listing.createMany({ data: rows })
      const found = await ctx.prisma.listing.findMany({
        where: { neverKept: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      })
      const ids = found.map(l => l.id)
      await ctx.prisma.duplicatePair.create({
        data: {
          workspaceId,
          ...duplicatePairOf(ids[0]!, ids[1]!),
          verdict: 'distinct',
          askedChannel: 'mcp',
        },
      })
      return ids
    }
    const pending = async () =>
      (await pairs())
        .filter(p => p.verdict === 'pending')
        .map(p => `${p.listingAId}_${p.listingBId}`)
        .sort()

    it('pose les mêmes questions que chaque recherche prise à part', async () => {
      const ids = await seedFound()
      const actor = { workspaceId, id: null }
      const service = ctx.app.get(DuplicatesService)
      expect(await service.refreshQuestionsFor(actor, ids, 'mcp')).toEqual(ids)
      const together = await pending()
      expect(together.length).toBeGreaterThan(0)
      await ctx.prisma.duplicatePair.deleteMany({
        where: { verdict: 'pending' },
      })
      for (const id of ids) await service.refreshQuestions(actor, id, 'mcp')
      expect(await pending()).toEqual(together)
    })

    it('s’arrête à la limite de temps ; la reprise finit le reste', async () => {
      const ids = await seedFound()
      const found = ctx.app.get(FoundListingsService)
      const left = () =>
        ctx.prisma.listing.count({
          where: { neverKept: true, criteriaFitLevel: null },
        })
      await found.complete({ workspaceId, id: null }, ids, 'mcp', 0, -1)
      expect(await left()).toBe(2)
      await found.resume(workspaceId, { force: true })
      expect(await left()).toBe(0)
    })
  })

  describe('questions et fusions', () => {
    const TWIN = {
      title: '[Exemple] Jumelle',
      price: 398_000,
      surface: 105,
      rooms: 2,
      floor: 6,
      location: { commune: 'Bordeaux' },
    }

    it('une question vers une fiche fusionnée attend l’annulation', async () => {
      const absorbed = await create({ ...TWIN, title: '[Exemple] Absorbée' })
      const third = await create({ ...TWIN, title: '[Exemple] Troisième' })
      await ctx.prisma.duplicatePair.deleteMany({})
      // Une question posée entre l'absorbée et la troisième.
      await ctx.prisma.duplicatePair.create({
        data: {
          workspaceId,
          ...duplicatePairOf(absorbed, third),
          verdict: 'pending',
          askedChannel: 'mcp',
        },
      })
      await ctx.prisma.listing.update({
        where: { id: absorbed },
        data: { mergedIntoId: trackedId, mergedAt: new Date() },
      })
      await patch(third, { floor: 5 })
      expect(
        (await pairs()).some(
          p =>
            JSON.stringify(duplicatePairOf(p.listingAId, p.listingBId)) ===
            JSON.stringify(duplicatePairOf(absorbed, third))
        )
      ).toBe(true)
    })

    it('annuler une fusion relance la recherche pour la fiche rendue', async () => {
      const absorbed = await create({
        ...TWIN,
        title: '[Exemple] Absorbée',
        price: 398_765,
      })
      const merged = await post(`/listings/${trackedId}/merge`, {
        absorbedId: absorbed,
      }).expect(200)
      // Arrivée pendant la fusion : elle n'a jamais été comparée à l'absorbée.
      const late = await create({
        ...TWIN,
        title: '[Exemple] Tardive',
        price: 398_765,
      })
      await ctx.prisma.duplicatePair.deleteMany({})
      await post(`/listing-merges/${merged.body.merge.id}/undo`).expect(200)
      expect(
        (await pairs()).map(p => [p.listingAId, p.listingBId])
      ).toContainEqual(Object.values(duplicatePairOf(absorbed, late)))
    })

    it('une question posée pour un même lien se lit comme certaine', async () => {
      const id = await create({
        title: '[Exemple] Gardée sans son lien',
        price: 150_000,
        surface: 41,
        location: { commune: 'Bègles' },
      })
      await ctx.prisma.listingDraft.create({
        data: {
          id,
          workspaceId,
          origin: 'exploration',
          extractedBy: 'claude',
          status: 'accepted',
          input: {},
          duplicates: [],
          url: LINK,
          listingId: id,
        },
      })
      const member = await ctx.prisma.member.findFirstOrThrow()
      const group = await ctx.app
        .get(DuplicateGroupsService)
        .compare(member, [trackedId, id])
      expect(group.pairs[0]?.level).toBe('certain')
    })
  })
})
