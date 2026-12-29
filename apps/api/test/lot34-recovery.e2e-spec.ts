/**
 * Lot 34 (ADR 0052) : ce qui arrive quand la reprise des brouillons ou un
 * enregistrement est interrompu, quand deux lectures se croisent, et quand on
 * revient à la version d'avant. Données fictives.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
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
import { Prisma } from '../src/generated/prisma'
import { FoundListingsService } from '../src/listings/found-listings.service'
import { LegacyDraftsService } from '../src/listings/legacy-drafts.service'
import { createE2eApp, e2eIdentity } from './e2e-app'
import type { E2eContext } from './e2e-app'

const richard = e2eIdentity('richard')
const ALL = 'fit=in,to_confirm,margin,out'

describe('Lot 34 : interruptions et reprises (e2e)', () => {
  let ctx: E2eContext
  let workspaceId: string
  let memberId: string
  let found: FoundListingsService
  let legacy: LegacyDraftsService
  const api = () => request(ctx.server)
  const get = async (url: string) =>
    (await api().get(url).set(ctx.auth(richard)).expect(200)).body
  const post = async (url: string, body: object, status = 200) =>
    (await api().post(url).set(ctx.auth(richard)).send(body).expect(status))
      .body

  const input = (over: object = {}) =>
    ListingInputSchema.parse({
      title: '[Exemple] T3 62 m², balcon',
      price: 172_000,
      surface: 62,
      dpeClass: 'C',
      description: 'Exemple fictif : balcon plein sud.',
      sellerType: 'agency',
      sellerName: '[Exemple] Agence du port',
      portalPhotos: ['https://img.exemple.invalid/1.jpg'],
      location: { commune: 'Bordeaux' },
      ...over,
    })
  const draft = async (
    over: Partial<Prisma.ListingDraftUncheckedCreateInput> = {}
  ): Promise<string> => {
    const row = await ctx.prisma.listingDraft.create({
      data: {
        workspaceId,
        origin: 'exploration',
        extractedBy: 'claude',
        portal: 'leboncoin',
        input: input() as unknown as Prisma.InputJsonValue,
        ...over,
      },
    })
    return row.id
  }
  const criterion = (priceMax: number) =>
    post(
      '/search-criteria',
      { name: 'Budget', filters: { priceMax }, active: true },
      201
    )
  const passing = () =>
    new Prisma.PrismaClientKnownRequestError('Transaction expirée', {
      code: 'P2028',
      clientVersion: 'test',
    })
  /** Enregistrée il y a plus d'une minute : son enregistrement est fini, ou coupé. */
  const age = (id: string) =>
    ctx.db.query(
      `UPDATE app.listings SET updated_at = now() - interval '5 minutes' WHERE id = $1`,
      [id]
    )

  beforeAll(async () => {
    ctx = await createE2eApp([richard])
    found = ctx.app.get(FoundListingsService)
    legacy = ctx.app.get(LegacyDraftsService)
  })
  afterAll(async () => {
    await ctx?.close()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })
  beforeEach(async () => {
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
      include: { members: true },
    })
    workspaceId = workspace.id
    memberId = workspace.members[0]?.id as string
    await get('/workspace')
  })

  it('deux pannes passagères : le brouillon reste entier, puis la fiche est complète', async () => {
    const id = await draft()
    const transaction = vi
      .spyOn(ctx.prisma, '$transaction')
      .mockRejectedValueOnce(passing())
      .mockRejectedValueOnce(passing())
    expect(await legacy.ensure(workspaceId)).toMatchObject({
      converted: 0,
      failed: [],
      finished: false,
    })
    // Avant un tri, une reprise inachevée est refusée plutôt qu'ignorée.
    await expect(
      legacy.ensure(workspaceId, { complete: true })
    ).rejects.toThrow('en cours de reprise')
    expect(transaction).toHaveBeenCalledTimes(2)
    expect(await ctx.prisma.listing.count()).toBe(0)

    expect((await get(`/listings/${id}`)).listing).toMatchObject({
      surface: 62,
      dpeClass: 'C',
      sellerName: '[Exemple] Agence du port',
      description: 'Exemple fictif : balcon plein sud.',
      portalPhotos: ['https://img.exemple.invalid/1.jpg'],
    })
  })

  it('une donnée refusée, puis une panne : la fiche n’est ni réduite ni abandonnée', async () => {
    const id = await draft()
    vi.spyOn(ctx.prisma, '$transaction')
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('hors bornes', {
          code: 'P2020',
          clientVersion: 'test',
        })
      )
      .mockRejectedValueOnce(passing())
    expect(await legacy.convert(workspaceId, 'read')).toMatchObject({
      converted: 0,
      failed: [],
      finished: false,
    })
    expect(await legacy.convert(workspaceId)).toMatchObject({ converted: 1 })
    expect((await get(`/listings/${id}`)).listing.surface).toBe(62)
  })

  it('coupée avant l’adéquation : « à confirmer », comparée avant d’être gardée d’un coup', async () => {
    await criterion(100_000)
    const id = await draft()
    const settle = vi
      .spyOn(found, 'settle')
      .mockImplementation(() => Promise.resolve())
    await get('/listings')
    const cut = await get(`/listings/${id}`)
    expect(cut.criteriaFit).toMatchObject({
      level: 'to_confirm',
      reasons: ['pas encore comparée aux critères'],
    })
    // Le calcul échoue encore : l'annonce est sautée, pas gardée.
    expect(await post('/decisions/keep-in-criteria', {})).toMatchObject({
      kept: [],
      skipped: 1,
    })
    settle.mockRestore()
    // Il réussit : trop chère, elle est hors critères.
    expect(await post('/decisions/keep-in-criteria', {})).toMatchObject({
      kept: [],
      skipped: 1,
    })
    expect((await get(`/listings/${id}`)).criteriaFit.level).toBe('out')
  })

  it('un enregistrement coupé est repris à une lecture suivante', async () => {
    await criterion(500_000)
    const prepared = await found.prepare({
      input: input(),
      placement: null,
      duplicates: [],
      warnings: [],
      url: null,
      origin: 'email',
      extractedBy: 'parser',
      receivedAt: new Date(),
    })
    const { id } = await ctx.prisma.$transaction(tx =>
      found.create(tx, { workspaceId, id: null }, prepared, {
        channel: 'system',
      })
    )
    const level = async () =>
      (await ctx.prisma.listing.findUniqueOrThrow({ where: { id } }))
        .criteriaFitLevel
    // Toute récente : son enregistrement se termine peut-être.
    await found.resume(workspaceId)
    expect(await level()).toBeNull()
    await age(id)
    // Une fois par minute au plus, puis reprise.
    await found.resume(workspaceId)
    expect(await level()).toBeNull()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000)
    await get('/listings')
    vi.restoreAllMocks()
    expect(await level()).toBe('in')
  })

  it('une lecture n’attend pas la conversion d’une autre', async () => {
    await draft()
    let release = () => {}
    const held = new Promise<void>(resolve => (release = resolve))
    let locked = () => {}
    const ready = new Promise<void>(resolve => (locked = resolve))
    const other = ctx.prisma.$transaction(
      async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`legacy_drafts:${workspaceId}`}))`
        locked()
        await held
      },
      { timeout: 20_000 }
    )
    await ready
    const started = Date.now()
    const list = await get(`/listings?status=to_validate&${ALL}`)
    expect(list.items).toHaveLength(0)
    expect(Date.now() - started).toBeLessThan(3000)
    // Incomplètes, la liste et les compteurs le disent : l'interface relit.
    expect(list.catchingUp).toBe(true)
    expect((await get('/decisions/overview')).catchingUp).toBe(true)
    release()
    await other
    const after = await get(`/listings?status=to_validate&${ALL}`)
    expect(after.items).toHaveLength(1)
    // Tout est repris et comparé : plus rien à relire.
    expect(after).not.toHaveProperty('catchingUp')
    expect(await get('/decisions/overview')).not.toHaveProperty('catchingUp')
  })

  it('un brouillon corrigé pendant la préparation est repris avec sa correction', async () => {
    const id = await draft()
    const prepare = found.prepare.bind(found)
    vi.spyOn(found, 'prepare').mockImplementationOnce(async item => {
      const read = await prepare(item)
      await ctx.prisma.listingDraft.update({
        where: { id },
        data: {
          input: input({ price: 165_000 }) as unknown as Prisma.InputJsonValue,
        },
      })
      return read
    })
    expect(await legacy.convert(workspaceId, 'read')).toMatchObject({
      converted: 0,
      finished: false,
    })
    expect((await get(`/listings/${id}`)).listing.price).toBe(165_000)
  })

  it('la reprise n’est pas une écriture de Claude', async () => {
    const exploration = await ctx.prisma.exploration.create({
      data: {
        workspaceId,
        authorId: memberId,
        runKey: randomUUID(),
        startedAt: new Date(),
        finishedAt: new Date(),
        summary: 'Exploration fictive',
      },
    })
    const id = await draft({ explorationId: exploration.id })
    await get('/listings')
    expect((await get('/activity/claude')).members).toEqual([])
    expect(
      await ctx.prisma.activityLog.findFirst({
        where: { listingId: id, action: 'listing.found' },
      })
    ).toMatchObject({ channel: 'system' })
  })

  it('une écartée jamais gardée n’absorbe pas une annonce suivie', async () => {
    const id = await draft({ status: 'dismissed', dismissReason: 'Trop loin' })
    await get('/listings')
    const tracked = await post(
      '/listings',
      {
        title: '[Exemple] suivie',
        price: 260_000,
        location: { commune: 'Talence' },
        status: 'to_visit',
      },
      201
    )
    const refused = await post(
      `/listings/${id}/merge`,
      { absorbedId: tracked.listing.id },
      409
    )
    expect(refused.message).toContain('garde plutôt la fiche suivie')
  })

  it('annuler une fusion rend à l’écartée qui l’avait écartée, et quand', async () => {
    const decidedAt = new Date('2026-11-12T10:00:00.000Z')
    const id = await draft({
      status: 'dismissed',
      dismissReason: 'Trop loin',
      decidedAt,
      decidedById: memberId,
    })
    const other = await draft({
      input: input({ title: '[Exemple] même bien' }) as object,
    })
    await get('/listings')
    const { merge } = await post(`/listings/${other}/merge`, {
      absorbedId: id,
    })
    await post(`/listing-merges/${merge.id}/undo`, {})
    expect(
      await ctx.prisma.listingDraft.findUniqueOrThrow({ where: { id } })
    ).toMatchObject({
      status: 'accepted',
      listingId: id,
      decidedAt,
      decidedById: memberId,
    })
  })

  it('le retour arrière de l’ADR 0052 ne laisse rien que l’ancienne version refuse', async () => {
    const id = await draft()
    const other = await draft()
    const absorbed = await draft()
    await get('/listings')
    await post(`/listings/${id}/merge`, { absorbedId: absorbed })
    await ctx.prisma.workspace.update({
      where: { id: workspaceId },
      data: { decideTogether: true },
    })
    await ctx.prisma.decisionProposal.create({
      data: {
        workspaceId,
        listingId: id,
        authorId: memberId,
        choice: 'keep',
        fromStatus: 'to_validate',
      },
    })
    await ctx.prisma.listingCheck.create({
      data: {
        workspaceId,
        listingId: id,
        checkedAt: new Date(),
        channel: 'web',
        outcome: 'unchanged',
        summary: 'Exemple',
        suggestedStatus: 'to_validate',
      },
    })
    await ctx.prisma.searchCriteria.create({
      data: {
        workspaceId,
        name: 'À valider',
        filters: { statuses: ['to_validate'], priceMax: 200_000 },
      },
    })
    await ctx.prisma.listingDraft.update({
      where: { id },
      data: { duplicates: [{ listingId: other, status: 'to_validate' }] },
    })

    /** Où la valeur se lit encore, le journal à part (texte affiché tel quel). */
    const places = async (): Promise<string[]> => {
      const columns = await ctx.db.query<{
        table_name: string
        column_name: string
      }>(
        `SELECT table_name, column_name FROM information_schema.columns
         JOIN information_schema.tables USING (table_schema, table_name)
         WHERE table_schema = 'app' AND table_type = 'BASE TABLE'
           AND table_name <> 'activity_logs'
           AND (data_type IN ('json', 'jsonb', 'text', 'ARRAY') OR udt_name = 'ListingStatus')`,
        []
      )
      const hits: string[] = []
      for (const c of columns) {
        const rows = await ctx.db.query(
          `SELECT 1 FROM app."${c.table_name}" WHERE "${c.column_name}"::text LIKE '%to_validate%' LIMIT 1`,
          []
        )
        if (rows.length) hits.push(`${c.table_name}.${c.column_name}`)
      }
      return hits.sort()
    }
    expect(await places()).toEqual([
      'decision_proposals.from_status',
      'listing_checks.suggested_status',
      'listing_drafts.duplicates',
      'listing_merges.moved',
      'listings.status',
      'search_criteria.filters',
    ])

    const adr = readFileSync(
      path.join(
        __dirname,
        '../../../docs/decisions/0052-annonces-a-valider.md'
      ),
      'utf8'
    )
    const sql = /```sql\n([\s\S]*?)```/.exec(adr)?.[1]
    if (!sql) throw new Error('SQL de retour arrière introuvable')
    await ctx.prisma.$transaction(
      sql
        .replace(/^--.*$/gm, '')
        .split(';')
        .map(s => s.trim())
        .filter(s => s && s !== 'BEGIN' && s !== 'COMMIT')
        .map(s => ctx.prisma.$executeRawUnsafe(s))
    )
    expect(await places()).toEqual([])
    expect(await ctx.prisma.decisionProposal.findFirstOrThrow()).toMatchObject({
      fromStatus: null,
      state: 'stale',
    })
    expect(
      await ctx.prisma.listing.count({
        where: { neverKept: true, status: 'to_study' },
      })
    ).toBe(2)
  })
})
