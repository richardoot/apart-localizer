import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import QueryState from './QueryState.vue'

afterEach(() => vi.restoreAllMocks())

describe('QueryState', () => {
  it('ses attributs vont au bloc d’état, sans avertissement avec du contenu', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const wrapper = mount(QueryState, {
      props: { pending: true },
      attrs: { 'data-testid': 'lecture' },
      slots: { default: '<p>un</p><p>deux</p>' },
    })
    expect(wrapper.get('[data-testid="lecture"]').attributes('role')).toBe(
      'status'
    )
    await wrapper.setProps({ pending: false })
    expect(wrapper.text()).toBe('undeux')
    await wrapper.setProps({ error: new Error('non') })
    expect(wrapper.find('[data-testid="lecture"]').exists()).toBe(true)
    expect(warn).not.toHaveBeenCalled()
  })
})
