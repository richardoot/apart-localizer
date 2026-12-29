import type { PrismaClient } from '../../apps/api/src/generated/prisma/index.js'
import type { GeoService } from '../../apps/api/src/geo/geo.service.js'
import { DuplicatesService } from '../../apps/api/src/listings/duplicates.service.js'
import type { PrismaService } from '../../apps/api/src/prisma/prisma.service.js'

/**
 * Rattrapage du lot 35 (ADR 0053) : pose les questions « même bien ? » entre
 * les annonces déjà enregistrées, avec le service de l'API (même jugement,
 * mêmes exclusions). Une paire déclarée distincte ou déjà en question n'est
 * pas reposée. Idempotent.
 */
export async function refreshDuplicates(
  deps: { prisma: PrismaClient; geo: GeoService },
  options: {
    dryRun: boolean
    workspace?: string | undefined
    log?: (line: string) => void
  }
): Promise<{ listings: number; pairs: number }> {
  const service = new DuplicatesService(
    deps.prisma as unknown as PrismaService,
    deps.geo
  )
  const listings = await deps.prisma.listing.findMany({
    where: {
      mergedIntoId: null,
      ...(options.workspace ? { workspace: { name: options.workspace } } : {}),
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true, title: true, workspaceId: true },
  })
  const titles = new Map(listings.map(l => [l.id, l.title]))
  const seen = new Set<string>()
  for (const { id, title, workspaceId } of listings) {
    const asked = await service.refreshQuestions(
      { id: null, workspaceId },
      id,
      'system',
      { dryRun: options.dryRun }
    )
    for (const other of asked) {
      const pair = [id, other].sort().join(' ')
      if (seen.has(pair)) continue
      seen.add(pair)
      options.log?.(
        `- « ${title} » et « ${titles.get(other) ?? other} »${options.dryRun ? ' [simulation]' : ''}`
      )
    }
  }
  return { listings: listings.length, pairs: seen.size }
}
