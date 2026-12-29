import { createZodDto } from 'nestjs-zod'
import {
  DuplicateCompareQuerySchema,
  DuplicateGroupSchema,
  DuplicateGroupsResultSchema,
  DuplicatesDistinctInputSchema,
  DuplicatesDistinctResultSchema,
  DuplicatesReopenInputSchema,
  ListingMergeGroupInputSchema,
  ListingMergeGroupResultSchema,
  ListingMergesUndoInputSchema,
  ListingMergesUndoResultSchema,
} from '@apart/contracts'

/** Lot 36 : les doublons à confirmer, groupe par groupe. */
export class DuplicateGroupsResultDto extends createZodDto(
  DuplicateGroupsResultSchema
) {}
export class DuplicateGroupDto extends createZodDto(DuplicateGroupSchema) {}
export class DuplicateCompareQueryDto extends createZodDto(
  DuplicateCompareQuerySchema
) {}
export class DuplicatesDistinctInputDto extends createZodDto(
  DuplicatesDistinctInputSchema
) {}
export class DuplicatesReopenInputDto extends createZodDto(
  DuplicatesReopenInputSchema
) {}
export class DuplicatesDistinctResultDto extends createZodDto(
  DuplicatesDistinctResultSchema
) {}
export class ListingMergeGroupInputDto extends createZodDto(
  ListingMergeGroupInputSchema
) {}
export class ListingMergeGroupResultDto extends createZodDto(
  ListingMergeGroupResultSchema
) {}
export class ListingMergesUndoInputDto extends createZodDto(
  ListingMergesUndoInputSchema
) {}
export class ListingMergesUndoResultDto extends createZodDto(
  ListingMergesUndoResultSchema
) {}
