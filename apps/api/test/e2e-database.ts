/**
 * A throwaway database for each e2e spec file, created on a real Postgres
 * with PostGIS (`TEST_DATABASE_URL`, by default the docker/test-db.yml server
 * on port 54329; Supabase CLI's database on 54322 works too).
 *
 * Why a real server rather than an embedded one: the schema leans on
 * PostGIS (`geography` columns, GiST indexes, ST_DWithin), which no embedded
 * Postgres ships. CI starts the same image as a service container.
 *
 * The schema is provisioned by replaying prisma/migrations in order, which
 * exercises the migration chain on every run. The client is built on
 * `@prisma/adapter-pg`, the very adapter PrismaService uses in production.
 */
import { randomBytes } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'
import { PrismaClient } from '../src/generated/prisma'
import type { PrismaService } from '../src/prisma/prisma.service'

const MIGRATIONS_DIR = path.join(__dirname, '..', 'prisma', 'migrations')

export const DEFAULT_TEST_DATABASE_URL =
  'postgresql://postgres:postgres@127.0.0.1:54329/postgres'

/** Migration files in application order (directory names are timestamps). */
export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort()
    .map(name => path.join(MIGRATIONS_DIR, name, 'migration.sql'))
}

export interface E2eDatabase {
  /**
   * A client with the one addition PrismaService makes to PrismaClient —
   * `poolStats`, which the health report reads — so the app can take it in
   * PrismaService's place without noticing.
   */
  prisma: PrismaClient & { poolStats: PrismaService['poolStats'] }
  /** Where this database lives, for a process of its own to connect to. */
  connectionString: string
  /** Raw SQL against the test database. */
  query: <T = unknown>(sql: string, values?: unknown[]) => Promise<T[]>
  /** Empties every application table, for isolation between tests of one file. */
  truncateAll: () => Promise<void>
  /** Disconnects and drops the database. */
  close: () => Promise<void>
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url)
  parsed.pathname = `/${database}`
  return parsed.toString()
}

/**
 * Drops a throwaway database once nobody is connected to it any more.
 *
 * `pool.end()` resolves as soon as its clients are removed, before the
 * server has seen them disconnect. A `DROP DATABASE … WITH (FORCE)` sent
 * right away can therefore terminate a backend whose client is still
 * closing: that client then receives « terminating connection due to
 * administrator command » (57P01) with nobody listening, an uncaught
 * exception that fails a run in which every test passed. So wait for the
 * backends to go (five seconds at most), and keep FORCE as a last resort.
 */
export async function dropE2eDatabase(
  admin: Pool,
  name: string
): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const { rows } = await admin.query<{ connected: number }>(
      'SELECT count(*)::int AS connected FROM pg_stat_activity WHERE datname = $1',
      [name]
    )
    if ((rows[0]?.connected ?? 0) === 0) break
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
}

/** Des données insérées juste avant une migration (nom du dossier), pour la tester. */
export interface BeforeMigration {
  name: string
  run: (pool: Pool) => Promise<void>
}

export async function createE2eDatabase(
  before?: BeforeMigration
): Promise<E2eDatabase> {
  const adminUrl = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL
  const name = `e2e_${process.pid}_${randomBytes(4).toString('hex')}`
  const admin = new Pool({ connectionString: adminUrl, max: 1 })
  try {
    await admin.query(`CREATE DATABASE "${name}"`)
  } catch (error) {
    await admin.end()
    throw new Error(
      `Could not create the e2e database on ${adminUrl.replace(/:[^:@/]+@/, ':***@')}. ` +
        'Start it with `pnpm db:test:up` (or `supabase start`) and set TEST_DATABASE_URL.\n' +
        (error instanceof Error ? error.message : String(error)),
      { cause: error }
    )
  }

  const connectionString = withDatabase(adminUrl, name)
  const pool = new Pool({ connectionString })

  try {
    for (const file of migrationFiles()) {
      const sql = readFileSync(file, 'utf8')
      if (path.basename(path.dirname(file)) === before?.name) {
        await before.run(pool)
      }
      try {
        await pool.query(sql)
      } catch (error) {
        throw new Error(
          `Migration ${path.basename(path.dirname(file))} failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
          { cause: error }
        )
      }
    }
  } catch (error) {
    // Nothing left behind on the shared server.
    await pool.end()
    await dropE2eDatabase(admin, name)
    await admin.end()
    throw error
  }

  const prisma = Object.assign(
    new PrismaClient({ adapter: new PrismaPg(pool) }),
    {
      poolStats: () => ({
        total: pool.totalCount,
        idle: pool.idleCount,
        waiting: pool.waitingCount,
      }),
    }
  )

  return {
    prisma,
    connectionString,
    query: async <T = unknown>(
      sql: string,
      values?: unknown[]
    ): Promise<T[]> => {
      const result = await pool.query(sql, values)
      return result.rows as T[]
    },
    truncateAll: async () => {
      const rows = await pool.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'app' AND tablename <> '_prisma_migrations'`
      )
      const tables = rows.rows.map(r => `"app"."${r.tablename}"`).join(', ')
      if (tables) await pool.query(`TRUNCATE ${tables} CASCADE`)
    },
    close: async () => {
      await prisma.$disconnect()
      await pool.end()
      await dropE2eDatabase(admin, name)
      await admin.end()
    },
  }
}
