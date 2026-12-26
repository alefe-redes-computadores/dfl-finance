import {
  getSemanticColor,
  INTERACTION_TIMINGS_MS,
  SEMANTIC_COLORS,
  SURFACE_TOKENS,
  TYPOGRAPHY_SCALE,
  type SemanticRole,
} from '@/lib/designTokens'

describe('designTokens — FIN-C123 / C124 / C125 / C148', () => {
  it('defines graphite dark and ivory light surfaces', () => {
    expect(SURFACE_TOKENS.dark.canvas).toBe('#0E151B')
    expect(SURFACE_TOKENS.light.canvas).toBe('#F7F6F2')
  })

  it('provides distinct dark and light hex tokens for every semantic role', () => {
    const roles: SemanticRole[] = [
      'certim', 'income', 'confirm', 'expense', 'critical',
      'company', 'personal', 'transfer', 'document', 'account',
      'conciliation', 'card', 'financing', 'planning', 'receivable',
      'debt', 'tag', 'attention', 'neutral',
    ]
    for (const role of roles) {
      expect(getSemanticColor(role, 'dark')).toMatch(/^#[0-9A-F]{6}$/i)
      expect(getSemanticColor(role, 'light')).toMatch(/^#[0-9A-F]{6}$/i)
      expect(SEMANTIC_COLORS[role].label.length).toBeGreaterThan(0)
    }
  })

  it('keeps typography scale anchored on 500, 600 and 700 weights', () => {
    expect(TYPOGRAPHY_SCALE.allowedWeights).toEqual([500, 600, 700])
    expect(TYPOGRAPHY_SCALE.pageTitleWeight).toBe(600)
    expect(TYPOGRAPHY_SCALE.financialIndicatorWeight).toBe(600)
    expect(TYPOGRAPHY_SCALE.bodyWeight).toBe(500)
  })

  it('keeps interaction timings within the 80–260 ms premium range', () => {
    for (const ms of Object.values(INTERACTION_TIMINGS_MS)) {
      expect(ms).toBeGreaterThanOrEqual(80)
      expect(ms).toBeLessThanOrEqual(260)
    }
  })
})
