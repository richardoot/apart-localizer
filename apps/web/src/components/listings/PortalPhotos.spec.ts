/**
 * Lot 32 (ADR 0047) : les photos du portail : galerie, image retirée. Liens
 * fictifs, rien n'est téléchargé.
 */
import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import PortalPhotos from './PortalPhotos.vue'

const photo = (n: number) => `https://img.example.test/annonce/${n}.jpg`

describe('PortalPhotos', () => {
  it('une grande photo, ses vignettes, les flèches qui bouclent', async () => {
    const w = mount(PortalPhotos, {
      props: { photos: [photo(1), photo(2)], portalLabel: 'Leboncoin' },
    })
    const main = () => w.get('[data-testid="portal-photo-main"]')
    expect(main().attributes('src')).toBe(photo(1))
    expect(main().attributes('referrerpolicy')).toBe('no-referrer')
    await w.get('[data-action="next-photo"]').trigger('click')
    expect(main().attributes('src')).toBe(photo(2))
    await w.get('[data-action="next-photo"]').trigger('click')
    expect(main().attributes('src')).toBe(photo(1))
    await w.get('[data-action="previous-photo"]').trigger('click')
    expect(main().attributes('src')).toBe(photo(2))
    await w
      .findAll('[data-testid="portal-photo-thumbs"] button')[0]
      ?.trigger('click')
    expect(main().attributes('src')).toBe(photo(1))
    expect(w.text()).toContain('2 photos de Leboncoin')
  })

  it('une photo retirée disparaît ; toutes retirées, la galerie le dit', async () => {
    const w = mount(PortalPhotos, { props: { photos: [photo(1), photo(2)] } })
    await w.get('[data-testid="portal-photo-main"]').trigger('error')
    expect(w.get('[data-testid="portal-photo-main"]').attributes('src')).toBe(
      photo(2)
    )
    expect(w.find('[data-action="next-photo"]').exists()).toBe(false)
    await w.get('[data-testid="portal-photo-main"]').trigger('error')
    expect(w.find('[data-testid="portal-photos-gone"]').exists()).toBe(true)
  })

  it('lot 37 : plein écran, ses flèches, et la photo reste où elle en est', async () => {
    const w = mount(PortalPhotos, {
      props: { photos: [photo(1), photo(2)] },
      attachTo: document.body,
    })
    await w.get('[data-action="open-viewer"]').trigger('click')
    await flushPromises()
    const viewer = () => document.querySelector('[data-testid="photo-viewer"]')
    expect(viewer()?.textContent).toContain('Photo 1 sur 2')
    viewer()?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
    )
    await flushPromises()
    expect(viewer()?.textContent).toContain('Photo 2 sur 2')
    document.querySelector<HTMLElement>('[data-action="close-viewer"]')?.click()
    await flushPromises()
    expect(viewer()).toBeNull()
    expect(w.get('[data-testid="portal-photo-main"]').attributes('src')).toBe(
      photo(2)
    )
    w.unmount()
  })

  it('rien sans photo', () => {
    const w = mount(PortalPhotos, { props: { photos: [] } })
    expect(w.find('[data-testid="portal-photos"]').exists()).toBe(false)
  })
})
