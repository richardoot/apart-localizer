<script setup lang="ts">
  import { computed, ref, useId, watch } from 'vue'
  import type {
    DuplicateGroup,
    DuplicateSide,
    ListingCover,
  } from '@apart/contracts'
  import {
    LISTING_STATUS_LABELS,
    MERGE_LOCATION_CHOICE,
    MERGE_PRICE_CHOICE,
  } from '@apart/contracts'
  import {
    defaultAbsorbed,
    distinctPairs,
    duplicateFactRows,
    duplicateFigureRows,
    duplicateMergeCheck,
    duplicatePairView,
    duplicatePlaceText,
    fieldsReadTogether,
    formatEuros,
    keepChoiceRefusal,
    listingSources,
    mergeChoices,
    mergeGroupFillLines,
    mergeGroupLeftLines,
    mergeGroupPriceText,
    neverKeptOverKept,
  } from '@apart/domain'
  import SourceLines from '@/components/listings/SourceLines.vue'
  import ScrollTable from '@/components/ui/ScrollTable.vue'
  import UiAlert from '@/components/ui/UiAlert.vue'
  import UiBadge from '@/components/ui/UiBadge.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiCheckbox from '@/components/ui/UiCheckbox.vue'
  import UiSelect from '@/components/ui/UiSelect.vue'
  import type {
    DistinctRequest,
    MergeRequest,
  } from '@/composables/useDuplicates'
  import { mergeSideHistory, similarLevelText, similarTone } from '@/lib/merge'
  import SidePhotos from './SidePhotos.vue'

  /**
   * Lot 36 (ADR 0054) : les fiches d'un même bien côte à côte, de quoi
   * décider sans ouvrir de portail, et les deux réponses en un geste :
   * « Fusionner » et « Des biens différents ». La fiche à garder et les
   * valeurs en conflit sont présélectionnées (`domain`) ; les valeurs ne se
   * voient que dépliées. À trois fiches ou plus, l'une peut rester en dehors
   * de la fusion ou être dite « un autre bien ». Aucune requête ici : le
   * parent donne le groupe et exécute `merge` et `distinct`
   * (`useDuplicateResolution`). `embedded` : dans un autre écran (le tri),
   * les boutons ne se collent pas en bas.
   */
  const props = withDefaults(
    defineProps<{
      group: DuplicateGroup
      covers?: ReadonlyMap<string, ListingCover> | null
      busy?: boolean
      error?: string | null
      embedded?: boolean
      now?: Date | undefined
    }>(),
    { covers: null, busy: false, error: null, embedded: false, now: undefined }
  )
  const emit = defineEmits<{
    merge: [request: MergeRequest]
    distinct: [request: DistinctRequest]
  }>()

  const uid = useId()
  /** La colonne collée a le fond de ce qui l'entoure (la carte ambre du tri). */
  const columnBg = computed(() => (props.embedded ? 'bg-warn-soft' : 'bg-bg'))
  const keepId = ref('')
  const absorbedIds = ref<string[]>([])
  const overrides = ref<Record<string, string>>({})
  const showValues = ref(false)
  /** ADR 0057 : toutes les photos et tout le texte, des fiches à la fois. */
  const allPhotos = ref(false)
  const wholeText = ref(false)

  /** Une autre fiche gardée : celles dites distinctes d'elle restent dehors. */
  function keep(id: string): void {
    keepId.value = id
    absorbedIds.value = defaultAbsorbed(
      props.group.sides,
      props.group.pairs,
      id
    )
  }
  watch(
    () => props.group.key,
    () => {
      overrides.value = {}
      showValues.value = false
      allPhotos.value = false
      wholeText.value = false
      keep(props.group.suggestedKeepId)
    },
    { immediate: true }
  )

  const sides = computed(() => props.group.sides)
  const several = computed(() => sides.value.length > 2)
  const rows = computed(() => duplicateFactRows(sides.value))
  /** ADR 0057 : loyer visé, prix cible et rentabilité de chaque fiche. */
  const figures = computed(() => duplicateFigureRows(sides.value))
  const anyPhoto = computed(() =>
    sides.value.some(side => side.photos.length > 0)
  )
  const morePhotos = computed(() =>
    sides.value.some(side => side.photos.length > 1)
  )
  const moreText = computed(() =>
    sides.value.some(
      side => side.description !== null && side.description !== side.excerpt
    )
  )
  const included = computed(() => [keepId.value, ...absorbedIds.value])
  const check = computed(() =>
    duplicateMergeCheck(
      sides.value,
      keepId.value,
      absorbedIds.value,
      props.group.pairs
    )
  )
  /** Ce qui se recopie, et ce qui ne sera pas repris. */
  const leftLines = computed(() =>
    mergeGroupLeftLines(sides.value, keepId.value, absorbedIds.value)
  )
  const kept = computed(
    () => sides.value.find(side => side.id === keepId.value) ?? null
  )
  const sourcesOfSide = (side: DuplicateSide) =>
    listingSources(
      side.links,
      {
        principal: side.sellers[0] ?? {
          sellerType: 'unknown',
          sellerName: null,
          sellerReference: null,
        },
        others: side.sellers.slice(1),
      },
      props.now ?? new Date()
    )

  /** Chaque autre fiche, comparée à celle qu'on garde. */
  const comparisons = computed(() =>
    sides.value
      .filter(side => side.id !== keepId.value)
      .map(side => ({
        side,
        pair: duplicatePairView(props.group.pairs, keepId.value, side.id),
      }))
  )

  const choices = computed(() =>
    mergeChoices({
      fields: props.group.fields,
      sides: sides.value,
      keepId: keepId.value,
      included: included.value,
      overrides: overrides.value,
    })
  )
  /** Une jamais gardée n'absorbe pas une suivie : le choix n'est pas proposé. */
  const keepRefusal = (side: DuplicateSide): string | undefined =>
    keepChoiceRefusal(side, sides.value) ?? undefined
  const cannotJoin = (side: DuplicateSide): boolean =>
    kept.value !== null && neverKeptOverKept(kept.value, side)
  /** Ce qui manque à la fiche gardée et que les autres apportent. */
  const fillLines = computed(() =>
    mergeGroupFillLines(
      sides.value,
      keepId.value,
      absorbedIds.value,
      choices.value
    )
  )
  const numberOf = (id: string): number =>
    sides.value.findIndex(side => side.id === id) + 1
  /** Les champs où les fiches réunies ne disent pas la même chose. */
  const conflicts = computed(() => {
    const inside = new Set(included.value)
    const fields = props.group.fields.map(({ field, label, values }) => ({
      field,
      label,
      values: values.map(v => ({ id: v.listingId, text: v.text })),
    }))
    fields.push({
      field: MERGE_LOCATION_CHOICE,
      label: 'Adresse et repère',
      values: sides.value.flatMap(side => {
        const text = duplicatePlaceText(side)
        return text ? [{ id: side.id, text }] : []
      }),
    })
    return fields
      .map(field => ({
        ...field,
        values: field.values.filter(v => inside.has(v.id)),
      }))
      .filter(field => new Set(field.values.map(v => v.text)).size > 1)
      .map(field => {
        // Un DPE ou des honoraires viennent d'une seule fiche, même incomplets.
        const owner = choices.value[field.field]
        const values =
          !owner || field.values.some(v => v.id === owner)
            ? field.values
            : [...field.values, { id: owner, text: 'non relevé' }]
        return {
          ...field,
          options: values.map(v => ({
            value: v.id,
            label: `Fiche ${numberOf(v.id)} : ${v.text.length > 90 ? `${v.text.slice(0, 90)}…` : v.text}`,
          })),
        }
      })
  })
  /** Lot 36 : le prix de l'annonce se choisit en vue, jamais replié. */
  const priceOptions = computed(() =>
    MERGE_PRICE_CHOICE in choices.value
      ? sides.value
          .filter(side => included.value.includes(side.id))
          .map(side => ({
            value: side.id,
            label: `Fiche ${numberOf(side.id)} : ${formatEuros(side.price)}`,
          }))
      : []
  )
  const priceText = computed(() =>
    mergeGroupPriceText(
      sides.value,
      keepId.value,
      absorbedIds.value,
      choices.value[MERGE_PRICE_CHOICE]
    )
  )
  function choose(field: string, id: unknown): void {
    // Les champs qui se lisent ensemble suivent le dernier choisi.
    const together = fieldsReadTogether(field)
    overrides.value = {
      ...Object.fromEntries(
        Object.entries(overrides.value).filter(([f]) => !together.includes(f))
      ),
      [field]: String(id),
    }
  }

  function toggle(id: string, inside: boolean): void {
    absorbedIds.value = sides.value
      .map(side => side.id)
      .filter(
        other =>
          other !== keepId.value &&
          (other === id ? inside : absorbedIds.value.includes(other))
      )
  }
  const isDistinct = (id: string): boolean =>
    duplicatePairView(props.group.pairs, keepId.value, id)?.verdict ===
    'distinct'

  const ids = computed(() => sides.value.map(side => side.id))
  const mergeLabel = computed(() =>
    included.value.length > 2
      ? `Fusionner les ${included.value.length} fiches`
      : 'Fusionner les deux fiches'
  )
  function submitMerge(): void {
    if (check.value.refusal) return
    emit('merge', {
      keepId: keepId.value,
      absorbedIds: [...absorbedIds.value],
      choices: choices.value,
    })
  }
</script>

<template>
  <div class="grid min-w-0 gap-4" data-testid="duplicate-comparison">
    <section
      v-for="{ side, pair } in comparisons"
      :key="side.id"
      class="grid gap-1.5 rounded-xl bg-surface-2 px-3.5 py-3 text-sm"
      :data-pair="side.id"
    >
      <h3 class="flex flex-wrap items-center gap-2 font-semibold">
        <template v-if="several"
          >Fiche {{ numberOf(keepId) }} et fiche
          {{ numberOf(side.id) }}</template
        ><template v-else>Est-ce le même bien ?</template>
        <UiBadge v-if="pair" :tone="similarTone(pair.level)">{{
          similarLevelText(pair)
        }}</UiBadge>
      </h3>
      <template v-if="pair">
        <p v-if="pair.matches.length" data-testid="pair-matches">
          <span class="text-muted">Ce qui se ressemble :</span>
          {{ pair.matches.map(m => m.text).join(' · ') }}
        </p>
        <p v-if="pair.differences.length" data-testid="pair-differences">
          <span class="text-muted">Ce qui diffère :</span>
          {{ pair.differences.map(m => m.text).join(' · ') }}
        </p>
      </template>
    </section>

    <div v-if="morePhotos || moreText" class="flex flex-wrap gap-2">
      <UiButton
        v-if="morePhotos"
        size="sm"
        data-action="toggle-photos"
        @click="allPhotos = !allPhotos"
        >{{
          allPhotos ? 'Une photo à la fois' : 'Voir toutes les photos'
        }}</UiButton
      >
      <UiButton
        v-if="moreText"
        size="sm"
        data-action="toggle-text"
        @click="wholeText = !wholeText"
        >{{
          wholeText ? 'Réduire les textes' : 'Lire les textes en entier'
        }}</UiButton
      >
    </div>

    <ScrollTable label="Les fiches côte à côte" :hint="several">
      <table
        class="w-full table-fixed border-separate border-spacing-0 text-sm"
      >
        <colgroup>
          <col class="w-20 sm:w-32" />
          <!-- À deux fiches, les colonnes se partagent la largeur, même dans le tri. -->
          <col
            v-for="side in sides"
            :key="side.id"
            :class="several ? 'w-34 sm:w-64' : ''"
          />
        </colgroup>
        <thead>
          <tr class="align-top">
            <td class="sticky left-0 z-10" :class="columnBg" />
            <th
              v-for="(side, index) in sides"
              :key="side.id"
              scope="col"
              class="px-1.5 pb-2 text-left font-normal"
              :data-side="side.id"
            >
              <div class="grid gap-1.5">
                <SidePhotos
                  :photos="side.photos"
                  :title="side.title"
                  :cover="covers?.get(side.id) ?? null"
                  :large="!several && anyPhoto"
                  :all="allPhotos"
                />
                <span class="text-xs text-muted">Fiche {{ index + 1 }}</span>
                <UiButton
                  :to="{ name: 'listing', params: { id: side.id } }"
                  variant="link"
                  size="inline"
                  class="justify-start text-left font-semibold break-words"
                  >{{ side.title }}</UiButton
                >
                <UiCheckbox
                  :id="`${uid}-keep-${side.id}`"
                  :model-value="keepId"
                  type="radio"
                  :name="`${uid}-keep`"
                  :value="side.id"
                  label="Garder cette fiche"
                  :hint="keepRefusal(side)"
                  :disabled="keepRefusal(side) !== undefined"
                  :data-keep="side.id"
                  @update:model-value="keep(side.id)"
                />
                <template v-if="several && side.id !== keepId">
                  <UiCheckbox
                    :model-value="absorbedIds.includes(side.id)"
                    label="La réunir"
                    :disabled="cannotJoin(side)"
                    :data-include="side.id"
                    @update:model-value="
                      (value: unknown) => toggle(side.id, value === true)
                    "
                  />
                  <UiBadge v-if="isDistinct(side.id)"
                    >Dite un autre bien</UiBadge
                  >
                </template>
                <UiButton
                  v-if="several"
                  size="sm"
                  :disabled="busy"
                  :aria-label="`« ${side.title} » est un autre bien`"
                  :data-apart="side.id"
                  @click="
                    emit('distinct', { pairs: distinctPairs(ids, side.id) })
                  "
                  >Un autre bien</UiButton
                >
              </div>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.key"
            class="align-top"
            :data-fact="row.key"
            :data-differs="row.differs"
          >
            <th
              scope="row"
              class="sticky left-0 z-10 border-t border-line py-2 pr-1.5 text-left text-xs font-medium text-muted sm:text-sm"
              :class="columnBg"
            >
              {{ row.label }}
              <span v-if="row.differs" class="block text-warn">diffère</span>
            </th>
            <td
              v-for="(value, index) in row.values"
              :key="index"
              class="border-t border-line px-1.5 py-2 break-words tabular-nums"
              :class="row.differs ? 'font-semibold' : ''"
            >
              {{ value ?? 'Non relevé' }}
            </td>
          </tr>
          <tr
            v-for="row in figures"
            :key="row.key"
            class="align-top"
            :data-figure="row.key"
          >
            <th
              scope="row"
              class="sticky left-0 z-10 border-t border-line py-2 pr-1.5 text-left text-xs font-medium text-muted sm:text-sm"
              :class="columnBg"
            >
              {{ row.label }}
            </th>
            <td
              v-for="(value, index) in row.values"
              :key="index"
              class="border-t border-line px-1.5 py-2 break-words tabular-nums"
            >
              {{ value ?? 'À confirmer' }}
            </td>
          </tr>
          <tr class="align-top">
            <th
              scope="row"
              class="sticky left-0 z-10 border-t border-line py-2 pr-1.5 text-left text-xs font-medium text-muted sm:text-sm"
              :class="columnBg"
            >
              Suivi
            </th>
            <td
              v-for="side in sides"
              :key="side.id"
              class="border-t border-line px-1.5 py-2"
            >
              {{ mergeSideHistory(side.counts) }}
            </td>
          </tr>
          <tr class="align-top">
            <th
              scope="row"
              class="sticky left-0 z-10 border-t border-line py-2 pr-1.5 text-left text-xs font-medium text-muted sm:text-sm"
              :class="columnBg"
            >
              Sources
            </th>
            <td
              v-for="side in sides"
              :key="side.id"
              class="border-t border-line px-1.5 py-2"
            >
              <SourceLines
                v-if="side.links.length"
                :lines="sourcesOfSide(side)"
              />
              <template v-else>Aucune source</template>
            </td>
          </tr>
          <tr class="align-top">
            <th
              scope="row"
              class="sticky left-0 z-10 border-t border-line py-2 pr-1.5 text-left text-xs font-medium text-muted sm:text-sm"
              :class="columnBg"
            >
              Texte
            </th>
            <td
              v-for="side in sides"
              :key="side.id"
              class="border-t border-line px-1.5 py-2 text-xs leading-relaxed break-words whitespace-pre-line sm:text-sm"
              data-testid="side-excerpt"
            >
              {{
                (wholeText ? side.description : side.excerpt) ??
                'Pas de description'
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </ScrollTable>

    <label
      v-if="priceOptions.length"
      class="grid min-w-0 gap-1 text-sm sm:max-w-md"
      data-testid="merge-price"
    >
      <span class="font-medium">Prix de l’annonce</span>
      <UiSelect
        :model-value="choices[MERGE_PRICE_CHOICE] ?? keepId"
        :options="priceOptions"
        :data-choice="MERGE_PRICE_CHOICE"
        @update:model-value="id => choose(MERGE_PRICE_CHOICE, id)"
      />
      <span class="text-muted">{{ priceText }}</span>
    </label>
    <section v-if="conflicts.length" class="grid gap-2">
      <UiButton
        variant="ghost"
        class="justify-self-start"
        :icon-right="showValues ? 'chevron-up' : 'chevron-down'"
        :aria-expanded="showValues"
        :aria-controls="`${uid}-values`"
        data-action="toggle-values"
        @click="showValues = !showValues"
        >Choisir les valeurs retenues ({{ conflicts.length }})</UiButton
      >
      <div
        v-if="showValues"
        :id="`${uid}-values`"
        class="grid gap-3 sm:grid-cols-2"
        data-testid="merge-values"
      >
        <label
          v-for="conflict in conflicts"
          :key="conflict.field"
          class="grid min-w-0 gap-1 text-sm"
        >
          <span class="font-medium">{{ conflict.label }}</span>
          <UiSelect
            :model-value="choices[conflict.field] ?? keepId"
            :options="conflict.options"
            :data-choice="conflict.field"
            @update:model-value="id => choose(conflict.field, id)"
          />
        </label>
      </div>
    </section>

    <section
      v-if="fillLines.length"
      class="grid gap-1 text-sm"
      data-testid="merge-fills"
    >
      <h3 class="font-medium">
        Ce qui manque à la fiche gardée et sera complété ({{
          fillLines.length
        }})
      </h3>
      <ul class="m-0 grid list-none gap-1 p-0 sm:grid-cols-2 sm:gap-x-4">
        <li
          v-for="line in fillLines"
          :key="`${line.listingId}-${line.field}`"
          class="min-w-0 break-words"
          :data-fill="line.field"
        >
          <span class="text-muted">{{ line.label }} :</span> {{ line.text
          }}<span v-if="several" class="text-muted">
            (fiche {{ numberOf(line.listingId) }})</span
          >
        </li>
      </ul>
    </section>
    <ul
      v-if="leftLines.length"
      class="m-0 grid list-none gap-1 p-0 text-sm text-muted"
      data-testid="merge-left"
    >
      <li v-for="line in leftLines" :key="line">{{ line }}</li>
    </ul>
    <UiAlert v-if="check.warning" tone="warn" data-testid="merge-warning">{{
      check.warning
    }}</UiAlert>
    <UiAlert v-if="error" data-testid="duplicate-error">{{ error }}</UiAlert>

    <div
      class="grid gap-2"
      :class="
        embedded
          ? ''
          : 'sticky bottom-[calc(var(--bottom-nav,0px)+0.5rem)] z-20 mb-[var(--bottom-safe,0px)] rounded-2xl border border-line bg-surface px-3 py-2.5 shadow-lg'
      "
    >
      <p
        v-if="check.refusal"
        :id="`${uid}-refusal`"
        class="text-sm font-medium text-warn"
        role="status"
        data-testid="merge-refusal"
      >
        {{ check.refusal }}
      </p>
      <p
        v-else-if="kept"
        class="text-xs text-muted sm:text-sm"
        data-testid="keep-text"
      >
        Gardée : « {{ kept.title }} » ({{
          LISTING_STATUS_LABELS[kept.status]
        }})<template
          v-if="kept.id === group.suggestedKeepId && group.suggestionReason"
          >, {{ group.suggestionReason }}</template
        >.
      </p>
      <div class="flex flex-wrap gap-2">
        <UiButton
          variant="primary"
          class="flex-1 sm:flex-none"
          :loading="busy"
          :disabled="check.refusal !== null"
          :aria-describedby="check.refusal ? `${uid}-refusal` : undefined"
          data-action="merge-group"
          @click="submitMerge"
          >{{ mergeLabel }}</UiButton
        >
        <UiButton
          class="flex-1 sm:flex-none"
          :disabled="busy"
          data-action="distinct-group"
          @click="emit('distinct', { pairs: distinctPairs(ids) })"
          >{{
            several ? 'Tous des biens différents' : 'Deux biens différents'
          }}</UiButton
        >
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>
