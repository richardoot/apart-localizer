<script setup lang="ts">
  import type { Verdict } from '@apart/contracts'
  import UiBadge from '@/components/ui/UiBadge.vue'
  import { verdictLabel } from '@apart/domain'
  import type { Tone } from '@/lib/ui'

  /** Null : sans prix ou sans loyer, « À confirmer » (`knownVerdict`). */
  defineProps<{ verdict: Verdict | null }>()
  /** Lot 22 : le verdict en pastille commune, dans le ton de ses jetons. */
  const TONES: Record<Verdict, Tone> = {
    target: 'good',
    to_dig: 'warn',
    off_target: 'bad',
  }
</script>

<template>
  <UiBadge
    :tone="verdict ? TONES[verdict] : 'info'"
    :data-verdict="verdict ?? 'unknown'"
  >
    {{ verdictLabel(verdict) }}
  </UiBadge>
</template>
