<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { DISCARD_QUICK_REASONS, ListingStatusSchema } from '@apart/contracts'
  import type { ListingStatus } from '@apart/contracts'
  import { statusChangeRefusal } from '@apart/domain'
  import { LISTING_STATUS_LABELS } from '@/lib/labels'
  import UiAlert from '@/components/ui/UiAlert.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiField from '@/components/ui/UiField.vue'
  import UiSelect from '@/components/ui/UiSelect.vue'

  const props = defineProps<{
    status: ListingStatus
    /** Lot 34 : jamais gardée (à valider, ou écartée à cette étape). */
    neverKept?: boolean
    busy?: boolean
    /** Lot 22 : le refus du dernier changement, dit sous le menu. */
    error?: string | null
    /** Lot 26 : sur la ligne du prix au téléphone, sans étiquette visible. */
    compact?: boolean
  }>()
  const emit = defineEmits<{
    change: [change: { status: ListingStatus; reason: string | null }]
  }>()

  /** Lot 34 : seuls les statuts où l'annonce peut aller (`statusChangeRefusal`). */
  const statuses = computed(() =>
    ListingStatusSchema.options.filter(
      next =>
        statusChangeRefusal({
          current: props.status,
          next,
          neverKept: props.neverKept ?? false,
        }) === null
    )
  )
  const pending = ref<ListingStatus | null>(null)
  const reason = ref('')
  const reasonError = ref<string | null>(null)

  function onSelect(event: Event): void {
    const select = event.target as HTMLSelectElement
    const next = select.value as ListingStatus
    // Lot 21 : le statut affiché reste le statut réel tant que la décision
    // n'est pas appliquée (le menu crée peut-être une proposition).
    select.value = props.status
    if (next === props.status) return
    if (next === 'discarded') {
      pending.value = next
      return
    }
    emit('change', { status: next, reason: null })
  }

  const quickReason = DISCARD_QUICK_REASONS
  function confirmDiscard(): void {
    if (!reason.value.trim()) {
      reasonError.value = 'Écarter une annonce demande une raison.'
      document.getElementById('discard-reason')?.focus()
      return
    }
    reasonError.value = null
    emit('change', { status: 'discarded', reason: reason.value.trim() })
    pending.value = null
    reason.value = ''
  }
</script>

<template>
  <div class="grid gap-2">
    <label class="flex items-center gap-2 text-sm">
      <span
        class="text-sm font-medium text-muted"
        :class="compact ? 'sr-only' : ''"
        >Statut</span
      >
      <UiSelect
        class="w-auto"
        :class="compact ? 'max-w-[11rem]' : ''"
        :model-value="status"
        :disabled="busy"
        aria-label="Changer le statut"
        @change="onSelect"
      >
        <option v-for="s in statuses" :key="s" :value="s">
          {{ LISTING_STATUS_LABELS[s] }}
        </option>
      </UiSelect>
    </label>
    <UiAlert v-if="error" data-testid="status-error">{{ error }}</UiAlert>
    <form
      v-if="pending === 'discarded'"
      class="grid gap-2 rounded-2xl border border-bad/40 bg-bad-soft p-3"
      novalidate
      @submit.prevent="confirmDiscard"
    >
      <UiField
        id="discard-reason"
        v-model="reason"
        label="Pourquoi écarter cette annonce ?"
        placeholder="Trop cher, DPE G, copro en procédure…"
        list="discard-reasons-list"
        :error="reasonError"
      />
      <datalist id="discard-reasons-list">
        <option v-for="r in quickReason" :key="r" :value="r" />
      </datalist>
      <div class="flex flex-wrap gap-2">
        <UiButton type="submit" variant="danger">Écarter</UiButton>
        <UiButton @click="pending = null">Annuler</UiButton>
      </div>
    </form>
  </div>
</template>
