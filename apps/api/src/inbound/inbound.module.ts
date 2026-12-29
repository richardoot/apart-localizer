import { Module } from '@nestjs/common'
import { AiModule } from '../ai/ai.module'
import { ListingsModule } from '../listings/listings.module'
import { DraftsService } from './drafts.service'
import { DraftsController, InboundEmailController } from './inbound.controller'
import { InboundSignatureGuard } from './inbound-signature.guard'
import { InboundEmailService } from './inbound.service'

/** Les alertes e-mail transférées et les annonces trouvées, lues par le connecteur (besoin C9, lot 34). */
@Module({
  imports: [AiModule, ListingsModule],
  controllers: [InboundEmailController, DraftsController],
  providers: [InboundEmailService, DraftsService, InboundSignatureGuard],
  exports: [DraftsService],
})
export class InboundModule {}
