/**
 * Lot 34 (ADR 0052) : une base au lot 33 qui a déjà des brouillons, à
 * valider, écartés, validés, reconnus, absorbés, certains abîmés, passe aux
 * deux migrations puis à la conversion de l'application. Rien ne se perd : ni
 * lien, ni vendeur, ni proposition en cours, ni raison d'écart ; ce qui est
 * illisible ne coûte que son champ ; rejouée, la conversion ne trouve rien ;
 * un brouillon écrit par la version précédente après les migrations est
 * converti à la lecture suivante. Données fictives.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from 'pg'
import request from 'supertest'
import { LegacyDraftsService } from '../src/listings/legacy-drafts.service'
import { createE2eApp, e2eIdentity } from './e2e-app'
import type { E2eContext } from './e2e-app'

const richard = e2eIdentity('richard')
const chloe = e2eIdentity('chloe')

const workspace = randomUUID()
const richardId = randomUUID()
const chloeId = randomUUID()
const exploration = randomUUID()
const ids = {
  followed: randomUUID(),
  pending: randomUUID(),
  dismissed: randomUUID(),
  accepted: randomUUID(),
  attached: randomUUID(),
  absorbed: randomUUID(),
  sameLink: randomUUID(),
  notObject: randomUUID(),
  damaged: randomUUID(),
  outOfRange: randomUUID(),
  late: randomUUID(),
}
const proposals = { open: randomUUID(), closed: randomUUID() }
const absorbedByAccepted = randomUUID()

const url = (n: number) =>
  `https://www.leboncoin.fr/ad/ventes_immobilieres/00000340${n}`

const INPUT = {
  title: '[Exemple] T3 62 m², balcon',
  price: 172_000,
  surface: 62,
  rooms: 3,
  dpeClass: 'C',
  source: 'leboncoin',
  sellerType: 'agency',
  sellerName: '[Exemple] Agence du port',
  sellerReference: 'EX-3401',
  portalPhotos: ['https://img.exemple.invalid/1.jpg'],
  location: { commune: 'Bordeaux', district: 'Secteur fictif' },
  fieldSources: { price: { source: 'listing', evidence: '172 000 €' } },
}

type Row = Record<string, unknown>

async function insert(
  run: (sql: string, values: unknown[]) => Promise<unknown>,
  table: string,
  row: Row
): Promise<void> {
  const keys = Object.keys(row)
  await run(
    `INSERT INTO app.${table} (${keys.map(k => `"${k}"`).join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(row).map(value =>
      typeof value === 'object' && value !== null
        ? JSON.stringify(value)
        : value
    )
  )
}

const draftRow = (id: string, over: Row = {}): Row => ({
  id,
  workspace_id: workspace,
  origin: 'exploration',
  status: 'pending',
  extracted_by: 'claude',
  portal: 'leboncoin',
  listing_input: INPUT,
  received_at: '2026-11-10T10:00:00Z',
  created_at: '2026-11-10T10:00:00Z',
  ...over,
})

async function lot33(pool: Pool): Promise<void> {
  const run = (sql: string, values: unknown[]) => pool.query(sql, values)
  const now = '2026-11-01T10:00:00Z'
  await insert(run, 'workspaces', {
    id: workspace,
    name: 'Espace fictif',
    updated_at: now,
  })
  for (const [id, identity, name, role] of [
    [richardId, richard, 'Richard', 'owner'],
    [chloeId, chloe, 'Chloé', 'member'],
  ] as const) {
    await insert(run, 'members', {
      id,
      workspace_id: workspace,
      handle: name.toLowerCase(),
      display_name: name,
      email: identity.email,
      role,
      updated_at: now,
    })
  }
  await insert(run, 'listings', {
    id: ids.followed,
    workspace_id: workspace,
    title: '[Exemple] suivie',
    price: 172_000,
    surface: 62,
    commune: 'Bordeaux',
    // La même référence, chez une autre agence : un doublon probable.
    seller_type: 'agency',
    seller_name: '[Exemple] Agence du parc',
    seller_reference: 'EX-3401',
    seller_reference_key: 'EX3401',
    source: 'leboncoin',
    url: url(1),
    created_by_id: richardId,
    updated_at: now,
  })
  await insert(run, 'listing_links', {
    id: randomUUID(),
    workspace_id: workspace,
    listing_id: ids.followed,
    portal: 'leboncoin',
    url: url(1),
    normalized_url: url(1).replace('www.', ''),
    first_seen_at: now,
    updated_at: now,
    origin: 'original',
  })
  await insert(run, 'explorations', {
    id: exploration,
    workspace_id: workspace,
    author_id: chloeId,
    run_key: randomUUID(),
    started_at: now,
    finished_at: now,
    summary: 'Exploration fictive',
  })
  await insert(
    run,
    'listing_drafts',
    draftRow(ids.pending, {
      url: url(2),
      exploration_id: exploration,
      excerpt: 'Balcon plein sud.',
      warnings: ['Étage non affiché.'],
      merged_links: [
        {
          draftId: ids.absorbed,
          title: '[Exemple] même bien',
          url: 'https://www.pap.fr/annonces/appartement-r000003402',
          portal: 'pap',
          origin: 'exploration',
          price: 175_000,
          sellerType: 'agency',
          sellerName: '[Exemple] Agence du lac',
          sellerReference: 'LAC-1',
          reason: 'Doublon',
          mergedAt: '2026-11-11T10:00:00.000Z',
        },
      ],
      duplicates: [
        {
          listingId: ids.followed,
          title: '[Exemple] suivie',
          price: 199_000,
          surface: null,
          commune: null,
          url: url(1),
          status: 'to_study',
          reasons: [
            {
              kind: 'same_reference_other_agency',
              score: 0.9,
              detail: 'même référence',
            },
          ],
          certain: false,
          score: 0.9,
        },
        { cassé: true },
      ],
    })
  )
  await insert(
    run,
    'listing_drafts',
    draftRow(ids.absorbed, {
      status: 'dismissed',
      merged_into_draft_id: ids.pending,
      merged_at: '2026-11-11T10:00:00Z',
    })
  )
  await insert(
    run,
    'listing_drafts',
    draftRow(ids.dismissed, {
      origin: 'email',
      extracted_by: 'parser',
      portal: null,
      status: 'dismissed',
      url: url(3),
      email_from: 'alerte@exemple.invalid',
      email_subject: 'Une annonce fictive',
      dismiss_reason: 'Trop loin du tram',
      decided_at: '2026-11-12T10:00:00Z',
      decided_by_id: chloeId,
    })
  )
  await insert(
    run,
    'listing_drafts',
    draftRow(ids.accepted, { status: 'accepted', listing_id: ids.followed })
  )
  await insert(
    run,
    'listing_drafts',
    draftRow(absorbedByAccepted, {
      status: 'dismissed',
      merged_into_draft_id: ids.accepted,
    })
  )
  await insert(
    run,
    'listing_drafts',
    draftRow(ids.attached, { status: 'merged', listing_id: ids.followed })
  )
  // Le lien d'une annonce déjà suivie : la question se pose, rien ne casse.
  await insert(
    run,
    'listing_drafts',
    draftRow(ids.sameLink, { url: url(1), origin: 'email', portal: null })
  )
  await insert(
    run,
    'listing_drafts',
    draftRow(ids.notObject, {
      listing_input: '"texte"',
      duplicates: '"x"',
      warnings: '{"a":1}',
      merged_links: '3',
      location_placement: '[]',
      url: 'pas une adresse',
    })
  )
  await insert(
    run,
    'listing_drafts',
    draftRow(ids.damaged, {
      listing_input: {
        title: '[Exemple] fiche abîmée',
        price: 150_000,
        surface: 'soixante',
        rooms: -4,
        dpeClass: 'Z',
        status: 'inconnu',
        champInconnu: { a: [1] },
        location: { commune: 'Bordeaux', point: { lat: 912 } },
        rentalPlan: null,
        fieldSources: { price: 'x' },
      },
      url: url(5),
    })
  )
  // Des nombres que Zod accepte et que la base refuse.
  await insert(
    run,
    'listing_drafts',
    draftRow(ids.outOfRange, {
      listing_input: {
        title: '[Exemple] nombres démesurés',
        price: 160_000,
        surface: 1e30,
        annualCharges: 1e30,
      },
      url: url(6),
    })
  )
  for (const [id, draft, state] of [
    [proposals.open, ids.pending, 'open'],
    [proposals.closed, ids.dismissed, 'applied'],
  ] as const) {
    await insert(run, 'decision_proposals', {
      id,
      workspace_id: workspace,
      draft_id: draft,
      author_id: richardId,
      choice: state === 'open' ? 'keep' : 'discard',
      state,
      updated_at: now,
    })
  }
  await insert(run, 'exploration_candidates', {
    id: randomUUID(),
    exploration_id: exploration,
    position: 0,
    url: url(2),
    portal: 'leboncoin',
    title: INPUT.title,
    outcome: 'new',
    why: 'Nouvelle',
    draft_id: ids.pending,
  })
}

describe('Migration du lot 34 : les brouillons deviennent des annonces (e2e)', () => {
  let ctx: E2eContext
  const api = () => request(ctx.server)
  const get = async (id: string) =>
    (await api().get(`/listings/${id}`).set(ctx.auth(richard)).expect(200)).body
  const drafts = () =>
    ctx.prisma.listingDraft.findMany({ orderBy: { id: 'asc' } })

  beforeAll(async () => {
    ctx = await createE2eApp([richard, chloe], {
      before: { name: '20261118100000_lot34_to_validate_status', run: lot33 },
    })
  })

  afterAll(async () => {
    await ctx?.close()
  })

  it('les migrations n’écrivent aucune ligne : la version précédente lit encore tout', async () => {
    expect(await ctx.prisma.listing.count()).toBe(1)
    const rows = await drafts()
    expect(rows).toHaveLength(10)
    expect(rows.filter(r => r.status === 'pending')).toHaveLength(5)
    expect(
      (
        await ctx.prisma.decisionProposal.findUniqueOrThrow({
          where: { id: proposals.open },
        })
      ).draftId
    ).toBe(ids.pending)
  })

  it('la première lecture convertit : même identifiant, liens, vendeurs, origine, proposition', async () => {
    const list = await api()
      .get('/listings?status=to_validate&fit=in,to_confirm,margin,out')
      .set(ctx.auth(richard))
      .expect(200)
    expect(
      list.body.items
        .map((i: { listing: { id: string } }) => i.listing.id)
        .sort()
    ).toEqual(
      [
        ids.pending,
        ids.sameLink,
        ids.notObject,
        ids.damaged,
        ids.outOfRange,
      ].sort()
    )
    const item = await get(ids.pending)
    expect(item).toMatchObject({
      neverKept: true,
      tasks: [],
      listing: {
        title: INPUT.title,
        price: 172_000,
        status: 'to_validate',
        dpeClass: 'C',
        sellerReference: 'EX-3401',
        portalPhotos: INPUT.portalPhotos,
        createdAt: '2026-11-10T10:00:00.000Z',
      },
      discovery: {
        origin: 'exploration',
        portal: 'leboncoin',
        excerpt: 'Balcon plein sud.',
        warnings: ['Étage non affiché.'],
      },
      decision: { id: proposals.open, choice: 'keep' },
    })
    expect(item.links.map((l: { portal: string }) => l.portal)).toEqual([
      'leboncoin',
      'pap',
    ])
    expect(item.sellers).toHaveLength(1)
    expect(item.sellers[0].sellerReference).toBe('LAC-1')
    // Lot 35 : la question reprise du brouillon tient, et l'annonce ressemble
    // aussi à celle qui a été écartée.
    const asked = item.duplicateQuestions.map(
      (q: { otherId: string }) => q.otherId
    )
    expect(asked).toContain(ids.followed)
    expect(asked).toContain(ids.dismissed)
    const line = await ctx.prisma.explorationCandidate.findFirstOrThrow()
    expect(line).toMatchObject({
      draftId: ids.pending,
      listingId: ids.pending,
    })
  })

  it('un écarté garde sa raison et sa date, sans jamais avoir été suivi', async () => {
    const item = await get(ids.dismissed)
    expect(item).toMatchObject({
      neverKept: true,
      listing: {
        status: 'discarded',
        discardReason: 'Trop loin du tram',
        discardedAt: '2026-11-12T10:00:00.000Z',
      },
      discovery: { origin: 'email' },
    })
    // Convertie, une écartée n'interroge pas sur les annonces suivies.
    expect(
      item.duplicateQuestions.map((q: { otherId: string }) => q.otherId)
    ).not.toContain(ids.followed)
    expect(JSON.stringify(item)).not.toContain('alerte@exemple.invalid')
    const closed = await ctx.prisma.decisionProposal.findUniqueOrThrow({
      where: { id: proposals.closed },
    })
    expect(closed).toMatchObject({
      draftId: null,
      listingId: ids.dismissed,
      state: 'applied',
    })
  })

  it('ce qui est illisible ne coûte que son champ', async () => {
    const damaged = await get(ids.damaged)
    expect(damaged.listing).toMatchObject({
      title: '[Exemple] fiche abîmée',
      price: 150_000,
      surface: null,
      rooms: null,
      dpeClass: null,
      location: { commune: 'Bordeaux' },
    })
    expect((await get(ids.notObject)).listing).toMatchObject({
      title: 'Annonce reçue',
      price: 0,
      url: null,
    })
    expect((await get(ids.notObject)).discovery.warnings).toContain(
      'Lien illisible : « pas une adresse ».'
    )
    const reduced = await get(ids.outOfRange)
    expect(reduced.listing).toMatchObject({
      title: '[Exemple] nombres démesurés',
      price: 160_000,
      surface: null,
    })
    expect(reduced.links).toHaveLength(1)
    expect(reduced.discovery.warnings).toContain(
      'Fiche d’origine illisible : seuls le titre et le prix sont repris.'
    )
    // Le lien d'une autre fiche reste à elle ; la question est posée.
    const same = await get(ids.sameLink)
    expect(same.links).toEqual([])
    expect(same.discovery.warnings.join(' ')).toContain('déjà')
    expect((await get(ids.followed)).links).toHaveLength(1)
  })

  it('les anciens identifiants mènent à une fiche', async () => {
    for (const [old, now] of [
      [ids.accepted, ids.followed],
      [absorbedByAccepted, ids.followed],
      [ids.attached, ids.followed],
      [ids.absorbed, ids.pending],
      [ids.pending, ids.pending],
    ] as const) {
      expect((await get(old)).listing.id).toBe(now)
    }
  })

  it('rejouée, la conversion ne trouve rien ; un brouillon tardif est converti', async () => {
    const legacy = ctx.app.get(LegacyDraftsService)
    const count = await ctx.prisma.listing.count()
    expect(await legacy.convert(workspace)).toEqual({
      converted: 0,
      failed: [],
      finished: true,
    })
    expect(await ctx.prisma.listing.count()).toBe(count)

    // La version précédente a servi jusqu'au basculement.
    await insert(
      (sql, values) => ctx.db.query(sql, values),
      'listing_drafts',
      draftRow(ids.late, { url: url(9) })
    )
    // Deux lectures à la fois : une seule annonce.
    await Promise.all([legacy.ensure(workspace), legacy.ensure(workspace)])
    // Lot 35 : convertie, elle reçoit ses questions « même bien ? », et la
    // question d'un lien déjà pris survit à l'ouverture de la fiche.
    const pending = await ctx.prisma.duplicatePair.findMany({
      where: { verdict: 'pending' },
    })
    const asked = (a: string, b: string) =>
      pending.some(
        p => [a, b].sort().join() === [p.listingAId, p.listingBId].sort().join()
      )
    expect(asked(ids.late, ids.pending)).toBe(true)
    expect(asked(ids.sameLink, ids.followed)).toBe(true)
    await api()
      .post(`/listings/${ids.sameLink}/seen`)
      .set(ctx.auth(richard))
      .expect(200)
    expect(
      await ctx.prisma.duplicatePair.count({
        where: {
          verdict: 'pending',
          OR: [
            { listingAId: ids.sameLink, listingBId: ids.followed },
            { listingAId: ids.followed, listingBId: ids.sameLink },
          ],
        },
      })
    ).toBe(1)
    expect(await get(ids.late)).toMatchObject({
      listing: { status: 'to_validate' },
      discovery: { origin: 'exploration' },
    })
    expect(await ctx.prisma.listing.count()).toBe(count + 1)
  })

  it('la proposition reportée s’applique : l’annonce est gardée', async () => {
    const res = await api()
      .post(`/decisions/${proposals.open}/respond`)
      .set(ctx.auth(chloe))
      .send({ agree: true })
      .expect(200)
    expect(res.body).toMatchObject({
      outcome: 'applied',
      listingId: ids.pending,
    })
    expect(await get(ids.pending)).toMatchObject({
      neverKept: false,
      listing: { status: 'to_study' },
    })
  })
})
