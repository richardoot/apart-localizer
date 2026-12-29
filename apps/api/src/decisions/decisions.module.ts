import { Module } from '@nestjs/common'
import { AgencyRequestsModule } from '../agency-requests/agency-requests.module'
import { ListingsModule } from '../listings/listings.module'
import { WorkspaceModule } from '../workspace/workspace.module'
import { DecisionSettingsService } from './decision-settings.service'
import {
  DecisionRulesController,
  DecisionsController,
} from './decisions.controller'
import { DecisionsService } from './decisions.service'

/**
 * Lot 21 : les décisions à plusieurs. Porte aussi la route du statut
 * (`/listings/:id/status`), qui passe par la règle : les annonces ne
 * dépendent pas de ce module, il dépend d'elles.
 */
@Module({
  imports: [ListingsModule, WorkspaceModule, AgencyRequestsModule],
  controllers: [DecisionsController, DecisionRulesController],
  providers: [DecisionsService, DecisionSettingsService],
  exports: [DecisionsService],
})
export class DecisionsModule {}
