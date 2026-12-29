#!/usr/bin/env tsx
/**
 * Rattrapage du lot 35 (ADR 0053) : cherche les doublons entre les annonces
 * déjà enregistrées et pose la question « même bien ? » sur leurs fiches.
 *
 *   pnpm refresh:duplicates [--dry-run] [--workspace NOM] [--database-url ...]
 *
 * Sans réseau ; ne fusionne et ne supprime rien. Idempotent.
 */
import { parseArgs } from 'node:util'
import { cliArgs } from './lib/cli.js'
import { databaseUrlFrom, elapsed, openDatabase, redact } from './lib/db.js'
import { refreshDuplicates } from './lib/refresh-duplicates.js'

const HELP = `Pose la question « même bien ? » entre les annonces déjà enregistrées (lot 35).

Options :
  --dry-run           liste les paires sans rien écrire
  --workspace NOM     un seul espace (défaut : tous)
  --database-url URL  base cible (défaut DATABASE_URL de apps/api/.env)
  --help              cette aide`

const { values: args } = parseArgs({
  args: cliArgs(),
  options: {
    'dry-run': { type: 'boolean', default: false },
    workspace: { type: 'string' },
    'database-url': { type: 'string' },
    help: { type: 'boolean', default: false },
  },
})

async function main(): Promise<void> {
  if (args.help) {
    console.log(HELP)
    return
  }
  const started = Date.now()
  const url = databaseUrlFrom(args['database-url'])
  const db = openDatabase(url)
  try {
    const { listings, pairs } = await refreshDuplicates(db, {
      dryRun: args['dry-run'],
      workspace: args.workspace,
      log: line => console.log(line),
    })
    console.log(
      `${listings} annonce(s) sur ${redact(url)} : ${pairs} question(s) ${args['dry-run'] ? 'à poser [simulation, rien n’est écrit]' : 'posée(s)'} (${elapsed(started)}).`
    )
  } finally {
    await db.close()
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
