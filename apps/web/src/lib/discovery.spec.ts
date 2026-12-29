import { describe, expect, it } from 'vitest'
import type { ListingDiscovery } from '@apart/contracts'
import { discoveryMeta, discoveryReadText, discoverySource } from './discovery'

const discovery: ListingDiscovery = {
  origin: 'exploration',
  extractedBy: 'claude',
  receivedAt: '2026-11-08T08:00:00.000Z',
  explorationId: null,
  portal: 'leboncoin',
  excerpt: null,
  warnings: [],
  emailSubject: null,
}

describe('d’où vient une annonce (lot 34)', () => {
  it('Claude et le portail, une alerte e-mail, rien à la main', () => {
    expect(discoverySource(null)).toBeNull()
    expect(discoverySource(discovery)).toBe('Claude · Leboncoin')
    expect(discoverySource({ ...discovery, portal: null })).toBe('Claude')
    expect(discoverySource({ ...discovery, origin: 'email' })).toBe(
      'Alerte e-mail'
    )
    const now = new Date('2026-11-09T12:00:00.000Z')
    expect(discoveryMeta({ discovery }, now)).toBe('Claude · Leboncoin · hier')
    expect(discoveryMeta({ discovery: null }, now)).toBeNull()
  })

  it('qui a lu', () => {
    expect(discoveryReadText(discovery)).toContain('par Claude')
    expect(discoveryReadText({ ...discovery, extractedBy: 'ai' })).toContain(
      'par l’IA'
    )
    expect(
      discoveryReadText({ ...discovery, extractedBy: 'parser' })
    ).toContain('analyseur simple')
  })
})
