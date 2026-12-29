import { z } from 'zod'
import { DecisionProposalSchema } from './decisions.js'
import { EvaluatedListingSchema } from './views.js'

/**
 * Lot 21 : une proposition avec ce qu'elle vise, pour le passage du second
 * membre et « À trancher ensemble ». À part de `decisions.ts`, que `views.ts`
 * importe (pas d'import circulaire).
 */
export const DecisionCardSchema = z.object({
  proposal: DecisionProposalSchema,
  listing: EvaluatedListingSchema.nullable(),
})
export type DecisionCard = z.infer<typeof DecisionCardSchema>
