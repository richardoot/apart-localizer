/**
 * Lot 34 (ADR 0052) : une annonce à valider est une vraie annonce, sans peser
 * sur les annonces suivies. Trente candidats enregistrés sans appel à
 * l'ADEME, complétés à la première ouverture ; absente des tâches, de « Ce
 * qui a changé », des questions aux agences, de l'export et des compteurs du
 * suivi ; une seule notification. Données fictives.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import request from 'supertest'
import {
  createE2eApp,
  e2eIdentity,
  NO_DPE_RESULT,
  NO_GEOCODE_RESULT,
} from './e2e-app'
import type { E2eContext } from './e2e-app'
import { DuplicatesService } from '../src/listings/duplicates.service'

const richard = e2eIdentity('richard')
const chloe = e2eIdentity('chloe')
const ALL = 'fit=in,to_confirm,margin,out'

describe('Lot 34 : annonces à valider (e2e)', () => {
  let ctx: E2eContext
  const api = () => request(ctx.server)
  const get = async (path: string, as = richard) =>
    (await api().get(path).set(ctx.auth(as)).expect(200)).body

  async function record(count: number): Promise<string[]> {
    const res = await api()
      .post('/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .set('Content-Type', 'application/json')
      .set(ctx.auth(richard))
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'record_exploration',
          arguments: {
            runKey: '0b9e8c3e-2f4a-4c71-9a55-3a1f0d2c3401',
            startedAt: '2026-11-18T09:00:00.000Z',
            finishedAt: '2026-11-18T09:10:00.000Z',
            portals: [{ portal: 'pap', status: 'read', count }],
            candidates: Array.from({ length: count }, (_, i) => ({
              url: `https://www.pap.fr/annonces/appartement-r0000034${String(i).padStart(2, '0')}`,
              portal: 'pap',
              title: `[Exemple] Appartement ${i}`,
              price: 150_000 + i * 7_000,
              surface: 30 + i * 3,
              rooms: 1 + (i % 5),
              commune: 'Bordeaux',
              address: `${i + 1} rue Fictive`,
            })),
          },
        },
      })
    expect(res.body.result.isError).toBeFalsy()
    const rows = await ctx.prisma.listing.findMany({
      where: { status: 'to_validate' },
      select: { id: true },
      orderBy: { price: 'asc' },
    })
    return rows.map(row => row.id)
  }

  beforeAll(async () => {
    ctx = await createE2eApp([richard, chloe])
  })
  afterAll(async () => {
    await ctx?.close()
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
            {
              handle: 'chloe',
              displayName: 'Chloé',
              email: chloe.email,
              role: 'member',
            },
          ],
        },
      },
    })
    await get('/workspace')
    await get('/workspace', chloe)
  })

  it('trente candidats : appels externes bornés, complétés à la première ouverture', async () => {
    const geocode = vi.fn(NO_GEOCODE_RESULT)
    const ademe = vi.fn(NO_DPE_RESULT)
    ctx.geocoding.fetchImpl = geocode as never
    ctx.dpe.fetchImpl = ademe as never
    const ids = await record(30)
    expect(ids).toHaveLength(30)
    // Le tri cherche chaque adresse une fois (lot 16) ; l'enregistrement, rien.
    expect(geocode.mock.calls.length).toBeLessThan(40)
    expect(ademe).not.toHaveBeenCalled()

    const id = ids[0] as string
    expect(
      (await get(`/listings/${id}`)).listing.openDataContext?.dpe ?? null
    ).toBeNull()
    await api().post(`/listings/${id}/seen`).set(ctx.auth(richard)).expect(200)
    expect(
      (await get(`/listings/${id}`)).listing.openDataContext.dpe
    ).toMatchObject({ status: expect.any(String) })
    const calls = geocode.mock.calls.length + ademe.mock.calls.length
    await api().post(`/listings/${id}/seen`).set(ctx.auth(richard)).expect(200)
    expect(geocode.mock.calls.length + ademe.mock.calls.length).toBe(calls)
  })

  it('lot 37 : le tri complète une annonce une fois, sans la marquer vue, et rien d’autre', async () => {
    const geocode = vi.fn(NO_GEOCODE_RESULT)
    const ademe = vi.fn(NO_DPE_RESULT)
    ctx.geocoding.fetchImpl = geocode as never
    ctx.dpe.fetchImpl = ademe as never
    const ids = await record(3)
    const id = ids[0] as string
    const complete = async (as = richard) =>
      (
        await api()
          .post(`/listings/${id}/complete`)
          .set(ctx.auth(as))
          .expect(200)
      ).body
    const first = await complete()
    expect(first.listing.openDataContext.dpe).toMatchObject({
      status: expect.any(String),
    })
    expect(first.listing.status).toBe('to_validate')
    expect(first.neverKept).toBe(true)
    expect(first.isNewForMe).toBe(true)
    const calls = geocode.mock.calls.length + ademe.mock.calls.length
    await complete(chloe)
    expect(geocode.mock.calls.length + ademe.mock.calls.length).toBe(calls)
    // Les autres annonces du tri n'ont pas été touchées.
    expect(
      (await get(`/listings/${ids[2]}`)).listing.openDataContext?.dpe ?? null
    ).toBeNull()
  })

  it('les mêmes vues que les autres étapes : liste, filtres, tri, comparaison', async () => {
    const ids = await record(4)
    const cheap = await get(
      `/listings?status=to_validate&priceMax=160000&${ALL}`
    )
    expect(cheap.items).toHaveLength(2)
    expect(cheap.items[0].discovery.origin).toBe('exploration')
    const compared = await api()
      .post('/listings/compare')
      .set(ctx.auth(richard))
      .send({ listingIds: ids.slice(0, 2) })
      .expect(200)
    expect(JSON.stringify(compared.body)).toContain('[Exemple] Appartement 1')
  })

  it('ne pèse pas sur le suivi', async () => {
    const [id] = await record(5)
    expect((await get(`/listings?${ALL}`)).items).toEqual([])
    const everyStatus = 'status=to_validate,to_study,discarded'
    expect((await get(`/listings?${everyStatus}&${ALL}`)).items).toHaveLength(5)
    expect(
      (await get(`/listings?${everyStatus}&tracked=true&${ALL}`)).items
    ).toEqual([])
    expect(JSON.stringify(await get('/tasks/open'))).not.toContain('[Exemple]')
    expect((await get('/whats-new', chloe)).total).toBe(0)
    expect(JSON.stringify(await get('/agency-requests/pending'))).not.toContain(
      '[Exemple]'
    )
    expect(await ctx.prisma.task.count()).toBe(0)
    const started = await get('/workspace/getting-started')
    expect(JSON.stringify(started)).not.toContain('"listingCount":5')
    const doc = JSON.parse(
      (
        await api()
          .get('/export?format=json')
          .set(ctx.auth(richard))
          .expect(200)
      ).text
    )
    expect(doc.listings).toEqual([])
    // Une notification pour l'exploration, pas une par annonce.
    const bell = await get('/notifications', chloe)
    expect(bell.items).toHaveLength(1)
    const stages = (await get('/decisions/overview')).stages as {
      stage: string
      count: number
      outOfCriteria: number
    }[]
    expect(
      stages.map(s => [s.stage, s.count + s.outOfCriteria]).filter(s => s[1])
    ).toEqual([['a-valider', 5]])

    // Gardée, elle rejoint le suivi.
    await api()
      .post('/decisions')
      .set(ctx.auth(richard))
      .send({ target: { kind: 'listing', id }, choice: 'keep' })
      .expect(200)
    expect((await get(`/listings?${ALL}`)).items).toHaveLength(1)
    expect(await ctx.prisma.task.count()).toBeGreaterThan(0)
  })

  it('lot 35 : les questions « même bien ? » se posent dans le même enregistrement, et ne reviennent pas', async () => {
    const duplicates = ctx.app.get(DuplicatesService)
    const asked = vi.spyOn(duplicates, 'refreshQuestionsFor')
    const res = await api()
      .post('/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .set('Content-Type', 'application/json')
      .set(ctx.auth(richard))
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'record_exploration',
          arguments: {
            runKey: '0b9e8c3e-2f4a-4c71-9a55-3a1f0d2c3402',
            startedAt: '2026-11-18T09:00:00.000Z',
            finishedAt: '2026-11-18T09:10:00.000Z',
            portals: [{ portal: 'pap', status: 'read', count: 2 }],
            // Le même bien, lu sur deux portails.
            candidates: [
              ['https://www.pap.fr/annonces/appartement-r000003501', 'pap'],
              [
                'https://www.leboncoin.fr/ad/ventes_immobilieres/0000003502',
                'leboncoin',
              ],
            ].map(([url, portal]) => ({
              url,
              portal,
              title: '[Exemple] T3 loggia',
              price: 196_420,
              surface: 61.9,
              rooms: 3,
              floor: 2,
              commune: 'Talence',
            })),
          },
        },
      })
    expect(res.body.result.isError).toBeFalsy()
    // Une seule recherche pour tout l'enregistrement.
    expect(asked).toHaveBeenCalledTimes(1)
    asked.mockRestore()
    const pairs = await ctx.prisma.duplicatePair.findMany()
    expect(pairs).toEqual([expect.objectContaining({ verdict: 'pending' })])
    const [a, b] = [pairs[0]?.listingAId, pairs[0]?.listingBId]

    // Ce n'est pas la même : la garder ou l'ouvrir ne repose pas la question.
    await api()
      .post(`/listings/${a}/duplicate-distinct`)
      .set(ctx.auth(richard))
      .send({ otherId: b })
      .expect(200)
    await api()
      .post('/decisions')
      .set(ctx.auth(richard))
      .send({ target: { kind: 'listing', id: a }, choice: 'keep' })
      .expect(200)
    await api().post(`/listings/${b}/seen`).set(ctx.auth(richard)).expect(200)
    expect(await ctx.prisma.duplicatePair.findMany()).toEqual([
      expect.objectContaining({ verdict: 'distinct' }),
    ])
  })

  it('l’interface d’avant, encore installée, n’écrit rien de faux', async () => {
    const [first, second, third] = (await record(3)) as [string, string, string]
    const send = (method: 'post' | 'patch', path: string, body: object) =>
      api()[method](path).set(ctx.auth(richard)).send(body)
    const state = () =>
      ctx.prisma.listing.findMany({
        select: { id: true, status: true, neverKept: true },
        orderBy: { id: 'asc' },
      })
    const before = await state()
    // Elle lit encore ses brouillons, et ses listes ne montrent pas les annonces à valider.
    expect(await get('/listing-drafts?status=pending')).toHaveLength(3)
    expect((await get(`/listings?${ALL}`)).items).toHaveLength(0)
    // Ses anciennes routes n'existent plus : une erreur, aucune écriture.
    const gone = [
      ['patch', `/listing-drafts/${first}`, { status: 'dismissed' }],
      ['post', `/listing-drafts/${first}/accept`, {}],
      ['post', '/listing-drafts/accept-in-criteria', {}],
      ['post', `/listing-drafts/${first}/merge`, { listingId: second }],
      ['post', `/listing-drafts/${first}/distinct`, {}],
    ] as const
    for (const [method, path, body] of gone) {
      expect((await send(method, path, body)).status).toBe(404)
    }
    // « Ajouter » crée d'abord une annonce : le doublon est refusé.
    const draft = await get(`/listing-drafts/${first}`)
    const created = await send('post', '/listings', draft.listing)
    expect(created.status).toBe(409)
    expect(await state()).toEqual(before)

    // Le tri écrit une décision sur le « brouillon » : c'est l'annonce.
    const kept = await send('post', '/decisions', {
      target: { kind: 'draft', id: second },
      choice: 'keep',
    })
    const discarded = await send('post', '/decisions', {
      target: { kind: 'draft', id: third },
      choice: 'discard',
      reason: 'Trop loin',
    })
    expect([kept.status, discarded.status]).toEqual([200, 200])
    const status = new Map((await state()).map(row => [row.id, row.status]))
    expect(status.size).toBe(3)
    expect(status.get(second)).not.toBe('to_validate')
    expect(status.get(third)).toBe('discarded')
  })
})
