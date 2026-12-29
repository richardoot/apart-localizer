import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { fakeEvaluated } from '@/test/fixtures'
import { listingTriageCard } from '@/lib/workflow'
import TriageFacts from './TriageFacts.vue'

/** Relecture : la liste de définitions du tri, et le nom du portail. */
describe('les données du bien', () => {
  it('chaque liste ne contient que des groupes de termes et de descriptions', () => {
    const wrapper = mount(TriageFacts, {
      props: {
        item: fakeEvaluated({ propertyTax: null }),
        save: () => Promise.resolve(),
        reload: () => Promise.resolve(),
        ask: () => Promise.resolve(),
      },
      global: { plugins: [createPinia()] },
    })
    const groups = wrapper.findAll('dl > *')
    expect(groups.length).toBeGreaterThan(5)
    for (const group of groups) {
      expect(group.element.tagName).toBe('DIV')
      const tags = [...group.element.children].map(e => e.tagName)
      expect(tags[0], group.text()).toBe('DT')
      expect(tags.slice(1).every(t => t === 'DD')).toBe(true)
      expect(tags.length).toBeGreaterThan(1)
    }
    expect(wrapper.findAll('dd [data-action="edit-fact"]').length).toBe(
      wrapper.findAll('[data-action="edit-fact"]').length
    )
    expect(wrapper.find('dd [data-action="ask"]').exists()).toBe(true)
  })

  it('« Bien’ici », jamais le code du portail', () => {
    expect(listingTriageCard(fakeEvaluated({ source: 'bienici' })).source).toBe(
      'Bien’ici'
    )
    expect(
      listingTriageCard(
        fakeEvaluated({ source: 'bienici', status: 'to_validate' })
      ).source
    ).toBe('Bien’ici')
  })
})
