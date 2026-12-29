import { LISTING_STATUS_LABELS, OFFER_RESPONSE_LABELS } from '@apart/contracts'
import type {
  ActivityActor,
  MemberRole,
  NotificationType,
} from '@apart/contracts'
import { activityActorName } from './activity.js'
import type { ActivityRecord } from './activity.js'
import {
  decisionNotificationText,
  decisionNotificationType,
  decisionRecipients,
  validationStep,
} from './decision-activity.js'
import { formatEuros, plural, pluralWord } from './format.js'
import { opinionNotificationText } from './opinion-activity.js'
import { fitChangeFromListing } from './whats-new.js'

/**
 * Quelles notifications une écriture journalisée fait naître (besoin S7), et
 * pour qui. Règles :
 *  - une action ne notifie jamais son auteur, sauf une annonce ajoutée (ou
 *    entrée dans un critère) par Claude au MCP : le membre ne l'a pas vue à
 *    l'écran ;
 *  - une tâche assignée ne notifie que le membre assigné ;
 *  - une écriture du système (alerte e-mail reçue) notifie tous les membres ;
 *  - une exploration des portails par Claude (lot 16) qui trouve des
 *    annonces à valider ne fait qu'une notification, aux autres membres : le
 *    membre pour qui Claude a exploré a vu le résumé dans la conversation ;
 *  - une annonce jamais gardée (lot 34) ne prévient que par ses décisions,
 *    ses avis et ses tâches confiées ;
 *  - l'arrivée d'un membre invité (invitation acceptée) ne notifie que les
 *    propriétaires (lot 8) ; la première connexion d'un membre pré-créé
 *    (import) est journalisée sans notification.
 * Les préférences par type et par canal s'appliquent ensuite, côté API.
 */

/** Lot 16 : l'étape « À valider » de la page Annonces (lot 21 : `?etape=`). */
export const DRAFTS_INBOX_URL = '/annonces?etape=a-valider'

export interface NotificationEvent extends ActivityRecord {
  listingId: string | null
}

export interface NotificationDraft {
  recipientId: string
  type: NotificationType
  title: string
  body: string
  url: string | null
  listingId: string | null
}

export interface NotificationContext {
  /** Les membres actifs de l'espace ; le rôle sert aux notifications des propriétaires. */
  members: readonly (Pick<ActivityActor, 'id' | 'displayName'> & {
    role?: MemberRole
  })[]
  listingTitle: string | null
  /**
   * Lot 34 : l'annonce n'a jamais été gardée (à valider, ou écartée depuis) :
   * seules les décisions, les avis et les tâches confiées préviennent.
   */
  listingNeverKept?: boolean
}

/** Lot 34 : ce qui prévient même pour une annonce jamais gardée. */
const NEVER_KEPT_TYPES: readonly NotificationType[] = [
  'decision_proposed',
  'decision_resolved',
  'opinion_added',
  'task_assigned',
]

function field(record: unknown, key: string): unknown {
  return typeof record === 'object' && record !== null
    ? (record as Record<string, unknown>)[key]
    : undefined
}

/** Lot 21 : une décision à plusieurs a sa propre notification. */
function isQuietCriteriaChange(after: unknown): boolean {
  return field(after, 'quiet') === true
}

function str(record: unknown, key: string): string | null {
  const value = field(record, key)
  return typeof value === 'string' ? value : null
}

/** Le type de notification d'une action, ou null si elle n'en fait pas naître. */
export function notificationTypeOf(
  event: NotificationEvent
): NotificationType | null {
  // Lot 21 : les décisions à plusieurs (une notification par session de tri).
  const decisionType = decisionNotificationType(event.action, event.after)
  if (decisionType !== undefined) return decisionType
  switch (event.action) {
    case 'listing.created':
      return 'listing_created'
    case 'listing.status_changed':
      // Lot 34 : garder une annonce à valider l'ajoute au suivi ; l'écarter
      // ou la remettre à valider ne prévient personne.
      switch (validationStep(event.before, event.after)) {
        case 'kept':
          return 'listing_created'
        case 'dismissed':
        case 'restored':
          return null
        default:
          return 'status_changed'
      }
    case 'task.created':
      return str(event.after, 'assigneeId') ? 'task_assigned' : null
    case 'task.updated': {
      const next = str(event.after, 'assigneeId')
      return next && next !== str(event.before, 'assigneeId')
        ? 'task_assigned'
        : null
    }
    case 'criteria.matched':
      // Lot 14 : seulement quand l'annonce a bougé ; une entrée due à un
      // critère ou aux hypothèses modifiés, ou au rattrapage, n'alerte pas.
      return fitChangeFromListing(event.after) &&
        !isQuietCriteriaChange(event.after)
        ? 'criteria_matched'
        : null
    case 'offer.updated': {
      const response = str(event.after, 'response')
      return response &&
        response !== 'pending' &&
        response !== str(event.before, 'response')
        ? 'offer_response'
        : null
    }
    case 'draft.received':
      return Number(field(event.after, 'created') ?? 0) > 0
        ? 'drafts_received'
        : null
    case 'exploration.recorded':
      // Lot 16 : seulement quand l'exploration a trouvé des annonces à valider.
      return Number(field(event.after, 'draftsCreated') ?? 0) > 0
        ? 'drafts_received'
        : null
    case 'member.joined':
      return str(event.after, 'via') === 'invitation' ? 'member_joined' : null
    case 'listing.checked': {
      // Lot 15 : une vérification qui a trouvé quelque chose (jamais une
      // vérification inchangée ni une page inaccessible).
      const outcome = str(event.after, 'outcome')
      return outcome === 'changed' ||
        outcome === 'offline' ||
        outcome === 'republished'
        ? 'listing_checked'
        : null
    }
    case 'agency_request.answered':
      // Lot 17 : réponse de l'annonceur enregistrée (champs complétés).
      return 'agency_answer'
    case 'listing_link.added':
      // Lot 18 : un lien ajouté par Claude ou rattaché d'office (exploration,
      // alerte e-mail) ; jamais un lien collé par un membre dans l'application.
      return event.channel === 'web' ? null : 'listing_checked'
    case 'listing.merged':
      // Lot 27 : deux fiches n'en font plus qu'une ; les autres membres le
      // savent, que la fusion vienne de l'application ou de Claude.
      return 'listing_checked'
    case 'opinion.created':
    case 'opinion.updated':
      // Lot 20 : un avis donné ou mis à jour prévient les autres membres.
      return 'opinion_added'
    default:
      return null
  }
}

/** Les destinataires d'une notification de ce type. */
export function notificationRecipients(
  event: NotificationEvent,
  type: NotificationType,
  memberIds: readonly string[],
  ownerIds: readonly string[] = []
): string[] {
  if (type === 'member_joined') {
    return ownerIds.filter(
      id => id !== event.actorMemberId && memberIds.includes(id)
    )
  }
  if (type === 'task_assigned') {
    const assignee = str(event.after, 'assigneeId')
    return assignee &&
      assignee !== event.actorMemberId &&
      memberIds.includes(assignee)
      ? [assignee]
      : []
  }
  const outsideApp =
    event.channel === 'mcp' &&
    (type === 'listing_created' || type === 'criteria_matched')
  return memberIds.filter(
    id =>
      outsideApp || event.actorMemberId === null || id !== event.actorMemberId
  )
}

/** Les notifications d'une écriture : titre, texte, lien, destinataire. */
export function notificationsForActivity(
  event: NotificationEvent,
  context: NotificationContext
): NotificationDraft[] {
  const type = notificationTypeOf(event)
  if (!type) return []
  if (context.listingNeverKept && !NEVER_KEPT_TYPES.includes(type)) return []
  const names = new Map(context.members.map(m => [m.id, m]))
  const who = activityActorName(event, names)
  const title = context.listingTitle ?? 'une annonce'
  const url = event.listingId ? `/annonces/${event.listingId}` : null
  if (type === 'decision_proposed' || type === 'decision_resolved') {
    // Lot 21 : le texte d'un retour de tri est propre à chaque auteur.
    return decisionRecipients(
      event.action,
      event.after,
      event.actorMemberId,
      context.members.map(m => m.id)
    ).map(recipientId => ({
      recipientId,
      type,
      ...decisionNotificationText({
        action: event.action,
        before: event.before,
        after: event.after,
        actorName:
          (event.actorMemberId
            ? names.get(event.actorMemberId)?.displayName
            : null) ?? 'Un membre',
        listingId: event.listingId,
        listingTitle: context.listingTitle,
        recipientId,
      }),
      listingId: event.listingId,
    }))
  }
  if (type === 'opinion_added') {
    // Lot 20 : une phrase par destinataire (désaccords avec lui, ou « à toi
    // de noter » sans les notes) ; le prénom du membre, même par Claude.
    const actorName =
      (event.actorMemberId
        ? names.get(event.actorMemberId)?.displayName
        : null) ?? 'Un membre'
    return notificationRecipients(
      event,
      type,
      context.members.map(m => m.id)
    ).map(recipientId => ({
      recipientId,
      type,
      ...opinionNotificationText({
        action: event.action,
        after: event.after,
        actorName,
        recipientId,
        listingTitle: title,
      }),
      url,
      listingId: event.listingId,
    }))
  }
  let heading: string
  let body: string
  switch (type) {
    case 'listing_created': {
      heading = `Nouvelle annonce : ${title}`
      const price = field(event.after, 'price')
      body = `${event.action === 'listing.created' ? 'Ajoutée' : 'Gardée'} par ${who}${typeof price === 'number' ? `, ${formatEuros(price)}` : ''}.`
      break
    }
    case 'status_changed': {
      const from = str(event.before, 'status')
      const to = str(event.after, 'status')
      const label = (s: string | null) =>
        s ? ((LISTING_STATUS_LABELS as Record<string, string>)[s] ?? s) : '—'
      heading = `Statut : ${title}`
      body = `${who} : ${label(from)} → ${label(to)}.`
      break
    }
    case 'task_assigned':
      heading = `Tâche pour toi : ${str(event.after, 'label') ?? str(event.before, 'label') ?? 'nouvelle tâche'}`
      body = `Assignée par ${who}, annonce « ${title} ».`
      break
    case 'criteria_matched': {
      const criteria = field(event.after, 'criteria')
      const list = Array.isArray(criteria)
        ? criteria
            .map(c => str(c, 'name'))
            .filter((n): n is string => Boolean(n))
        : []
      heading = `Dans ton critère : ${title}`
      body = `L'annonce entre dans ${list.map(n => `« ${n} »`).join(', ') || 'un critère'}.`
      break
    }
    case 'offer_response': {
      const response = str(event.after, 'response') ?? 'pending'
      const counter = field(event.after, 'counterAmount')
      heading = `Réponse à l'offre : ${title}`
      body = `${(OFFER_RESPONSE_LABELS as Record<string, string>)[response] ?? response}${response === 'counter_offer' && typeof counter === 'number' ? ` à ${formatEuros(counter)}` : ''} (enregistrée par ${who}).`
      break
    }
    case 'drafts_received': {
      if (event.action === 'exploration.recorded') {
        const count = Number(field(event.after, 'draftsCreated') ?? 0)
        const summary = str(event.after, 'summary')
        heading = `Claude a trouvé ${count} annonce${count > 1 ? 's' : ''} à valider`
        body = `${who} a exploré les portails${summary ? ` (${summary})` : ''}. Rien n’est suivi sans ton choix.`
        break
      }
      const count = Number(field(event.after, 'created') ?? 0)
      const subject = str(event.after, 'subject')
      heading = `${plural(count, 'annonce')} ${pluralWord(count, 'reçue')} par e-mail`
      body = `À valider${subject ? ` : « ${subject.slice(0, 120)} »` : ''}.`
      break
    }
    case 'listing_checked': {
      if (event.action === 'listing_link.added') {
        heading = `Nouveau lien : ${title}`
        body = `${str(event.after, 'summary') ?? 'Lien ajouté'} (${field(event.after, 'auto') === true ? 'rattaché d’office' : 'ajouté'} par ${who}).`
        break
      }
      if (event.action === 'listing.merged') {
        heading = `Fiches fusionnées : ${title}`
        body = `${str(event.after, 'summary') ?? 'Un doublon a été fusionné dans cette fiche'} (par ${who}). La fusion s’annule depuis la fiche.`
        break
      }
      heading = `Mise à jour : ${title}`
      body = `${str(event.after, 'summary') ?? 'Annonce vérifiée sur le portail'} (vérifiée par ${who}).`
      break
    }
    case 'agency_answer': {
      heading = `Réponse de l'agence : ${title}`
      body = `${str(event.after, 'summary') ?? 'Réponse enregistrée'} (enregistrée par ${who}).`
      break
    }
    case 'member_joined': {
      const name =
        (event.actorMemberId
          ? names.get(event.actorMemberId)?.displayName
          : null) ??
        str(event.after, 'displayName') ??
        'Un membre'
      heading = `${name} a rejoint l'espace`
      body = `${name} a accepté l'invitation et voit désormais les annonces, avis et tâches de l'espace.`
      break
    }
  }
  return notificationRecipients(
    event,
    type,
    context.members.map(m => m.id),
    context.members.filter(m => m.role === 'owner').map(m => m.id)
  ).map(recipientId => ({
    recipientId,
    type,
    title: heading,
    body,
    url:
      type === 'drafts_received'
        ? DRAFTS_INBOX_URL
        : type === 'member_joined'
          ? '/espace'
          : type === 'listing_checked' &&
              url &&
              event.action !== 'listing_link.added' &&
              event.action !== 'listing.merged'
            ? `${url}?onglet=historique`
            : type === 'agency_answer' && url
              ? `${url}?onglet=a-faire`
              : url,
    listingId: event.listingId,
  }))
}
