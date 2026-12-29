import { ZodError } from 'zod'
import { Prisma } from '../generated/prisma'

/** Codes Prisma d'une valeur que la base refuse : trop longue, hors bornes, contrainte. */
const DATA_CODES = new Set([
  'P2000',
  'P2002',
  'P2003',
  'P2004',
  'P2005',
  'P2006',
  'P2007',
  'P2011',
  'P2012',
  'P2019',
  'P2020',
  'P2023',
  'P2033',
])
/** SQLSTATE : classe 22 (donnée), classe 23 (contrainte). */
const DATA_SQLSTATE = /^2[23][0-9A-Z]{3}$/

/**
 * Vrai si réessayer la même écriture échouerait de nouveau, parce que la
 * donnée elle-même est refusée. Un délai, une coupure, un interblocage ou une
 * erreur inconnue sont tenus pour passagers : rien n'est perdu à attendre.
 */
export function isDataError(error: unknown): boolean {
  if (error instanceof ZodError) return true
  if (error instanceof Prisma.PrismaClientValidationError) return true
  return hasDataCode(error, 0)
}

/** Le code est sur l'erreur, ou sur celle du pilote qu'elle enveloppe. */
function hasDataCode(value: unknown, depth: number): boolean {
  if (typeof value !== 'object' || value === null || depth > 5) return false
  const at = value as Record<string, unknown>
  for (const code of [at.code, at.originalCode]) {
    if (typeof code !== 'string') continue
    if (DATA_CODES.has(code) || DATA_SQLSTATE.test(code)) return true
  }
  return [at.meta, at.driverAdapterError, at.cause].some(inner =>
    hasDataCode(inner, depth + 1)
  )
}
