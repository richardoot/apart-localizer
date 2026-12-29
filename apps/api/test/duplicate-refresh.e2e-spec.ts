/**
 * Lot 35 (ADR 0053) sur PostGIS réel : les doublons se cherchent aussi après
 * coup. Une correction qui rapproche deux fiches pose la question, une
 * correction qui les éloigne la retire ; une paire tranchée ou déjà vue ne
 * revient pas. Le tri de la base garde un lien ou une référence en commun
 * même quand le prix n'a plus rien à voir. Données fictives.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { ListingInputSchema } from '@apart/contracts'
import { DuplicatesService } from '../src/listings/duplicates.service'
import { createE2eApp, e2eIdentity } from './e2e-app'
import type { E2eContext } from './e2e-app'

const richard = e2eIdentity('richard')

const FIRST = {
  title: '[Exemple] T3 loggia',
  price: 234_567,
  surface: 71.5,
  rooms: 3,
  floor: 2,
  url: 'https://www.bienici.com/annonce/exemple-1-9900500',
  sellerType: 'agency',
  sellerName: '[Exemple] Agence du Parc',
  sellerReference: 'PRC-9900500',
  location: { commune: 'Talence' },
}

/** La même annonce, lue sans surface ni prix juste : rien ne la rapproche encore. */
const SECOND = {
  title: '[Exemple] Appartement lumineux',
  price: 301_000,
  surface: 88,
  rooms: 3,
  url: 'https://www.pap.fr/annonces/appartement-exemple-r9900501',
  location: { commune: 'Talence' },
}

describe('Lot 35 : les doublons cherchés après coup (e2e)', () => {
  let ctx: E2eContext
  let firstId: string
  let secondId: string

  const post = (path: string, body: object) =>
    request(ctx.server).post(path).set(ctx.auth(richard)).send(body)
  const patch = (id: string, body: object) =>
    request(ctx.server)
      .patch(`/listings/${id}`)
      .set(ctx.auth(richard))
      .send(body)
      .expect(200)
  const pairs = () => ctx.prisma.duplicatePair.findMany()
  const create = async (body: object) =>
    (await post('/listings', body).expect(201)).body.listing.id as string

  beforeAll(async () => {
    ctx = await createE2eApp([richard])
  })

  afterAll(async () => {
    await ctx.close()
  })

  beforeEach(async () => {
    await ctx.db.truncateAll()
    await ctx.prisma.workspace.create({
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
    firstId = await create(FIRST)
    secondId = await create(SECOND)
    expect(await pairs()).toEqual([])
  })

  it('corriger la surface et le prix pose la question, sur les deux fiches', async () => {
    const updated = await patch(secondId, { price: 234_567, surface: 71.5 })
    expect(updated.body.duplicateQuestions).toEqual([
      expect.objectContaining({ otherId: firstId, askedChannel: 'system' }),
    ])
    const first = await request(ctx.server)
      .get(`/listings/${firstId}`)
      .set(ctx.auth(richard))
      .expect(200)
    expect(first.body.duplicateQuestions).toHaveLength(1)
    // Une seconde correction ne repose pas la même question.
    await patch(secondId, { floor: 2 })
    expect(await pairs()).toHaveLength(1)
  })

  it('une correction qui les éloigne retire la question', async () => {
    await patch(secondId, { price: 234_567, surface: 71.5 })
    await patch(secondId, { surface: 41, rooms: 2 })
    expect(await pairs()).toEqual([])
  })

  it('une paire déclarée distincte ne revient jamais', async () => {
    await patch(secondId, { price: 234_567, surface: 71.5 })
    await post(`/listings/${secondId}/duplicate-distinct`, {
      otherId: firstId,
    }).expect(200)
    const updated = await patch(secondId, { floor: 2, rooms: 3 })
    expect(updated.body.duplicateQuestions).toEqual([])
    await patch(firstId, { notes: 'Relue', floor: 2, dpeClass: 'C' })
    expect((await pairs()).map(p => p.verdict)).toEqual(['distinct'])
  })

  it('« Créer quand même » : la ressemblance déjà vue n’est pas redemandée', async () => {
    const twinId = await create({
      ...SECOND,
      url: null,
      price: 234_567,
      surface: 71.5,
      ignoreDuplicates: true,
    })
    await patch(twinId, { floor: 2 })
    await patch(firstId, { dpeClass: 'C' })
    expect(await pairs()).toEqual([])
  })

  it('même agence et même référence entre deux fiches enregistrées : une question aussi', async () => {
    await patch(secondId, {
      sellerType: 'agency',
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: 'PRC 9900500',
    })
    expect(await pairs()).toEqual([
      expect.objectContaining({ verdict: 'pending' }),
    ])
  })

  it('entre deux fiches archivées, aucune question', async () => {
    await ctx.prisma.listing.updateMany({
      data: { status: 'discarded', discardReason: 'Trop loin' },
    })
    await patch(secondId, { price: 234_567, surface: 71.5 })
    expect(await pairs()).toEqual([])
  })

  it('le tri de la base garde un lien ou une référence en commun, et l’historique des prix', async () => {
    const service = ctx.app.get(DuplicatesService)
    const workspace = await ctx.prisma.workspace.findFirstOrThrow()
    const ids = async (input: object) =>
      (
        await service.findForInput(
          { workspaceId: workspace.id },
          ListingInputSchema.parse({ title: '[Exemple]', ...input })
        )
      ).map(d => d.listingId)
    expect(
      await ids({
        price: 900_000,
        surface: 200,
        url: 'https://www.bienici.com/annonce/vente/talence/appartement/3pieces/exemple-1-9900500',
      })
    ).toEqual([firstId])
    expect(
      await ids({
        price: 900_000,
        sellerName: '[Exemple] Agence du Parc',
        sellerReference: 'PRC9900500',
      })
    ).toEqual([firstId])
    expect(await ids({ price: 900_000, surface: 200 })).toEqual([])

    // Baissé depuis : l'ancien prix reste un indice.
    await patch(firstId, { price: 215_000 })
    const [seen] = await service.findForInput(
      { workspaceId: workspace.id },
      ListingInputSchema.parse({
        title: '[Exemple]',
        price: 234_567,
        surface: 71.5,
        location: { commune: 'Talence' },
      })
    )
    expect(seen?.score).toBeGreaterThanOrEqual(0.7)
  })
})
