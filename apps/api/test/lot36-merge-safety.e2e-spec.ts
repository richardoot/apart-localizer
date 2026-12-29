/**
 * Lot 36 (ADR 0054), après relecture : ce qu'une fusion ne doit jamais
 * abîmer. Annulations dans le désordre ou envoyées deux fois, avis, contact,
 * travaux et phase 2 des fiches absorbées après leur suppression, prix d'une
 * fiche sans lien, écritures sur une fiche fusionnée, réponse « distinct »
 * sur une fiche fusionnée. PostGIS réel, données fictives, aucun réseau.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { duplicatePairOf } from '@apart/domain'
import { Prisma } from '../src/generated/prisma'
import { purgeExpiredMerges } from '../src/listings/merge-purge'
import { createE2eApp, e2eIdentity } from './e2e-app'
import type { E2eContext } from './e2e-app'

const richard = e2eIdentity('richard')
const alice = e2eIdentity('alice')
const DAY_MS = 86_400_000
const photo = (name: string) => `https://exemple.invalid/photos/${name}.jpg`
const place = (longitude: number, latitude: number, precision: string) => ({
  commune: 'Bordeaux',
  point: { type: 'Point', coordinates: [longitude, latitude] },
  precision,
})

describe('Lot 36 : une fusion ne perd ni ne casse rien (e2e)', () => {
  let ctx: E2eContext
  let workspaceId: string
  let me: string
  let other: string
  let a: string
  let b: string
  let c: string
  const send = (
    method: 'post' | 'put' | 'patch' | 'delete',
    path: string,
    body: object = {},
    who = richard
  ) => request(ctx.server)[method](path).set(ctx.auth(who)).send(body)
  const post = (path: string, body: object = {}) => send('post', path, body)
  const read = async (path: string, who = richard) =>
    (await request(ctx.server).get(path).set(ctx.auth(who)).expect(200)).body
  const create = async (body: object) =>
    (
      await post('/listings', {
        surface: 60,
        sellerType: 'agency',
        ignoreDuplicates: true,
        ...body,
      }).expect(201)
    ).body.listing.id as string
  const mergeAll = async (keep: string, absorbedIds: string[]) =>
    (await post(`/listings/${keep}/merge-group`, { absorbedIds }).expect(200))
      .body.merges as { id: string; absorbedId: string }[]
  const facts = async (id: string) => {
    const { listing } = await read(`/listings/${id}`)
    return {
      photos: listing.portalPhotos,
      address: listing.location.addressRaw,
      point: listing.location.point?.coordinates,
      precision: listing.location.precision,
      price: listing.price,
    }
  }
  /** Huit jours plus tard : les fiches absorbées sont supprimées. */
  const purge = async () => {
    await ctx.prisma.listing.updateMany({
      where: { mergedIntoId: { not: null } },
      data: { mergedAt: new Date(Date.now() - 8 * DAY_MS) },
    })
    await purgeExpiredMerges(ctx.prisma, workspaceId)
    expect(
      await ctx.prisma.listing.count({ where: { id: { in: [b, c] } } })
    ).toBe(0)
  }
  const mergedJournal = async () =>
    JSON.stringify(
      await ctx.prisma.activityLog.findMany({
        where: { action: 'listing.merged' },
      })
    )

  beforeAll(async () => {
    ctx = await createE2eApp([richard, alice])
  })
  afterAll(async () => {
    await ctx.close()
  })
  beforeEach(async () => {
    await ctx.db.truncateAll()
    const workspace = await ctx.prisma.workspace.create({
      data: {
        name: '[Exemple] Espace',
        decideTogether: false,
        members: {
          create: [
            {
              handle: 'richard',
              displayName: 'Richard',
              email: richard.email,
              role: 'owner',
            },
            {
              handle: 'alice',
              displayName: 'Alice',
              email: alice.email,
              role: 'member',
            },
          ],
        },
      },
      include: { members: true },
    })
    workspaceId = workspace.id
    me = workspace.members.find(m => m.handle === 'richard')?.id as string
    other = workspace.members.find(m => m.handle === 'alice')?.id as string
    a = await create({
      title: '[Exemple] A',
      price: 214_000,
      url: 'https://www.leboncoin.fr/ad/ventes_immobilieres/0000000101',
      sellerName: '[Exemple] Agence Un',
      portalPhotos: [photo('a1')],
      location: { ...place(-0.61, 44.85, 'district'), district: 'Caudéran' },
    })
    b = await create({
      title: '[Exemple] B',
      price: 209_000,
      url: 'https://www.seloger.com/annonces/achat/appartement/bordeaux-33/exemple/0000000202.htm',
      sellerName: '[Exemple] Agence Deux',
      portalPhotos: [photo('b1')],
      location: {
        ...place(-0.58, 44.83, 'street'),
        addressRaw: '1 rue de l’Exemple',
      },
    })
    c = await create({
      title: '[Exemple] C',
      price: 216_000,
      url: 'https://www.bienici.com/annonce/vente/bordeaux/appartement/0000000303',
      sellerName: '[Exemple] Agence Un',
      portalPhotos: [photo('c1')],
      location: {
        ...place(-0.57, 44.84, 'exact'),
        addressRaw: '3 rue de l’Exemple',
      },
    })
    await ctx.prisma.duplicatePair.deleteMany({})
    await ctx.prisma.listing.update({
      where: { id: a },
      data: { status: 'to_visit' },
    })
    await ctx.prisma.listing.updateMany({
      data: { locationPlacement: Prisma.DbNull },
    })
  })

  describe('annuler', () => {
    it('refuse d’annuler une fusion tant qu’une plus récente tient, sans rien abîmer', async () => {
      const before = await facts(a)
      const [first, second] = await mergeAll(a, [b, c])
      const merged = await facts(a)
      const refused = await post(`/listing-merges/${first?.id}/undo`).expect(
        409
      )
      expect(refused.body.message).toContain('[Exemple] C')
      await post('/listing-merges/undo', { mergeIds: [first?.id] }).expect(409)
      expect(await facts(a)).toEqual(merged)
      // Dans l'ordre, la fiche gardée redevient ce qu'elle était.
      await post(`/listing-merges/${second?.id}/undo`).expect(200)
      await post(`/listing-merges/${first?.id}/undo`).expect(200)
      expect(await facts(a)).toEqual(before)
    })

    it('un groupe s’annule d’un coup, quel que soit l’ordre envoyé, et deux envois ensemble n’en font qu’un', async () => {
      const before = await facts(a)
      const mergeIds = (await mergeAll(a, [b, c])).map(m => m.id)
      const answers = await Promise.all([
        post('/listing-merges/undo', { mergeIds }),
        post('/listing-merges/undo', { mergeIds: [...mergeIds].reverse() }),
        post('/listing-merges/undo', { mergeIds }),
      ])
      expect(answers.map(r => r.status)).toEqual([200, 200, 200])
      expect(await facts(a)).toEqual(before)
      expect(
        await ctx.prisma.activityLog.count({
          where: { action: 'listing.unmerged' },
        })
      ).toBe(2)
    })

    it('rend son prix à une fiche sans lien', async () => {
      const n = await create({
        title: '[Exemple] N',
        price: 230_000,
        url: null,
      })
      await ctx.prisma.listing.update({
        where: { id: n },
        data: { fieldSources: { price: { source: 'listing' } } },
      })
      const [merge] = await mergeAll(n, [b])
      expect((await facts(n)).price).toBe(209_000)
      await post(`/listing-merges/${merge?.id}/undo`).expect(200)
      expect((await facts(n)).price).toBe(230_000)
    })
  })

  describe('le prix de la fiche gardée', () => {
    const priceOf = async (id: string) => {
      const item = await read(`/listings/${id}`)
      return {
        price: item.listing.price,
        source: item.listing.fieldSources.price?.source ?? null,
        events: item.priceEvents.map(
          (e: { oldPrice: number | null; newPrice: number }) => [
            e.oldPrice,
            e.newPrice,
          ]
        ),
      }
    }
    const typed = (id: string) =>
      ctx.prisma.listing.update({
        where: { id },
        data: { price: 220_000, fieldSources: { price: { source: 'user' } } },
      })
    const mergeWith = (body: object) =>
      post(`/listings/${a}/merge-group`, { absorbedIds: [b], ...body })

    it('un prix saisi par un membre reste, sauf si l’autre est choisi', async () => {
      await typed(a)
      const before = await priceOf(a)
      await mergeWith({}).expect(200)
      expect(await priceOf(a)).toEqual(before)
    })

    it('le prix choisi vient avec sa provenance, et « Annuler » n’en laisse rien', async () => {
      await typed(a)
      const before = await priceOf(a)
      const res = await mergeWith({ choices: { price: b } }).expect(200)
      const merged = await priceOf(a)
      expect(merged.price).toBe(209_000)
      expect(merged.source).toBe((await priceOf(b)).source)
      await post('/listing-merges/undo', {
        mergeIds: res.body.merges.map((m: { id: string }) => m.id),
      }).expect(200)
      expect(await priceOf(a)).toEqual(before)
    })

    it('garder son prix le garde, à l’annulation aussi', async () => {
      const before = await priceOf(a)
      const res = await mergeWith({ choices: { price: a } }).expect(200)
      expect(await priceOf(a)).toEqual(before)
      await post('/listing-merges/undo', {
        mergeIds: res.body.merges.map((m: { id: string }) => m.id),
      }).expect(200)
      expect(await priceOf(a)).toEqual(before)
    })

    it('un prix changé depuis la fusion n’est pas repris en arrière', async () => {
      const res = await mergeWith({}).expect(200)
      await post(`/listings/${a}/price-events`, { newPrice: 201_000 })
      await post('/listing-merges/undo', {
        mergeIds: res.body.merges.map((m: { id: string }) => m.id),
      }).expect(200)
      expect((await priceOf(a)).events).toContainEqual([209_000, 201_000])
    })

    it('l’aperçu annonce le prix, et la fusion à deux le laisse choisir', async () => {
      const preview = await read(`/listings/${a}/merge-preview?with=${b}`)
      expect(preview.price).toMatchObject({
        kept: 214_000,
        other: 209_000,
        takeOther: true,
      })
      const res = await post(`/listings/${a}/merge`, {
        absorbedId: b,
        takePrice: false,
      }).expect(200)
      expect(res.body.priceText).toContain('Prix gardé')
      expect((await priceOf(a)).price).toBe(214_000)
    })
  })

  describe('ce qui reste après la suppression des absorbées', () => {
    const opinion = (listingId: string, memberId: string, text: string) =>
      ctx.prisma.opinion.create({
        data: {
          listingId,
          memberId,
          text,
          rating: 3,
          scores: {
            create: [{ criterionKey: 'quiet', score: 2, word: 'bus' }],
          },
        },
      })

    it('garde les avis non repris dans celui de leur auteur, sans rien révéler', async () => {
      await opinion(a, me, 'Avis A')
      await opinion(b, me, 'Humidité dans la cave')
      await opinion(c, me, 'Avis C')
      await opinion(b, other, 'Secret d’Alice')
      await opinion(a, other, 'Alice sur A')
      const mergeIds = (await mergeAll(a, [b, c])).map(m => m.id)
      const mine = async () =>
        (
          await ctx.prisma.opinion.findUniqueOrThrow({
            where: { listingId_memberId: { listingId: a, memberId: me } },
          })
        ).text
      const text = await mine()
      expect(text).toContain('Avis A')
      expect(text).toContain('Humidité dans la cave')
      expect(text).toContain('[Exemple] B')
      expect(text).toContain('3/5')
      expect(text).toContain('Avis C')
      expect(text).not.toContain('Alice')
      expect(await mergedJournal()).not.toContain('Humidité')
      expect(await mergedJournal()).not.toContain('Secret')

      await post('/listing-merges/undo', { mergeIds }).expect(200)
      expect(await mine()).toBe('Avis A')

      await mergeAll(a, [b, c])
      await purge()
      expect(await mine()).toBe(text)
    })

    it('ne montre pas un avis masqué, recopié ou non', async () => {
      // L'avis à l'aveugle est la règle par défaut ; Richard n'a rien noté.
      await opinion(a, other, 'Alice sur A')
      await opinion(b, other, 'Secret d’Alice')
      await mergeAll(a, [b])
      const seen = JSON.stringify(await read(`/listings/${a}/opinions`))
      expect(seen).not.toContain('Secret')
      expect(JSON.stringify(await read(`/listings/${a}`))).not.toContain(
        'Secret'
      )
      expect(
        JSON.stringify(await read(`/listings/${a}/opinions`, alice))
      ).toContain('Secret')
    })

    it('complète le contact de la même agence, annonce celui d’une autre, sans l’écrire au journal', async () => {
      const contact = (listingId: string, data: object) =>
        ctx.prisma.listingContact.create({
          data: { workspaceId, listingId, ...data },
        })
      await contact(a, { phone: '05 00 00 00 01' })
      await contact(b, {
        phone: '05 00 00 00 02',
        email: 'deux@exemple.invalid',
      })
      await contact(c, { phone: '05 00 00 00 03', email: 'un@exemple.invalid' })
      const preview = await read(`/listings/${a}/merge-preview?with=${b}`)
      expect(preview.leftBehind.join(' ')).toContain('contact')
      expect(JSON.stringify(preview)).not.toContain('05 00')
      const mergeIds = (await mergeAll(a, [b, c])).map(m => m.id)
      const kept = () =>
        ctx.prisma.listingContact.findUniqueOrThrow({ where: { listingId: a } })
      expect(await kept()).toMatchObject({
        phone: '05 00 00 00 01',
        email: 'un@exemple.invalid',
      })
      const journal = await mergedJournal()
      expect(journal).not.toContain('05 00')
      expect(journal).not.toContain('exemple.invalid')
      expect(journal).toContain('Contact')
      const rows = await ctx.prisma.listingMerge.findMany()
      expect(JSON.stringify(rows)).not.toContain('un@exemple.invalid')
      await post('/listing-merges/undo', { mergeIds }).expect(200)
      expect((await kept()).email).toBeNull()
      // Effacer le contact l'efface aussi des fiches fusionnées ici.
      await mergeAll(a, [b, c])
      await send('delete', `/listings/${a}/contact`).expect(204)
      expect(await ctx.prisma.listingContact.count()).toBe(0)
    })

    it('recopie les travaux et la phase 2, et les rend à l’annulation', async () => {
      const works = (listingId: string, notes: string, label: string) =>
        ctx.prisma.renovation.create({
          data: {
            listingId,
            active: true,
            notes,
            items: { create: [{ label, amount: 5000, position: 0 }] },
          },
        })
      await works(a, 'Peinture à refaire', 'Peinture')
      await works(b, 'Cuisine à changer', 'Cuisine')
      for (const [listingId, data] of [
        [a, { notes: 'Bail court', demand: 'weak' }],
        [
          b,
          {
            notes: 'Règlement vérifié',
            demand: 'strong',
            coOwnershipAllowsRental: 'yes',
          },
        ],
      ] as const) {
        await ctx.prisma.rentalPlan.upsert({
          where: { listingId },
          create: { listingId, ...data },
          update: data,
        })
      }
      const state = async () => {
        const { listing } = await read(`/listings/${a}`)
        return {
          renovation: listing.renovation,
          rentalPlan: listing.rentalPlan,
        }
      }
      const before = await state()
      const [merge] = await mergeAll(a, [b])
      const merged = await state()
      expect(merged.renovation.items).toHaveLength(1)
      expect(merged.renovation.notes).toContain('Peinture à refaire')
      expect(merged.renovation.notes).toContain('Cuisine à changer')
      expect(merged.renovation.notes).toMatch(/Cuisine : 5\s000\s€/)
      expect(merged.rentalPlan).toMatchObject({
        demand: 'weak',
        coOwnershipAllowsRental: 'yes',
      })
      expect(merged.rentalPlan.notes).toContain('Règlement vérifié')
      expect(await mergedJournal()).toContain('forte')

      await post(`/listing-merges/${merge?.id}/undo`).expect(200)
      expect(await state()).toEqual(before)

      await mergeAll(a, [b, c])
      await purge()
      expect((await state()).renovation).toEqual(merged.renovation)
    })
  })

  describe('écrire sur une fiche fusionnée', () => {
    it('refuse partout, en disant quelle fiche est suivie', async () => {
      const task = await ctx.prisma.task.create({
        data: { listingId: b, label: 'Appeler', origin: 'manual' },
      })
      await ctx.prisma.task.create({
        data: { listingId: a, label: 'Appeler', origin: 'manual' },
      })
      await mergeAll(a, [b])
      const at = new Date().toISOString()
      const writes: [Parameters<typeof send>[0], string, object][] = [
        ['post', 'offers', { amount: 200_000 }],
        ['post', 'visits', { visitedAt: at, report: 'Cave humide' }],
        ['post', 'price-events', { newPrice: 190_000 }],
        ['put', 'opinions/me', { rating: 4, text: 'Bien' }],
        ['post', 'opinions/reveal', {}],
        ['post', 'tasks', { label: 'Rappeler' }],
        ['patch', `tasks/${task.id}`, { done: true }],
        ['delete', `tasks/${task.id}`, {}],
        ['put', 'contact', { phone: '05 00 00 00 09' }],
        ['post', 'rent-comparables', { rent: 700, surface: 45 }],
        ['put', 'cover', { photoId: null }],
        ['post', 'geocode', {}],
        ['post', 'dpe/search', {}],
        [
          'post',
          'checks',
          { observed: { online: true }, expectedUpdatedAt: at },
        ],
        ['patch', '', { notes: 'x' }],
      ]
      for (const [method, path, body] of writes) {
        const answer = await send(
          method,
          `/listings/${b}${path ? `/${path}` : ''}`,
          body
        )
        expect([path, answer.status]).toEqual([path, 409])
        expect(answer.body.message).toContain('fusionnée dans « [Exemple] A »')
        expect(answer.body.mergedIntoId).toBe(a)
      }
      const scenario = await post('/scenarios', {
        listingId: b,
        name: 'Prix bas',
        overrides: {},
      })
      expect(scenario.status).toBe(409)
      // Les lectures marchent toujours.
      await read(`/listings/${b}/visits`)
      await read(`/listings/${b}/opinions`)
      expect(await ctx.prisma.visit.count()).toBe(0)
      expect(await ctx.prisma.offer.count()).toBe(0)
    })

    it('ne bouge pas la date d’une visite ou d’un avis repris : la file hors ligne passe', async () => {
      const visit = await ctx.prisma.visit.create({
        data: { listingId: b, visitedAt: new Date(), createdById: me },
      })
      const mine = await ctx.prisma.opinion.create({
        data: { listingId: b, memberId: me, text: 'Avis B', rating: 3 },
      })
      await mergeAll(a, [b])
      const visitAfter = await ctx.prisma.visit.findUniqueOrThrow({
        where: { id: visit.id },
      })
      expect(visitAfter.listingId).toBe(a)
      expect(visitAfter.updatedAt).toEqual(visit.updatedAt)
      const opinionAfter = await ctx.prisma.opinion.findUniqueOrThrow({
        where: { id: mine.id },
      })
      expect(opinionAfter.listingId).toBe(a)
      expect(opinionAfter.updatedAt).toEqual(mine.updatedAt)
    })

    it('refuse « deux biens différents » pour une fiche déjà fusionnée', async () => {
      await mergeAll(a, [b])
      const refused = await post('/duplicates/distinct', {
        pairs: [{ listingId: b, otherId: c }],
      }).expect(409)
      expect(refused.body.message).toContain('[Exemple] A')
      expect(
        await ctx.prisma.duplicatePair.count({
          where: duplicatePairOf(b, c),
        })
      ).toBe(0)
    })
  })
})
