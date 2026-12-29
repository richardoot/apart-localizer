import {
  ACTIVE_LISTING_STATUSES,
  LISTING_PORTAL_LABELS,
  PORTAL_BLOCK_HOURS,
} from '@apart/contracts'
import type {
  ListingPortal,
  UpdateWorklist,
  UpdateWorklistQuery,
  WorklistItem,
  WorklistLink,
  WorklistLinkFacts,
  WorklistListingFacts,
  WorklistPriority,
  WorklistRef,
} from '@apart/contracts'
import { formatCheckDay } from './listing-checks.js'

/**
 * Lot 38 (ADR 0056) : la liste de travail d'une mise à jour. Quelles
 * annonces relire, dans quel ordre, quelles pages ouvrir. Une page relue sort
 * de la liste : rappeler l'outil donne la suite, après une interruption
 * aussi. Un portail bloqué il y a peu attend ; une page inaccessible n'est
 * pas comptée comme vérifiée. Pur.
 */

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** Les portails dont un blocage vaut pour toutes les pages (un site d'agence n'en est pas un). */
const isOnePortal = (portal: ListingPortal): boolean =>
  portal !== 'agence' && portal !== 'autre'

/**
 * Les portails bloqués : ceux dont la vérification la plus récente, il y a
 * moins de `PORTAL_BLOCK_HOURS` heures, n'a pas pu lire la page. Une page lue
 * ensuite sur le même portail lève le blocage.
 */
export function blockedPortalsOf(
  checks: readonly {
    portal: ListingPortal
    inaccessible: boolean
    checkedAt: string
  }[],
  now: Date
): ListingPortal[] {
  const latest = new Map<ListingPortal, { inaccessible: boolean; at: number }>()
  for (const check of checks) {
    const at = Date.parse(check.checkedAt)
    const known = latest.get(check.portal)
    if (!isOnePortal(check.portal) || (known && known.at >= at)) continue
    latest.set(check.portal, { inaccessible: check.inaccessible, at })
  }
  return [...latest]
    .filter(
      ([, run]) =>
        run.inaccessible &&
        now.getTime() - run.at < PORTAL_BLOCK_HOURS * HOUR_MS
    )
    .map(([portal]) => portal)
}

export interface WorklistRules {
  now: Date
  staleDays: number
  blocked: readonly ListingPortal[]
  /** Annonces demandées une à une : relues même si elles l'ont été récemment. */
  forced: boolean
  /** Le membre a débloqué le portail : les pages inaccessibles reviennent. */
  retry: boolean
}

type LinkState = 'open' | 'blocked' | 'idle'

function linkState(
  link: WorklistLinkFacts,
  facts: WorklistListingFacts,
  rules: WorklistRules
): { state: LinkState; why: string } {
  const now = rules.now.getTime()
  if (!link.online && !rules.forced) {
    return { state: 'idle', why: 'plus en ligne au dernier passage' }
  }
  const checkedAt =
    link.lastCheckedAt ??
    // Une vérification d'avant les liens (lot 18) vaut pour le seul lien.
    (facts.links.length === 1 ? facts.lastCheckedAt : null)
  const age = now - Date.parse(checkedAt ?? link.createdAt)
  const due =
    rules.forced || link.inaccessible || age > rules.staleDays * DAY_MS
  if (!due) {
    return {
      state: 'idle',
      why: checkedAt
        ? `relue le ${formatCheckDay(checkedAt)}`
        : `ajoutée le ${formatCheckDay(link.createdAt)}`,
    }
  }
  if (rules.blocked.includes(link.portal)) {
    return {
      state: 'blocked',
      why: `${LISTING_PORTAL_LABELS[link.portal]} a bloqué l’accès il y a peu`,
    }
  }
  if (
    link.inaccessible &&
    !rules.forced &&
    !rules.retry &&
    age < PORTAL_BLOCK_HOURS * HOUR_MS
  ) {
    return { state: 'blocked', why: 'page inaccessible il y a peu' }
  }
  if (link.inaccessible) {
    return { state: 'open', why: 'page inaccessible au dernier passage' }
  }
  if (!link.online) {
    return { state: 'open', why: 'plus en ligne au dernier passage' }
  }
  return {
    state: 'open',
    why: checkedAt
      ? `pas relue depuis le ${formatCheckDay(checkedAt)}`
      : `jamais relue depuis son ajout le ${formatCheckDay(link.createdAt)}`,
  }
}

/** Les liens d'une annonce, tous, avec ceux à ouvrir d'abord. */
export function worklistLinks(
  facts: WorklistListingFacts,
  rules: WorklistRules
): (WorklistLink & { state: LinkState })[] {
  const links = facts.links.map(link => {
    const { state, why } = linkState(link, facts, rules)
    return {
      linkId: link.id,
      portal: link.portal,
      url: link.url,
      price: link.price,
      online: link.online,
      lastCheckedAt: link.lastCheckedAt,
      open: state === 'open',
      why,
      state,
    }
  })
  return [...links.filter(l => l.open), ...links.filter(l => !l.open)]
}

const PRIORITY_ORDER: readonly WorklistPriority[] = [
  'engaged',
  'tracked',
  'to_validate',
  'out',
]

const PRIORITY_TEXT: Record<WorklistPriority, string> = {
  engaged: 'visite ou offre en cours',
  tracked: 'à étudier',
  to_validate: 'à valider',
  out: 'hors critères',
}

/** Une visite ou une offre d'abord, puis à étudier, à valider, hors critères. */
export function worklistPriority(
  facts: Pick<WorklistListingFacts, 'status' | 'fitLevel'>
): WorklistPriority {
  if (facts.status === 'to_validate') return 'to_validate'
  if (facts.status !== 'to_study') return 'engaged'
  return facts.fitLevel === 'out' ? 'out' : 'tracked'
}

const refOf = (facts: WorklistListingFacts): WorklistRef => ({
  listingId: facts.id,
  title: facts.title,
  status: facts.status,
})

/** La liste de travail : fournée, ce qui reste, ce qui attend, ce qu'il faut demander. */
export function updateWorklist(input: {
  listings: readonly WorklistListingFacts[]
  blocked: readonly ListingPortal[]
  duplicateQuestions: number
  query: Pick<
    UpdateWorklistQuery,
    'staleDays' | 'limit' | 'listingIds' | 'retryBlocked'
  >
  now: Date
  /** L'annonce en cours : ses autres pages passent avant les autres annonces. */
  first?: string | undefined
}): UpdateWorklist {
  const forced = input.query.listingIds !== undefined
  const rules: WorklistRules = {
    now: input.now,
    staleDays: input.query.staleDays,
    blocked: input.blocked,
    forced,
    retry: input.query.retryBlocked,
  }
  const items: WorklistItem[] = []
  const offline: WorklistRef[] = []
  const withoutLink: WorklistRef[] = []
  let waiting = 0
  for (const facts of input.listings) {
    if (
      !forced &&
      facts.status !== 'to_validate' &&
      !ACTIVE_LISTING_STATUSES.includes(facts.status)
    ) {
      continue
    }
    if (facts.links.length === 0) {
      withoutLink.push(refOf(facts))
      continue
    }
    const links = worklistLinks(facts, rules)
    if (!forced && !links.some(l => l.online)) {
      offline.push(refOf(facts))
      continue
    }
    const open = links.filter(l => l.open).length
    if (open === 0) {
      if (links.some(l => l.state === 'blocked')) waiting += 1
      continue
    }
    const priority = worklistPriority(facts)
    items.push({
      listingId: facts.id,
      title: facts.title,
      status: facts.status,
      priority,
      reason: `${PRIORITY_TEXT[priority]}, ${open > 1 ? `${open} pages` : '1 page'} à relire`,
      lastCheckedAt: facts.lastCheckedAt,
      guards: {
        expectedUpdatedAt: facts.updatedAt,
        expectedPrice: facts.price,
      },
      links: links.map(({ state: _state, ...link }) => link),
      missing: [...facts.missing],
    })
  }
  // La plus vieille page à relire décide : relire un lien n'éloigne pas l'autre.
  const added = new Map(
    input.listings.flatMap(l => l.links.map(link => [link.id, link.createdAt]))
  )
  const reference = (item: WorklistItem): number =>
    Math.min(
      ...item.links
        .filter(l => l.open)
        .map(l =>
          Date.parse(l.lastCheckedAt ?? (added.get(l.linkId) as string))
        )
    )
  const later = (item: WorklistItem): number =>
    item.listingId === input.first ? 0 : 1
  items.sort(
    (a, b) =>
      later(a) - later(b) ||
      PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) ||
      reference(a) - reference(b) ||
      a.listingId.localeCompare(b.listingId)
  )
  const shown = items.slice(0, input.query.limit)
  return {
    items: shown,
    total: items.length,
    remaining: items.length - shown.length,
    blockedPortals: [...input.blocked],
    waiting,
    offline,
    withoutLink,
    duplicateQuestions: input.duplicateQuestions,
  }
}
