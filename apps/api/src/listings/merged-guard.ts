import { ConflictException, HttpStatus } from '@nestjs/common'
import { mergedListingRefusal } from '@apart/domain'
import type { Member, Prisma } from '../generated/prisma'

/**
 * Lot 36 (ADR 0054) : une fiche fusionnée est supprimée au bout de sept
 * jours. Une visite, une offre, un prix, un avis, une tâche ou un message qui
 * y serait encore écrit partirait avec elle : toute écriture est refusée. Le
 * refus porte la fiche gardée (`mergedIntoId`), pour que la file hors ligne
 * du mode visite l'y renvoie.
 *
 * Des fonctions, sans module : les offres, visites, avis, tâches, études et
 * échanges les appellent sans dépendre des annonces.
 */
export function mergedListingConflict(kept: {
  id: string
  title: string
}): ConflictException {
  return new ConflictException({
    statusCode: HttpStatus.CONFLICT,
    message: mergedListingRefusal(kept.title),
    mergedIntoId: kept.id,
  })
}

/** Refuse (409) d'écrire sur une fiche fusionnée ; muet si elle n'existe pas ici. */
export async function assertListingOpen(
  db: Pick<Prisma.TransactionClient, 'listing'>,
  member: Pick<Member, 'workspaceId'>,
  listingId: string
): Promise<void> {
  const row = await db.listing.findFirst({
    where: { id: listingId, workspaceId: member.workspaceId },
    select: { mergedInto: { select: { id: true, title: true } } },
  })
  if (row?.mergedInto) throw mergedListingConflict(row.mergedInto)
}
