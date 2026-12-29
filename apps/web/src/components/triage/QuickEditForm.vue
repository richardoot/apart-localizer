<script setup lang="ts">
  import { computed, nextTick, onMounted, ref } from 'vue'
  import type { Listing, ListingUpdate } from '@apart/contracts'
  import {
    BOOLEAN_OPTIONS,
    CLASS_OPTIONS,
    PERIOD_OPTIONS,
    QUICK_FIELDS,
    quickChanges,
    quickDraft,
    quickPatch,
  } from '@/lib/quick-edit'
  import type { QuickFieldKey } from '@/lib/quick-edit'
  import { errorMessage, isConflict } from '@/lib/errors'
  import { useLeaveGuard } from '@/composables/useLeaveGuard'
  import UiAlert from '@/components/ui/UiAlert.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiField from '@/components/ui/UiField.vue'
  import UiSelect from '@/components/ui/UiSelect.vue'

  /**
   * Lot 37 (ADR 0055) : quelques champs à compléter ou à corriger sans quitter
   * le tri. Seuls les champs changés partent ; une charge lue au mois ou au
   * trimestre se saisit telle quelle. La saisie passe par la garde des
   * modifications : ni un choix, ni « Quitter » ne la perd en silence.
   */
  const props = withDefaults(
    defineProps<{
      listing: Listing
      fields: readonly QuickFieldKey[]
      save: (patch: ListingUpdate) => Promise<void>
      /** Relit la fiche après un conflit ; la saisie reste. */
      reload: () => Promise<void>
      /** Met le focus sur le premier champ (pas au retour du portail). */
      focus?: boolean
    }>(),
    { focus: true }
  )
  const emit = defineEmits<{ close: []; saved: [] }>()

  const before = ref(quickDraft(props.listing, props.fields))
  const draft = ref(quickDraft(props.listing, props.fields))
  const errors = ref<Partial<Record<QuickFieldKey, string>>>({})
  const failure = ref<string | null>(null)
  const conflict = ref(false)
  const saving = ref(false)
  const form = ref<HTMLFormElement | null>(null)
  const dirty = computed(
    () => quickChanges(before.value, draft.value).length > 0
  )

  useLeaveGuard({
    title: () => 'Saisie rapide',
    isDirty: () => dirty.value,
    discard: () => emit('close'),
  })

  const fieldId = (key: QuickFieldKey): string => `quick-${key}`
  const optionsOf = (key: QuickFieldKey) =>
    QUICK_FIELDS[key].kind === 'boolean' ? BOOLEAN_OPTIONS : CLASS_OPTIONS
  const isChoice = (key: QuickFieldKey): boolean =>
    QUICK_FIELDS[key].kind === 'boolean' || QUICK_FIELDS[key].kind === 'class'

  function focusFirst(selector = 'input, select'): void {
    form.value?.querySelector<HTMLElement>(selector)?.focus()
  }
  onMounted(() => {
    if (props.focus) focusFirst()
  })

  async function submit(): Promise<void> {
    if (saving.value) return
    failure.value = null
    conflict.value = false
    if (!dirty.value) {
      emit('close')
      return
    }
    const result = quickPatch(props.listing, before.value, draft.value)
    errors.value = result.errors
    if (!result.patch) {
      await nextTick()
      focusFirst('[aria-invalid="true"]')
      return
    }
    saving.value = true
    try {
      await props.save(result.patch)
      before.value = { ...draft.value, values: { ...draft.value.values } }
      emit('saved')
    } catch (error) {
      conflict.value = isConflict(error)
      failure.value = conflict.value
        ? 'La fiche a changé entre-temps. Relis-la : ta saisie est gardée.'
        : errorMessage(error, 'L’enregistrement a échoué.')
    } finally {
      saving.value = false
    }
  }

  async function reloadKeeping(): Promise<void> {
    try {
      await props.reload()
      // Ce qui n'a pas été tapé suit la fiche relue ; le reste est gardé.
      const typed = quickChanges(before.value, draft.value)
      const now = quickDraft(props.listing, props.fields)
      const values = { ...now.values }
      for (const key of typed) values[key] = draft.value.values[key] ?? ''
      before.value = now
      draft.value = { values, period: draft.value.period }
      failure.value = null
      conflict.value = false
    } catch (error) {
      failure.value = errorMessage(error, 'La relecture a échoué.')
    }
  }
</script>

<template>
  <form
    ref="form"
    class="grid gap-3 rounded-xl border-[1.5px] border-accent bg-surface p-3"
    aria-label="Saisie rapide"
    data-testid="quick-edit"
    novalidate
    @submit.prevent="submit"
    @keydown.esc.stop.prevent="dirty ? undefined : emit('close')"
  >
    <div class="grid gap-3" :class="fields.length > 1 ? 'sm:grid-cols-2' : ''">
      <div
        v-for="key in fields"
        :key="key"
        class="grid min-w-0 content-start gap-2"
        :class="
          QUICK_FIELDS[key].periodic
            ? 'grid-cols-[minmax(0,1fr)_minmax(8.5rem,auto)] items-end'
            : ''
        "
      >
        <UiField
          v-if="isChoice(key)"
          :id="fieldId(key)"
          v-model="draft.values[key]"
          as="select"
          :label="QUICK_FIELDS[key].label"
          :options="optionsOf(key)"
          :error="errors[key]"
        />
        <UiField
          v-else
          :id="fieldId(key)"
          v-model="draft.values[key]"
          :label="QUICK_FIELDS[key].label"
          :unit="QUICK_FIELDS[key].unit"
          :hint="QUICK_FIELDS[key].hint"
          :error="errors[key]"
          :inputmode="QUICK_FIELDS[key].kind === 'number' ? 'decimal' : 'text'"
          align="left"
          autocomplete="off"
        />
        <UiSelect
          v-if="QUICK_FIELDS[key].periodic"
          v-model="draft.period"
          :options="PERIOD_OPTIONS"
          :aria-label="`${QUICK_FIELDS[key].label} : période`"
          data-testid="quick-period"
        />
      </div>
    </div>
    <UiAlert v-if="failure" data-testid="quick-failure">
      {{ failure }}
      <template v-if="conflict" #actions>
        <UiButton size="sm" data-action="quick-reload" @click="reloadKeeping"
          >Relire en gardant ma saisie</UiButton
        >
      </template>
    </UiAlert>
    <div class="flex flex-wrap gap-2">
      <UiButton
        type="submit"
        variant="primary"
        :loading="saving"
        loading-label="Enregistrement…"
        data-action="quick-save"
        >Enregistrer</UiButton
      >
      <UiButton
        :disabled="saving"
        data-action="quick-cancel"
        @click="emit('close')"
        >Annuler</UiButton
      >
    </div>
  </form>
</template>
