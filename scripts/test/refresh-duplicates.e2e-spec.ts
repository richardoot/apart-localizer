import 'reflect-metadata'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createE2eDatabase } from '../../apps/api/test/e2e-database.js'
import type { E2eDatabase } from '../../apps/api/test/e2e-database.js'
import { GeoService } from '../../apps/api/src/geo/geo.service.js'
import type { PrismaService } from '../../apps/api/src/prisma/prisma.service.js'
import type { PrismaClient } from '../../apps/api/src/generated/prisma/index.js'
import { refreshDuplicates } from '../lib/refresh-duplicates.js'

/** Le rattrapage du lot 35 sur un vrai PostGIS ; annonces fictives. */
describe('refresh:duplicates (e2e, PostGIS)', () => {
  let db: E2eDatabase

  beforeAll(async () => {
    db = await createE2eDatabase()
    const workspace = await db.prisma.workspace.create({
      data: { name: 'Espace fictif' },
    })
    // Lot 34 : une annonce à valider est comparée comme les autres.
    for (const [title, price, surface, status] of [
      ['[Exemple] T3 loggia', 234_567, 71.5, 'to_study'],
      ['[Exemple] Appartement lumineux', 234_567, 71.5, 'to_validate'],
      ['[Exemple] T2 voisin', 151_000, 41, 'to_validate'],
    ] as const) {
      await db.prisma.listing.create({
        data: {
          workspaceId: workspace.id,
          title,
          price,
          surface,
          commune: 'Talence',
          status,
          neverKept: status === 'to_validate',
        },
      })
    }
  })

  afterAll(async () => {
    await db.close()
  })

  const run = async (dryRun: boolean) => {
    const lines: string[] = []
    const stats = await refreshDuplicates(
      {
        prisma: db.prisma as unknown as PrismaClient,
        geo: new GeoService(db.prisma as unknown as PrismaService),
      },
      { dryRun, workspace: 'Espace fictif', log: line => lines.push(line) }
    )
    return { stats, lines }
  }

  it('simule, pose une question par paire, puis ne change plus rien', async () => {
    const dry = await run(true)
    expect(dry.stats).toEqual({ listings: 3, pairs: 1 })
    expect(dry.lines[0]).toContain('[simulation]')
    expect(await db.prisma.duplicatePair.count()).toBe(0)

    expect((await run(false)).stats.pairs).toBe(1)
    expect(await db.prisma.duplicatePair.findMany()).toEqual([
      expect.objectContaining({
        verdict: 'pending',
        askedById: null,
        askedChannel: 'system',
      }),
    ])
    expect((await run(false)).stats.pairs).toBe(0)
  })
})
