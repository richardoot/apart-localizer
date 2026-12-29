import { Injectable } from '@nestjs/common'
import type { LinkVerdict, PendingDuplicate } from '@apart/contracts'
import { linkIdentity, linkKey, pendingDuplicateOf } from '@apart/domain'
import type { Member } from '../generated/prisma'
import { PrismaService } from '../prisma/prisma.service'
import { mergedLinksOf } from '../inbound/draft-merged-links'
import { DuplicateGroupsService } from './duplicate-groups.service'
import { LegacyDraftsService } from './legacy-drafts.service'

/**
 * Lot 38 (ADR 0056) : retrouver ce que l'espace sait déjà, pour le
 * connecteur : l'annonce d'une adresse de page (« voici un lien »), et les
 * questions « même bien ? » en attente. Lecture seule.
 */
@Injectable()
export class ListingLookupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly legacy: LegacyDraftsService,
    private readonly duplicates: DuplicateGroupsService
  ) {}

  /**
   * L'annonce d'une adresse, à n'importe lequel de ses liens, comme au tri
   * d'une exploration : un lien retiré ou absorbé par une fusion la désigne
   * encore ; une fiche fusionnée mène à la fiche gardée.
   */
  async byUrl(
    member: Member,
    url: string
  ): Promise<{ verdict: LinkVerdict; listingId: string | null }> {
    const { workspaceId } = member
    await this.legacy.ensure(workspaceId)
    const key = linkKey(url)
    const identity = linkIdentity(url)
    const exact = key
      ? await this.prisma.listingLink.findFirst({
          where: { workspaceId, normalizedUrl: key },
          select: { listingId: true },
        })
      : null
    const listingId =
      exact?.listingId ?? (await this.scan(workspaceId, identity))
    if (!listingId) return { verdict: 'unknown', listingId: null }
    return this.verdictOf(workspaceId, listingId)
  }

  /** Les deux formes d'un lien, les liens d'avant et ceux des traces de découverte. */
  private async scan(
    workspaceId: string,
    identity: string | null
  ): Promise<string | null> {
    if (!identity) return null
    const [links, listings, traces] = await Promise.all([
      this.prisma.listingLink.findMany({
        where: { workspaceId },
        select: { listingId: true, url: true },
      }),
      this.prisma.listing.findMany({
        where: { workspaceId, url: { not: null } },
        select: { id: true, url: true },
      }),
      this.prisma.listingDraft.findMany({
        where: { workspaceId, listingId: { not: null } },
        select: { listingId: true, url: true, mergedLinks: true },
      }),
    ])
    const same = (url: string | null): boolean => linkIdentity(url) === identity
    return (
      links.find(l => same(l.url))?.listingId ??
      listings.find(l => same(l.url))?.id ??
      traces.find(
        t => same(t.url) || mergedLinksOf(t).some(link => same(link.url))
      )?.listingId ??
      null
    )
  }

  private async verdictOf(
    workspaceId: string,
    listingId: string
  ): Promise<{ verdict: LinkVerdict; listingId: string }> {
    const row = await this.prisma.listing.findFirstOrThrow({
      where: { id: listingId, workspaceId },
      select: { id: true, status: true, mergedIntoId: true },
    })
    if (row.mergedIntoId) {
      return { verdict: 'merged', listingId: row.mergedIntoId }
    }
    return {
      verdict:
        row.status === 'to_validate' || row.status === 'discarded'
          ? row.status
          : 'tracked',
      listingId: row.id,
    }
  }

  /**
   * Les questions « même bien ? » en attente, une par bien, la plus ancienne
   * d'abord, sans les paires auxquelles le membre a déjà répondu (`skip`).
   */
  async pendingDuplicates(
    member: Member,
    limit: number,
    skip: readonly string[] = []
  ): Promise<{ total: number; questions: PendingDuplicate[] }> {
    const { total, groups } = await this.duplicates.pending(member, limit, skip)
    return { total, questions: groups.map(pendingDuplicateOf) }
  }
}
