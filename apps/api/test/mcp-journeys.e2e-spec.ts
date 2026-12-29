/**
 * Lot 38 (ADR 0056) : les deux parcours du connecteur, déroulés par un agent
 * qui ne suit QUE ce que disent les réponses (`next`), par de vrais appels
 * JSON-RPC : trouver de nouvelles annonces (interruption, portail bloqué,
 * reprise), mettre à jour celles de l'espace (baisse, disparition, captcha,
 * champs manquants), « voici une adresse », questions « même bien ? ». À
 * chaque réponse : l'outil annoncé existe, ses arguments sont dans son
 * schéma, et rien d'obligatoire ne manque sans être dit « à compléter ».
 * Les pages de portail sont fictives, lues par une fonction du test.
 */
import { ServiceUnavailableException } from '@nestjs/common'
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
import type { NextStep, UpdateWorklist } from '@apart/contracts'
import { LegacyDraftsService } from '../src/listings/legacy-drafts.service'
import { createE2eApp, e2eIdentity } from './e2e-app'
import type { E2eContext } from './e2e-app'

const richard = e2eIdentity('richard')
const DAY = 86_400_000

interface ToolResult {
  content: Array<{ type: string; text: string }>
  structuredContent?: Record<string, unknown> & { next?: NextStep[] }
  isError?: boolean
}
interface Tool {
  name: string
  title?: string
  description: string
  annotations: Record<string, unknown>
  inputSchema: { properties?: Record<string, unknown>; required?: string[] }
}

const textOf = (result: ToolResult): string => result.content[0]?.text ?? ''
const nextOf = (result: ToolResult): NextStep[] =>
  result.structuredContent?.next ?? []
/** Le premier mot d'un argument à compléter (« portals[0].note » → portals). */
const rootKey = (name: string): string => /^\w+/.exec(name)?.[0] ?? name

describe('Lot 38 : les parcours du connecteur, en suivant les réponses (e2e)', () => {
  let ctx: E2eContext
  let tools: Map<string, Tool>

  const rpc = async (method: string, params?: unknown) =>
    request(ctx.server)
      .post('/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .set(ctx.auth(richard))
      .send({ jsonrpc: '2.0', id: 1, method, params })

  /** Appelle un outil et vérifie chaque prochaine étape annoncée. */
  async function call(name: string, args: unknown = {}): Promise<ToolResult> {
    const res = await rpc('tools/call', { name, arguments: args })
    expect(res.body.error).toBeUndefined()
    const result = res.body.result as ToolResult
    for (const step of nextOf(result)) {
      expect(textOf(result)).toContain('PROCHAINE')
      if (!step.tool) {
        expect(step.arguments).toEqual({})
        continue
      }
      const tool = tools.get(step.tool)
      expect(tool, step.tool).toBeDefined()
      const known = Object.keys(tool?.inputSchema.properties ?? {})
      const given = Object.keys(step.arguments)
      const asked = step.complete.map(rootKey)
      expect(known).toEqual(expect.arrayContaining([...given, ...asked]))
      expect([...given, ...asked]).toEqual(
        expect.arrayContaining(tool?.inputSchema.required ?? [])
      )
      // Un accord du membre n'est jamais rempli d'avance.
      expect(given).not.toContain('confirmedInChat')
      expect(given).not.toContain('approvedInChat')
    }
    return result
  }

  async function ok(name: string, args: unknown = {}): Promise<ToolResult> {
    const result = await call(name, args)
    expect(result.isError, textOf(result)).toBeUndefined()
    return result
  }

  const stepFor = (
    result: ToolResult,
    tool: string,
    test: (step: NextStep) => boolean = () => true
  ): NextStep => {
    const step = nextOf(result).find(s => s.tool === tool && test(s))
    expect(step, `${tool} absent de : ${textOf(result)}`).toBeDefined()
    return step as NextStep
  }

  /** Suit une étape avec ses arguments tels quels et ce qu'elle dit de compléter. */
  const follow = (step: NextStep, filled: Record<string, unknown> = {}) => {
    const asked = new Set(step.complete.map(rootKey))
    for (const key of Object.keys(filled)) expect([...asked]).toContain(key)
    return ok(step.tool as string, { ...step.arguments, ...filled })
  }

  beforeAll(async () => {
    ctx = await createE2eApp([richard])
    const list = (await rpc('tools/list')).body.result.tools as Tool[]
    tools = new Map(list.map(t => [t.name, t]))
  })
  afterAll(() => ctx.close())

  beforeEach(async () => {
    await ctx.db.truncateAll()
    await ctx.prisma.workspace.create({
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
          ],
        },
      },
    })
  })

  /** Une annonce suivie, ajoutée il y a trois semaines et jamais relue. */
  async function tracked(over: Record<string, unknown>): Promise<string> {
    const res = await request(ctx.server)
      .post('/listings')
      .set(ctx.auth(richard))
      .send({ location: { commune: 'Bègles' }, ...over })
      .expect(201)
    return res.body.listing.id as string
  }
  async function age(days = 21): Promise<void> {
    const createdAt = new Date(Date.now() - days * DAY)
    await ctx.prisma.listing.updateMany({ data: { createdAt } })
    await ctx.prisma.listingLink.updateMany({
      data: { createdAt, lastCheckedAt: null },
    })
  }

  it('tools/list : textes et annotations de chaque outil, taille tenue', () => {
    for (const tool of tools.values()) {
      expect(tool.title, tool.name).toBeTruthy()
      expect(tool.annotations.title, tool.name).toBe(tool.title)
      for (const hint of [
        'readOnlyHint',
        'destructiveHint',
        'idempotentHint',
        'openWorldHint',
      ]) {
        expect(typeof tool.annotations[hint], tool.name).toBe('boolean')
      }
      // Au-delà, un client coupe la description.
      expect(tool.description.length, tool.name).toBeLessThanOrEqual(2048)
      expect(tool.description).not.toMatch(/\b[Ll]ot \d|\bvous\b|brouillon/)
      if (!tool.annotations.readOnlyHint && tool.name !== 'evaluate_scenario') {
        expect(tool.description, tool.name).toContain('listings:write')
      }
    }
    // Lot 38 : 340 000 caractères avant ; un schéma répété se voit ici.
    expect(JSON.stringify([...tools.values()]).length).toBeLessThan(210_000)
  })

  it('initialisation : les consignes disent par où commencer, avec des outils qui existent', async () => {
    const init = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'e2e', version: '1' },
    })
    const instructions = init.body.result.instructions as string
    for (const name of [
      'get_search_brief',
      'get_update_worklist',
      'lookup_listing_url',
      'list_listings',
    ]) {
      expect(instructions).toContain(name)
      expect(tools.has(name)).toBe(true)
    }
  })

  it('découverte : du brief au bilan, avec une interruption, un portail bloqué et un portail vide', async () => {
    // Sans critère : la réponse mène à en créer un.
    const nothing = await ok('get_search_brief')
    await follow(stepFor(nothing, 'create_search_criteria'), {
      name: '[Exemple] Bègles',
      filters: { priceMax: 200_000, surfaceMin: 40, communes: ['Bègles'] },
    })

    const url = 'https://www.leboncoin.fr/ad/ventes_immobilieres/9900000101'
    const outUrl = 'https://www.leboncoin.fr/ad/ventes_immobilieres/9900000102'
    let result = await ok('get_search_brief')
    const searches = () =>
      result.structuredContent?.searches as Array<{
        portal: string
        url: string
        state: string
      }>
    const portals = [...new Set(searches().map(s => s.portal))]
    expect(portals.length).toBeGreaterThan(2)
    expect(nextOf(result)[0]?.do).toContain(searches()[0]?.url as string)
    expect(nextOf(result)[0]?.do).toContain('arrête-toi')

    // Premier portail : deux annonces lues sur la page de résultats.
    const first = portals[0] as string
    const seen = [
      {
        url,
        portal: first,
        title: '[Exemple] T2 Bègles',
        price: 180_000,
        surface: 45,
        rooms: 2,
        commune: 'Bègles',
      },
      {
        url: outUrl,
        portal: first,
        title: '[Exemple] T5 Bègles',
        price: 480_000,
        surface: 110,
        rooms: 5,
        commune: 'Bègles',
      },
    ]
    result = await follow(stepFor(result, 'triage_candidates'), {
      candidates: seen,
    })
    expect(textOf(result)).toContain('Pages à ouvrir (1)')
    expect(result.structuredContent?.toOpen).toEqual([
      { index: 0, url, title: '[Exemple] T2 Bègles' },
    ])
    expect(nextOf(result)[0]?.do).toContain('opened: true')

    // La page retenue est ouverte et relevée, puis tout est enregistré.
    const statusOfStep = (s: NextStep) =>
      (s.arguments.portals as Array<{ status: string }> | undefined)?.[0]
        ?.status
    // Captcha en route : la même exploration, portail bloqué.
    expect(
      stepFor(result, 'record_exploration', s => statusOfStep(s) === 'blocked')
        .when
    ).toContain('captcha')
    const record = stepFor(
      result,
      'record_exploration',
      s => statusOfStep(s) === 'read'
    )
    expect(record.arguments.portals).toEqual([
      { portal: first, status: 'read', count: 2 },
    ])
    const read = [
      {
        ...seen[0],
        opened: true,
        floor: 2,
        annualCharges: 1_200,
        description: 'Annonce fictive, balcon.',
      },
      seen[1],
    ]
    result = await follow(record, { candidates: read })
    const created = result.structuredContent?.drafts as Array<{ id: string }>
    expect(created).toHaveLength(1)
    expect(textOf(result)).toContain(created[0]?.id as string)
    expect(textOf(result)).not.toContain('Page pas ouverte')

    // Même envoi (réseau coupé) : rien de plus, et la suite est la même.
    const again = await follow(record, { candidates: read })
    expect(again.structuredContent?.replayed).toBe(true)
    expect(nextOf(again)[0]?.do).toBe(nextOf(result)[0]?.do)

    // Interruption : le brief reprend au portail suivant.
    result = await ok('get_search_brief')
    expect(searches().find(s => s.portal === first)?.state).toBe('done')
    expect(nextOf(result)[0]?.do).toContain(
      searches().find(s => s.portal === portals[1])?.url as string
    )

    // Deuxième portail : un captcha. Les autres : aucune annonce.
    for (const portal of portals.slice(1)) {
      const status = portal === portals[1] ? 'blocked' : 'read'
      const step = stepFor(
        result,
        'record_exploration',
        s => statusOfStep(s) === status
      )
      expect(step.arguments.portals).toEqual([{ portal, status }])
      result = await follow(step, { runKey: `parcours-${portal}` })
    }
    // Plus rien à lire : le bilan, qui nomme le portail bloqué, sans boucle.
    expect(nextOf(result)).toHaveLength(1)
    expect(nextOf(result)[0]).toMatchObject({ tool: null })
    expect(nextOf(result)[0]?.do).toContain('Fais le bilan')
    expect(nextOf(result)[0]?.do).toContain('portails bloqués')

    // Rien n'a été décidé à la place du membre.
    const rows = await ctx.prisma.listing.findMany()
    expect(rows.map(r => [r.status, r.neverKept])).toEqual([
      ['to_validate', true],
    ])
  })

  it('découverte : une annonce enregistrée sans ouvrir sa page est à compléter', async () => {
    await ok('create_search_criteria', {
      name: '[Exemple]',
      filters: { priceMax: 200_000 },
    })
    const result = await ok('record_exploration', {
      runKey: 'parcours-incomplet',
      portals: [{ portal: 'pap', status: 'read', count: 1 }],
      candidates: [
        {
          url: 'https://www.pap.fr/annonces/appartement-exemple-r990000001',
          portal: 'pap',
          title: '[Exemple] T2',
          price: 150_000,
          surface: 40,
        },
      ],
    })
    expect(textOf(result)).toContain('Page pas ouverte pour 1 annonce')
    const done = await follow(stepFor(result, 'update_listing'), {
      patch: { floor: 3 },
    })
    expect((done.structuredContent?.listing as { floor: number }).floor).toBe(3)
  })

  it('découverte : une reprise des annonces d’avant en cours, le même envoi passe ensuite', async () => {
    const sent = {
      runKey: 'parcours-reprise',
      portals: [{ portal: 'pap', status: 'read', count: 1 }],
      candidates: [
        {
          url: 'https://www.pap.fr/annonces/appartement-exemple-r990000009',
          portal: 'pap',
          title: '[Exemple] T2',
          price: 150_000,
        },
      ],
    }
    const busy = vi
      .spyOn(ctx.app.get(LegacyDraftsService), 'ensure')
      .mockRejectedValue(
        new ServiceUnavailableException('Reprise en cours : réessaie.')
      )
    try {
      for (const [name, args] of [
        ['triage_candidates', { candidates: sent.candidates }],
        ['record_exploration', sent],
      ] as const) {
        const refused = await call(name, args)
        expect(refused.isError).toBe(true)
        expect(textOf(refused)).toContain('Indisponible : Reprise en cours')
        expect(textOf(refused)).toContain('exactement le même appel')
        expect(textOf(refused)).toContain('même `runKey`')
      }
    } finally {
      busy.mockRestore()
    }
    const done = await ok('record_exploration', sent)
    expect(done.structuredContent?.drafts).toHaveLength(1)
  })

  it('mise à jour : chaque page une fois, baisse, disparition, captcha, reprise, bilan', async () => {
    const lbc = (n: number) =>
      `https://www.leboncoin.fr/ad/ventes_immobilieres/99000002${n}`
    const engaged = await tracked({
      title: '[Exemple] À visiter',
      price: 190_000,
      surface: 50,
      url: lbc(10),
    })
    await ctx.prisma.listing.updateMany({ data: { status: 'to_visit' } })
    const second = 'https://www.pap.fr/annonces/appartement-exemple-r990000210'
    const { updatedAt } = await ctx.prisma.listing.findUniqueOrThrow({
      where: { id: engaged },
    })
    await ok('add_listing_link', {
      listingId: engaged,
      url: second,
      expectedUpdatedAt: updatedAt.toISOString(),
    })
    const gone = await tracked({
      title: '[Exemple] Disparue',
      price: 120_000,
      surface: 30,
      url: 'https://www.pap.fr/annonces/appartement-exemple-r990000211',
    })
    const blocked = await tracked({
      title: '[Exemple] Captcha',
      price: 260_000,
      surface: 80,
      url: 'https://www.seloger.com/annonces/0000000212.htm',
    })
    const waiting = await tracked({
      title: '[Exemple] Même portail',
      price: 330_000,
      surface: 95,
      url: 'https://www.seloger.com/annonces/0000000213.htm',
    })
    await age()

    /** Ce que l'agent voit en ouvrant une page. */
    const page = (url: string): 'captcha' | Record<string, unknown> =>
      url.includes('seloger')
        ? 'captcha'
        : url.endsWith('211')
          ? { online: false }
          : { online: true, price: 185_000 }

    let result = await ok('get_update_worklist')
    const list = result.structuredContent as unknown as UpdateWorklist
    expect(list.total).toBe(4)
    expect(list.items[0]).toMatchObject({
      listingId: engaged,
      priority: 'engaged',
    })
    expect(list.items[0]?.links).toHaveLength(2)

    // L'agent suit `next` jusqu'à ce qu'il n'y ait plus de page à relire.
    const opened: string[] = []
    for (let i = 0; i < 12; i++) {
      const steps = nextOf(result).filter(s => s.tool === 'apply_listing_check')
      const step = steps[0]
      if (!step) break
      const url = step.arguments.checkedUrl as string
      opened.push(url)
      const seen = page(url)
      result =
        seen === 'captcha'
          ? await follow(
              steps.find(
                s => s.arguments.outcome === 'inaccessible'
              ) as NextStep
            )
          : await follow(step, { observed: seen, evidence: 'Texte lu' })
    }
    // Les deux liens de la même annonce à la suite, SeLoger ouvert une seule fois.
    expect(opened.slice(0, 2).sort()).toEqual([lbc(10), second].sort())
    expect(opened).toHaveLength(4)
    expect(opened.filter(u => u.includes('seloger'))).toHaveLength(1)

    // Le bilan : l'annonce disparue à confirmer, le portail bloqué en attente.
    expect(nextOf(result).some(s => s.do.includes('Fais le bilan'))).toBe(true)
    const status = stepFor(result, 'set_listing_status')
    expect(status.arguments).toEqual({
      listingId: gone,
      status: 'sold_or_withdrawn',
      expectedStatus: 'to_study',
    })
    expect(
      (await ctx.prisma.listing.findUniqueOrThrow({ where: { id: gone } }))
        .status
    ).toBe('to_study')
    expect(status.complete).toContain('confirmedInChat')
    await follow(status, { confirmedInChat: true })

    const row = await ctx.prisma.listing.findUniqueOrThrow({
      where: { id: engaged },
    })
    expect(Number(row.price)).toBe(185_000)

    // Reprise plus tard : rien à refaire, puis le membre débloque SeLoger.
    const later = await ok('get_update_worklist')
    expect(later.structuredContent).toMatchObject({
      total: 0,
      waiting: 2,
      blockedPortals: ['seloger'],
    })
    const retry = await follow(
      stepFor(
        later,
        'get_update_worklist',
        s => s.arguments.retryBlocked === true
      )
    )
    expect(
      (retry.structuredContent as unknown as UpdateWorklist).items
        .map(i => i.listingId)
        .sort()
    ).toEqual([blocked, waiting].sort())
  })

  it('mise à jour : la page donne ce qui manquait, puis la tournée continue', async () => {
    const id = await tracked({
      title: '[Exemple] À compléter',
      price: 150_000,
      surface: 40,
      url: 'https://www.pap.fr/annonces/appartement-exemple-r990000301',
    })
    await tracked({
      title: '[Exemple] Suivante',
      price: 250_000,
      surface: 70,
      url: 'https://www.pap.fr/annonces/appartement-exemple-r990000302',
    })
    await age()
    let result = await ok('get_update_worklist')
    const item = (result.structuredContent as unknown as UpdateWorklist)
      .items[0]
    expect(item?.missing.length).toBeGreaterThan(0)
    result = await follow(stepFor(result, 'apply_listing_check'), {
      observed: { online: true },
      evidence: 'En ligne',
    })
    const complete = stepFor(result, 'update_listing')
    result = await follow(complete, { patch: { floor: 1 } })
    result = await follow(stepFor(result, 'get_update_worklist'))
    expect(result.structuredContent).toMatchObject({ total: 1 })
    expect(
      (await ctx.prisma.listing.findMany({ where: { floor: 1 } })).length
    ).toBe(1)
    // Un garde-fou périmé dit comment se reprendre.
    const stale = await call('update_listing', {
      ...complete.arguments,
      patch: { floor: 2 },
    })
    expect(stale.isError).toBe(true)
    expect(textOf(stale)).toContain('Relis avec get_listing')
    // Une annonce précise, même relue à l'instant.
    const forced = await ok('get_update_worklist', { listingIds: [id] })
    expect(forced.structuredContent).toMatchObject({ total: 1 })
  })

  it('« voici une adresse » : jamais vue, suivie, à valider, écartée, fusionnée', async () => {
    const url = 'https://www.pap.fr/annonces/appartement-exemple-r990000401'
    const unknown = await ok('lookup_listing_url', { url })
    expect(unknown.structuredContent?.verdict).toBe('unknown')
    const made = await follow(stepFor(unknown, 'create_listing'), {
      listing: {
        url,
        title: '[Exemple] T3',
        price: 210_000,
        surface: 62,
        rooms: 3,
        location: { commune: 'Talence' },
      },
    })
    const id = (made.structuredContent?.listing as { id: string }).id

    // Suivie, au même lien avec un traceur : la relire, avec les bons garde-fous.
    const known = await ok('lookup_listing_url', { url: `${url}?utm=x` })
    expect(known.structuredContent?.verdict).toBe('tracked')
    const checked = await follow(stepFor(known, 'apply_listing_check'), {
      observed: { online: true, price: 199_000 },
      evidence: 'Prix : 199 000 €',
    })
    expect(
      (checked.structuredContent?.check as { outcome: string }).outcome
    ).toBe('changed')

    // Par find_duplicates aussi : la même page est à relire, pas à rattacher.
    const same = await ok('find_duplicates', { url })
    stepFor(same, 'apply_listing_check')
    expect(textOf(same)).not.toContain('add_listing_link')

    await ok('set_listing_status', {
      listingId: id,
      status: 'discarded',
      reason: 'trop bruyant',
      confirmedInChat: true,
    })
    const discarded = await ok('lookup_listing_url', { url })
    expect(discarded.structuredContent?.verdict).toBe('discarded')
    expect(textOf(discarded)).toContain('raison : trop bruyant')
    expect(nextOf(discarded).some(s => s.tool === 'create_listing')).toBe(false)

    // À valider : relue de la même façon ; garder demande l'accord dit.
    const found = 'https://www.pap.fr/annonces/appartement-exemple-r990000402'
    await ok('record_exploration', {
      runKey: 'parcours-adresse',
      portals: [{ portal: 'pap', status: 'read', count: 1 }],
      candidates: [
        { url: found, portal: 'pap', title: '[Exemple] T1', price: 90_000 },
      ],
    })
    const pending = await ok('lookup_listing_url', { url: found })
    expect(pending.structuredContent?.verdict).toBe('to_validate')
    await follow(stepFor(pending, 'apply_listing_check'), {
      observed: { online: true, price: 88_000 },
      evidence: '88 000 €',
    })
    const pendingId = (pending.structuredContent?.listing as { id: string }).id
    const fiche = await ok('get_listing', { listingId: pendingId })
    const keep = stepFor(fiche, 'set_listing_status')
    expect(keep.complete).toContain('confirmedInChat')
    const refused = await call('set_listing_status', {
      ...keep.arguments,
      status: 'to_study',
    })
    expect(refused.isError).toBe(true)
    expect(textOf(refused)).toContain('confirmedInChat: true')
    await follow(
      { ...keep, complete: ['status', 'confirmedInChat'] },
      { status: 'to_study', confirmedInChat: true }
    )

    // Fusionnée : l'adresse mène à la fiche gardée.
    const kept = await ok('get_listing', { listingId: pendingId })
    const other = await tracked({
      title: '[Exemple] T1 bis',
      price: 88_000,
      surface: 25,
      url: 'https://www.pap.fr/annonces/appartement-exemple-r990000403',
    })
    const otherRow = await ctx.prisma.listing.findUniqueOrThrow({
      where: { id: other },
    })
    await ok('merge_listings', {
      keepId: other,
      mergeId: pendingId,
      confirmedInChat: true,
      expectedKeepUpdatedAt: otherRow.updatedAt.toISOString(),
      expectedMergeUpdatedAt: (
        kept.structuredContent?.listing as { updatedAt: string }
      ).updatedAt,
    })
    const merged = await ok('lookup_listing_url', { url: found })
    expect((merged.structuredContent?.listing as { id: string }).id).toBe(other)
  })

  it('questions « même bien ? » : listées, montrées, fusionnées seulement après un oui', async () => {
    const facts = {
      surface: 62,
      rooms: 3,
      floor: 2,
      dpeClass: 'D',
      location: { commune: 'Talence', district: 'Quartier fictif' },
    }
    for (const [i, price] of [200_000, 200_000].entries()) {
      await ok('create_listing', {
        listing: {
          ...facts,
          title: `[Exemple] T3 ${i}`,
          price,
          url: `https://www.pap.fr/annonces/appartement-exemple-r99000050${i}`,
        },
      })
    }
    const list = await ok('get_update_worklist')
    expect(list.structuredContent?.duplicateQuestions).toBe(1)
    const asked = await follow(
      stepFor(list, 'find_duplicates', s => s.arguments.pending === true)
    )
    expect(textOf(asked)).toContain('1 question « même bien ? » en attente')
    expect(nextOf(asked)[0]?.do).toContain('Attends sa réponse')
    const merge = stepFor(asked, 'merge_listings')
    const refused = await call('merge_listings', {
      ...merge.arguments,
      confirmedInChat: false,
    })
    expect(refused.isError).toBe(true)
    const done = await follow(merge, { confirmedInChat: true })
    const empty = await follow(stepFor(done, 'find_duplicates'))
    expect(textOf(empty)).toContain('Aucune question')
    expect(nextOf(empty)).toEqual([])
  })

  it('trois fiches du même bien : une question, une fusion à la fois, rien de perdu', async () => {
    const photo = (i: number) => `https://img.exemple.invalid/${i}.jpg`
    const ids: string[] = []
    for (let i = 0; i < 3; i++) {
      const created = await ok('create_listing', {
        listing: {
          title: `[Exemple] T3 trio ${i}`,
          price: 200_000,
          surface: 62,
          rooms: 3,
          floor: 2,
          dpeClass: 'D',
          location: { commune: 'Talence', district: 'Quartier fictif' },
          portalPhotos: [photo(i)],
          url: `https://www.pap.fr/annonces/appartement-exemple-r99000051${i}`,
        },
      })
      ids.push((created.structuredContent?.listing as { id: string }).id)
    }
    // La deuxième a baissé avant d'être réunie.
    await ok('record_price_change', {
      listingId: ids[1],
      newPrice: 198_000,
      expectedPrice: 200_000,
    })
    const list = await ok('get_update_worklist')
    expect(list.structuredContent?.duplicateQuestions).toBe(1)

    let asked = await ok('find_duplicates', { pending: true })
    expect(textOf(asked)).toContain('1 question « même bien ? » en attente')
    expect(textOf(asked)).toContain('« Doublons à confirmer »')
    const [question] = asked.structuredContent?.questions as {
      keep: { listingId: string }
      others: { listingId: string }[]
    }[]
    expect(question?.others).toHaveLength(2)
    expect(nextOf(asked)[0]?.do).toContain('les 3 fiches')

    let left = 2
    while (left > 0) {
      const done = await follow(stepFor(asked, 'merge_listings'), {
        confirmedInChat: true,
      })
      expect(done.isError).toBeFalsy()
      asked = await follow(stepFor(done, 'find_duplicates'))
      left -= 1
      expect((asked.structuredContent?.questions as unknown[]).length).toBe(
        left
      )
    }
    const kept = await ok('get_listing', {
      listingId: question?.keep.listingId,
    })
    const data = kept.structuredContent as {
      listing: { portalPhotos: string[] }
      links: unknown[]
      sourcePriceEvents?: unknown
      mergedPrices?: { mergedFrom: string; newPrice: number }[]
    }
    expect(data.links).toHaveLength(3)
    expect([...data.listing.portalPhotos].sort()).toEqual([0, 1, 2].map(photo))
    // Les prix des fiches absorbées : en court, sous un seul nom.
    expect(data.sourcePriceEvents).toBeUndefined()
    if (question?.keep.listingId !== ids[1]) {
      expect(data.mergedPrices).toEqual([
        expect.objectContaining({
          mergedFrom: '[Exemple] T3 trio 1',
          newPrice: 198_000,
        }),
      ])
    }
  })

  it('list_listings : à valider lisible, page suivante prête à appeler', async () => {
    for (let i = 0; i < 3; i++) {
      await tracked({
        title: `[Exemple] ${i}`,
        price: 100_000 + i * 60_000,
        surface: 30 + i * 20,
      })
    }
    const first = await ok('list_listings', { limit: 2 })
    const second = await follow(stepFor(first, 'list_listings'))
    expect(second.structuredContent?.items).toHaveLength(1)
    expect(nextOf(second)).toEqual([])
    const none = await ok('list_listings', { status: ['to_validate'] })
    expect(none.structuredContent?.total).toBe(0)
  })
})
