import { describe, expect, it } from 'vitest'
import { MCP_TOOL_CATALOG, toolConfig } from './mcp-catalog'
import { MCP_TOOL_NAMES } from './mcp-tools'

/** Lot 38 (ADR 0056) : les textes et annotations des outils, à un seul endroit. */

const entries = Object.entries(MCP_TOOL_CATALOG)
const names = entries.map(([name]) => name)

const WRITES = [
  'create_listing',
  'update_listing',
  'set_listing_status',
  'add_opinion',
  'add_task',
  'complete_task',
  'record_price_change',
  'record_offer',
  'set_assumptions',
  'create_search_criteria',
  'update_search_criteria',
  'evaluate_scenario',
  'add_rent_comparable',
  'add_visit',
  'apply_listing_check',
  'record_exploration',
  'prepare_agency_requests',
  'record_request_sent',
  'record_agency_answer',
  'add_listing_link',
  'merge_listings',
  'add_listing_seller',
  'update_draft',
  'set_draft_status',
  'merge_draft_into_listing',
  'merge_drafts',
]

describe('catalogue des outils MCP', () => {
  it('un texte par outil, et réciproquement', () => {
    expect([...names].sort()).toEqual([...MCP_TOOL_NAMES].sort())
  })

  it.each(entries)('%s : lisible, court, dans le vocabulaire', (_, tool) => {
    expect(tool.title).not.toBe('')
    expect(tool.description.length).toBeLessThanOrEqual(2048)
    expect(`${tool.title} ${tool.description}`).not.toMatch(
      /\b[Ll]ot \d|\bvous\b|brouillon/
    )
    // Un outil voisin cité existe (les champs cités n'ont pas de verbe devant).
    const cited =
      tool.description.match(
        /\b(?:get|list|find|check|apply|create|update|record|merge|lookup|evaluate|compare|triage|extract|complete|prepare)_[a-z_]+/g
      ) ?? []
    for (const name of cited) expect(names).toContain(name)
  })

  it('lecture seule : exactement les outils qui n’écrivent pas', () => {
    expect(
      entries
        .filter(([, t]) => !t.annotations.readOnlyHint)
        .map(([name]) => name)
        .sort()
    ).toEqual([...WRITES].sort())
  })

  it('destructive : ce qui peut remplacer une valeur, pas un simple ajout', () => {
    const adds = WRITES.filter(
      name =>
        !MCP_TOOL_CATALOG[name as keyof typeof MCP_TOOL_CATALOG].annotations
          .destructiveHint
    )
    expect(adds.sort()).toEqual([
      'add_listing_seller',
      'add_rent_comparable',
      'add_task',
      'add_visit',
      'create_listing',
      'create_search_criteria',
      'evaluate_scenario',
      'record_request_sent',
    ])
    expect(
      entries.some(
        ([, t]) => t.annotations.readOnlyHint && t.annotations.destructiveHint
      )
    ).toBe(false)
  })

  it('le titre est aussi dans les annotations', () => {
    const config = toolConfig('get_listing', {} as never)
    expect(config.annotations.title).toBe(config.title)
  })
})
