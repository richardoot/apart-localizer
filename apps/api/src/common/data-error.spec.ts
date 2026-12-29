import { z } from 'zod'
import { describe, expect, it } from 'vitest'
import { Prisma } from '../generated/prisma'
import { isDataError } from './data-error'

const known = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('erreur', {
    code,
    clientVersion: 'test',
    ...(meta ? { meta } : {}),
  })

describe('isDataError', () => {
  it('reconnaît une valeur que la base ou le schéma refuse', () => {
    expect(isDataError(known('P2020'))).toBe(true)
    expect(isDataError(known('P2010', { code: '22P05' }))).toBe(true)
    expect(
      isDataError(
        known('P2010', {
          driverAdapterError: { cause: { originalCode: '23514' } },
        })
      )
    ).toBe(true)
    expect(isDataError(z.string().safeParse(1).error)).toBe(true)
  })

  it('tient tout le reste pour passager', () => {
    // Délai, transaction expirée, interblocage, requête annulée, coupure.
    for (const code of ['P1001', 'P2024', 'P2028', 'P2034']) {
      expect(isDataError(known(code))).toBe(false)
    }
    for (const code of ['40P01', '57014', '55P03', '08006', 'ECONNRESET']) {
      expect(isDataError(Object.assign(new Error('x'), { code }))).toBe(false)
    }
    expect(isDataError(new Error('inconnue'))).toBe(false)
    expect(isDataError(null)).toBe(false)
  })
})
