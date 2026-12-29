<script setup lang="ts">
  import { computed, nextTick, ref, watch } from 'vue'
  import type {
    EvaluatedListing,
    ListingQuestionField,
    ListingUpdate,
  } from '@apart/contracts'
  import { isAsked, missingQuickFields, triageFacts } from '@/lib/triage'
  import type { TriageFact } from '@/lib/triage'
  import type { QuickFieldKey } from '@/lib/quick-edit'
  import { plural } from '@/lib/format'
  import { useAction } from '@/composables/useAction'
  import ProvenanceBadge from '@/components/listings/ProvenanceBadge.vue'
  import UiAlert from '@/components/ui/UiAlert.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiCard from '@/components/ui/UiCard.vue'
  import UiIcon from '@/components/ui/UiIcon.vue'
  import QuickEditForm from './QuickEditForm.vue'

  /**
   * Lot 37 (ADR 0055) : les données du bien dans le tri. Tout est dit, « non
   * indiqué » compris ; chaque ligne se complète ou se corrige sur place, et
   * « Compléter ce qui manque » ouvre d'un coup les champs utiles à la
   * décision. Une annonce gardée peut aussi en faire une question à l'agence ;
   * une annonce à valider, non (ADR 0052) : ses questions naissent quand on
   * la garde.
   */
  const props = defineProps<{
    item: EvaluatedListing
    save: (patch: ListingUpdate) => Promise<void>
    reload: () => Promise<void>
    ask: (field: ListingQuestionField) => Promise<void>
  }>()

  const groups = computed(() => triageFacts(props.item))
  const missing = computed(() => missingQuickFields(props.item.listing))
  const canAsk = computed(
    () => !props.item.neverKept && props.item.listing.status !== 'to_validate'
  )

  const askable = (fact: TriageFact): boolean =>
    canAsk.value && fact.value === null && fact.question !== null

  /** La ligne ouverte, ou « missing » : tous les champs manquants. */
  const open = ref<string | null>(null)
  /** Les champs manquants au moment d'ouvrir : la liste ne bouge pas pendant la saisie. */
  const openFields = ref<QuickFieldKey[]>([])
  const focus = ref(true)
  const saved = ref(false)
  watch(
    () => props.item.listing.id,
    () => {
      open.value = null
      saved.value = false
      action.clear()
    }
  )
  const action = useAction('La question n’a pas été ajoutée.')

  function edit(fact: TriageFact): void {
    open.value = fact.key
    openFields.value = fact.edit
    focus.value = true
    saved.value = false
  }
  function openMissing(options: { focus?: boolean } = {}): void {
    if (open.value !== null || missing.value.length === 0) return
    open.value = 'missing'
    openFields.value = missing.value
    focus.value = options.focus ?? true
    saved.value = false
  }
  async function close(done = false): Promise<void> {
    const key = open.value
    open.value = null
    saved.value = done
    await nextTick()
    document.getElementById(`fact-edit-${key}`)?.focus()
  }

  defineExpose({ openMissing })
</script>

<template>
  <UiCard aria-labelledby="triage-facts-title" data-testid="triage-facts">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h2 id="triage-facts-title" class="text-base font-semibold">
        Les données du bien
      </h2>
      <UiButton
        v-if="missing.length && open !== 'missing'"
        id="fact-edit-missing"
        icon="edit"
        :disabled="open !== null"
        data-action="complete-missing"
        @click="openMissing()"
      >
        Compléter {{ plural(missing.length, 'donnée') }}
        <span class="hidden text-xs font-normal text-muted lg:inline"
          >touche C</span
        >
      </UiButton>
    </div>
    <p
      v-if="saved"
      class="mt-1 text-sm text-good"
      role="status"
      data-testid="quick-saved"
    >
      Enregistré, les calculs sont à jour.
    </p>
    <QuickEditForm
      v-if="open === 'missing'"
      class="mt-3"
      :listing="item.listing"
      :fields="openFields"
      :save="save"
      :reload="reload"
      :focus="focus"
      @saved="close(true)"
      @close="close()"
    />
    <section
      v-for="group in groups"
      :key="group.title"
      class="mt-3 border-t border-line pt-3 first-of-type:border-t-0 first-of-type:pt-0"
    >
      <h3 class="mb-1 text-sm font-semibold text-muted">{{ group.title }}</h3>
      <dl class="grid gap-x-6 sm:grid-cols-2">
        <template v-for="fact in group.facts" :key="fact.key">
          <div v-if="open === fact.key" class="py-1.5 sm:col-span-2">
            <dt class="sr-only">{{ fact.label }}</dt>
            <dd>
              <QuickEditForm
                :listing="item.listing"
                :fields="openFields"
                :save="save"
                :reload="reload"
                @saved="close(true)"
                @close="close()"
              />
            </dd>
          </div>
          <div
            v-else
            class="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] content-center gap-x-2 border-b border-line/60 py-0.5"
            :data-fact="fact.key"
            :data-missing="fact.value === null ? 'true' : undefined"
          >
            <dt
              class="col-start-1 flex flex-wrap items-center gap-1.5 self-end pt-1 text-xs text-muted"
            >
              {{ fact.label }}
              <ProvenanceBadge
                v-if="fact.value !== null"
                :provenance="fact.provenance"
              />
            </dt>
            <dd
              class="col-start-1 min-w-0 pb-1 leading-snug break-words"
              :class="fact.value === null ? 'text-warn' : ''"
            >
              {{ fact.value ?? 'non indiqué' }}
              <span v-if="fact.note" class="block text-xs text-muted">{{
                fact.note
              }}</span>
            </dd>
            <!-- Les actions sont une seconde description : <dl> n'admet ni bouton ni autre bloc. -->
            <dd
              v-if="fact.edit.length || askable(fact)"
              class="col-start-2 row-span-2 row-start-1 flex items-center gap-2"
            >
              <template v-if="askable(fact)">
                <span
                  v-if="isAsked(item, fact.question!)"
                  class="flex-none text-xs text-muted"
                  >question prévue</span
                >
                <UiButton
                  v-else
                  variant="link"
                  class="flex-none text-xs"
                  :disabled="action.pending.value"
                  :aria-label="`${fact.label} : à demander à l’agence`"
                  data-action="ask"
                  @click="action.run(() => ask(fact.question!))"
                  >Demander</UiButton
                >
              </template>
              <UiButton
                v-if="fact.edit.length"
                :id="`fact-edit-${fact.key}`"
                variant="ghost"
                size="icon"
                class="flex-none"
                :disabled="open !== null"
                :aria-label="`${fact.value === null ? 'Compléter' : 'Corriger'} : ${fact.label}`"
                data-action="edit-fact"
                @click="edit(fact)"
              >
                <UiIcon :name="fact.value === null ? 'plus' : 'edit'" />
              </UiButton>
            </dd>
          </div>
        </template>
      </dl>
    </section>
    <UiAlert v-if="action.error.value" class="mt-2">{{
      action.error.value
    }}</UiAlert>
    <p
      v-if="!canAsk && missing.length"
      class="mt-3 text-sm text-muted"
      data-testid="questions-later"
    >
      Si tu la gardes, ce qui manque d’important devient une question à
      l’agence.
    </p>
  </UiCard>
</template>
