import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodResponse } from 'nestjs-zod'
import { CurrentMember } from '../auth/decorators/current-member.decorator'
import { SupabaseGuard } from '../auth/guards/supabase.guard'
import type { Member } from '../generated/prisma'
import {
  DuplicateCompareQueryDto,
  DuplicateGroupDto,
  DuplicateGroupsResultDto,
  DuplicatesDistinctInputDto,
  DuplicatesDistinctResultDto,
  DuplicatesReopenInputDto,
  ListingMergeGroupInputDto,
  ListingMergeGroupResultDto,
  ListingMergesUndoInputDto,
  ListingMergesUndoResultDto,
} from './dto/duplicate-groups.dto'
import { DuplicateGroupsService } from './duplicate-groups.service'
import { ListingMergeService } from './listing-merge.service'

/**
 * Lot 36 (ADR 0054) : « Doublons à confirmer », dans l'application seulement.
 * Lire les groupes, fusionner un groupe en une action, l'annuler, dire que ce
 * sont des biens différents, revenir sur cette réponse. Tout est rejouable
 * sans effet de plus. Déclaré avant `ListingsController`.
 */
@ApiTags('listings')
@ApiBearerAuth()
@UseGuards(SupabaseGuard)
@Controller()
export class DuplicateGroupsController {
  constructor(
    private readonly groups: DuplicateGroupsService,
    private readonly merges: ListingMergeService
  ) {}

  @Get('duplicates/groups')
  @ApiOperation({
    summary:
      'Les questions « même bien ? » en attente, regroupées par bien (A~B et B~C : un groupe de trois) : les fiches côte à côte, ce qui se ressemble et ce qui diffère, la fiche à garder, les valeurs en conflit ; lecture seule',
  })
  @ZodResponse({ status: 200, type: DuplicateGroupsResultDto })
  list(@CurrentMember() member: Member): Promise<DuplicateGroupsResultDto> {
    return this.groups.groups(member)
  }

  @Get('duplicates/compare')
  @ApiOperation({
    summary:
      'La même comparaison pour les annonces choisies (`ids`, séparés par des virgules) ; 404 si l’une n’existe plus ou est déjà fusionnée ; lecture seule',
  })
  @ZodResponse({ status: 200, type: DuplicateGroupDto })
  compare(
    @CurrentMember() member: Member,
    @Query() query: DuplicateCompareQueryDto
  ): Promise<DuplicateGroupDto> {
    return this.groups.compare(member, query.ids)
  }

  @Post('duplicates/distinct')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Ces paires sont des biens différents : leurs questions sont tranchées et ne reviennent plus ; journalisé des deux côtés ; une paire déjà tranchée est ignorée',
  })
  @ZodResponse({ status: 200, type: DuplicatesDistinctResultDto })
  distinct(
    @CurrentMember() member: Member,
    @Body() body: DuplicatesDistinctInputDto
  ): Promise<DuplicatesDistinctResultDto> {
    return this.merges.declareDistinctPairs(member, body.pairs)
  }

  @Post('duplicates/reopen')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Annule « des biens différents » : la question revient si elle était posée (`asked`) ; journalisé',
  })
  @ZodResponse({ status: 200, type: DuplicatesDistinctResultDto })
  reopen(
    @CurrentMember() member: Member,
    @Body() body: DuplicatesReopenInputDto
  ): Promise<DuplicatesDistinctResultDto> {
    return this.merges.reopenPairs(member, body.pairs)
  }

  @Post('listings/:id/merge-group')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Fusionne plusieurs doublons dans la fiche `:id` en une transaction, avec les valeurs choisies (`choices`) ; une fiche déjà fusionnée dans celle-ci est ignorée ; refusé (409) si une fiche a changé depuis (`expected`) ou ne peut pas être absorbée : rien n’est alors écrit',
  })
  @ZodResponse({ status: 200, type: ListingMergeGroupResultDto })
  mergeGroup(
    @CurrentMember() member: Member,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ListingMergeGroupInputDto
  ): Promise<ListingMergeGroupResultDto> {
    return this.merges.mergeGroup(member, id, body)
  }

  @Post('listing-merges/undo')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Annule plusieurs fusions en une transaction, de la dernière à la première ; une fusion déjà annulée est ignorée ; refusé (409) après sept jours',
  })
  @ZodResponse({ status: 200, type: ListingMergesUndoResultDto })
  undo(
    @CurrentMember() member: Member,
    @Body() body: ListingMergesUndoInputDto
  ): Promise<ListingMergesUndoResultDto> {
    return this.merges.undoGroup(member, body.mergeIds)
  }
}
