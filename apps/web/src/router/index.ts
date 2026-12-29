import { createRouter, createWebHistory } from 'vue-router'
import type { LocationQuery, RouteRecordRaw } from 'vue-router'
import { parseSharedListing } from '@apart/contracts'
import { installLeaveGuard } from '@/composables/useLeaveGuard'
import { FICHE_PAGE_QUERY, listingScroll } from '@/lib/navigation'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth'
import { useLeaveGuardStore } from '@/stores/leave-guard'

const first = (value: LocationQuery[string] | undefined): string | null =>
  (Array.isArray(value) ? value[0] : value) ?? null

/**
 * La cible de partage de la PWA (`share_target`, GET) : ce que la feuille de
 * partage du téléphone transmet (titre, texte, lien) ouvre « Nouvelle
 * annonce » pré-remplie. Rien n'est téléchargé depuis le portail.
 */
export function sharedListingQuery(
  query: LocationQuery
): Record<string, string> {
  const shared = parseSharedListing({
    title: first(query.title),
    text: first(query.text),
    url: first(query.url),
  })
  return {
    partage: '1',
    ...(shared.url ? { url: shared.url } : {}),
    ...(shared.text ? { texte: shared.text.slice(0, 20_000) } : {}),
    ...(shared.title ? { titre: shared.title.slice(0, 300) } : {}),
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('@/views/DashboardPage.vue'),
    meta: { title: 'Accueil', requiresAuth: true },
  },
  {
    // Lot 23 : toutes les tâches ouvertes, par annonce et par retard (depuis l'accueil).
    path: '/taches',
    name: 'tasks',
    component: () => import('@/views/TasksPage.vue'),
    meta: { title: 'Toutes les tâches', requiresAuth: true },
  },
  {
    // Lot 23 : au téléphone, « Plus » (critères, hypothèses, activité, espace, thème, déconnexion).
    path: '/plus',
    name: 'more',
    component: () => import('@/views/MorePage.vue'),
    meta: { title: 'Plus', requiresAuth: true },
  },
  {
    // Lot 21 : le mode tri, une annonce à la fois.
    path: '/annonces/tri',
    name: 'triage',
    component: () => import('@/views/TriagePage.vue'),
    meta: { title: 'Trier', requiresAuth: true, bare: true },
  },
  {
    // Lot 24 : le mode visite, plein écran (sans la barre du bas), pour la
    // visite sur place d'une annonce ; `?visite=` choisit la visite.
    path: '/annonces/:id/visite',
    name: 'visit-mode',
    component: () => import('@/views/VisitModePage.vue'),
    meta: { title: 'Mode visite', requiresAuth: true, bare: true },
  },
  {
    // Lot 21 : « À trancher ensemble ».
    path: '/annonces/a-trancher',
    name: 'settle',
    component: () => import('@/views/SettlePage.vue'),
    meta: { title: 'À trancher ensemble', requiresAuth: true, bare: true },
  },
  {
    // Lot 36 : les doublons à confirmer, un bien à la fois ; `?avec=<id>` commence
    // par celui d'une fiche, `?fiches=a,b,c` compare des annonces choisies.
    path: '/annonces/doublons',
    name: 'duplicates',
    component: () => import('@/views/DuplicatesPage.vue'),
    meta: { title: 'Doublons à confirmer', requiresAuth: true },
  },
  {
    path: '/annonces',
    component: () => import('@/views/ListingsPage.vue'),
    meta: { title: 'Annonces', requiresAuth: true },
    children: [
      { path: '', name: 'listings', component: { render: () => null } },
      {
        path: 'nouvelle',
        name: 'listing-new',
        component: { render: () => null },
        meta: { title: 'Nouvelle annonce', requiresAuth: true },
      },
      {
        path: ':id',
        name: 'listing',
        component: { render: () => null },
        meta: { title: 'Annonce', requiresAuth: true },
      },
    ],
  },
  {
    path: '/comparer',
    name: 'compare',
    component: () => import('@/views/ComparePage.vue'),
    meta: { title: 'Comparer', requiresAuth: true },
  },
  {
    path: '/criteres',
    name: 'criteria',
    component: () => import('@/views/CriteriaPage.vue'),
    meta: { title: 'Critères', requiresAuth: true },
  },
  {
    // Lot 16 : le compte rendu d'une exploration des portails par Claude.
    path: '/criteres/explorations/:id',
    name: 'exploration',
    component: () => import('@/views/ExplorationPage.vue'),
    meta: { title: 'Compte rendu d’exploration', requiresAuth: true },
  },
  {
    // Lot 16 : ce que Claude cherche pour un critère (brief, portails).
    path: '/criteres/:id',
    name: 'criteria-brief',
    component: () => import('@/views/CriteriaBriefPage.vue'),
    meta: { title: 'Ce que Claude cherche', requiresAuth: true },
  },
  {
    path: '/hypotheses',
    name: 'assumptions',
    component: () => import('@/views/AssumptionsPage.vue'),
    meta: { title: 'Hypothèses', requiresAuth: true },
  },
  {
    // Lot 26 : brancher Claude, lui demander, ce qu'il a fait.
    path: '/claude',
    name: 'claude',
    component: () => import('@/views/ClaudePage.vue'),
    meta: { title: 'Claude', requiresAuth: true },
  },
  {
    path: '/activite',
    name: 'activity',
    component: () => import('@/views/ActivityPage.vue'),
    meta: { title: 'Activité', requiresAuth: true },
  },
  {
    // Lot 8 : membres, invitations, rôles.
    path: '/espace',
    name: 'workspace',
    component: () => import('@/views/WorkspacePage.vue'),
    meta: { title: 'Espace', requiresAuth: true },
  },
  {
    // Lot 20 : les critères des avis et l'avis à l'aveugle (réglage de l'espace).
    path: '/espace/criteres-des-avis',
    name: 'opinion-criteria',
    component: () => import('@/views/OpinionCriteriaPage.vue'),
    meta: { title: 'Critères des avis', requiresAuth: true },
  },
  {
    path: '/notifications',
    name: 'notifications',
    component: () => import('@/views/NotificationsPage.vue'),
    meta: { title: 'Notifications', requiresAuth: true },
  },
  {
    path: '/partager',
    name: 'share',
    meta: { title: 'Partager une annonce', requiresAuth: true },
    redirect: to => ({
      name: 'listing-new',
      query: sharedListingQuery(to.query),
    }),
  },
  {
    // Le consentement du serveur OAuth 2.1 de Supabase (connecteur MCP) :
    // GoTrue redirige ici avec `authorization_id`. Connexion exigée ; après
    // la connexion, la page revient ici avec la même requête.
    path: '/oauth/consent',
    name: 'oauth-consent',
    component: () => import('@/views/OAuthConsentPage.vue'),
    meta: { title: 'Autorisation', requiresAuth: true, bare: true },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginPage.vue'),
    meta: { title: 'Connexion', guestOnly: true },
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    // Lot 23 : « Ce qui t'attend » mène à un bloc de l'accueil (`#messages-a-valider`).
    if (to.hash) return { el: to.hash, top: 72 }
    if (to.path === from.path) return false
    // Lot 25 : un panneau s'ouvre et se ferme sans faire bouger la liste.
    const fichePage =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia(FICHE_PAGE_QUERY).matches
    const listing = listingScroll(to.name, from.name, fichePage)
    if (listing !== null) return listing
    return { top: 0 }
  },
})

/** Au-delà, la fiche s'ouvre sans attendre ; elle corrige l'URL elle-même. */
const DRAFT_LINK_WAIT_MS = 3000

/**
 * L'identifiant de l'annonce qu'un brouillon est devenu (celle qui l'a
 * absorbé, parfois), pour que la fiche ne lise rien sous l'ancien.
 */
async function listingIdOfDraft(draftId: string): Promise<string> {
  return Promise.race([
    api.listings.get(draftId).then(
      item => item.listing.id,
      () => draftId
    ),
    new Promise<string>(resolve =>
      setTimeout(() => resolve(draftId), DRAFT_LINK_WAIT_MS)
    ),
  ])
}

router.beforeEach(async to => {
  const auth = useAuthStore()

  // Wait for the session to be known before deciding.
  if (auth.loading) {
    await new Promise<void>(resolve => {
      const stop = auth.$subscribe(() => {
        if (!auth.loading) {
          stop()
          resolve()
        }
      })
    })
  }

  const requiresAuth = to.matched.some(record => record.meta.requiresAuth)
  if (requiresAuth && !auth.isAuthenticated) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.meta.guestOnly && auth.isAuthenticated) {
    return { name: 'home' }
  }
  // Lot 34 : l'ancien lien d'un brouillon (`/annonces?brouillon=<id>`, ou
  // `/annonces/nouvelle?brouillon=<id>`) mène à l'annonce qu'il est devenu.
  const draftId = to.query.brouillon
  if (
    typeof draftId === 'string' &&
    draftId !== '' &&
    (to.name === 'listings' || to.name === 'listing-new')
  ) {
    const { brouillon: _brouillon, ...query } = to.query
    return {
      name: 'listing',
      params: { id: await listingIdOfDraft(draftId) },
      query,
      replace: true,
    }
  }
  return true
})

// Lot 22 : le bouton retour (navigateur, glissé de l'iPhone) passe par la
// garde des modifications, comme la fermeture d'une section de la fiche.
if (typeof window !== 'undefined') {
  installLeaveGuard(router, () => useLeaveGuardStore())
}

router.afterEach(to => {
  const title = [...to.matched].reverse().find(r => r.meta.title)?.meta.title
  document.title = title ? `${title} — apart-localizer` : 'apart-localizer'
})

export default router

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
    guestOnly?: boolean
    title?: string
    /** Page sans l'en-tête de l'application (consentement OAuth : une décision, pas de navigation). */
    bare?: boolean
  }
}
