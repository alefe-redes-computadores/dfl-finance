import { isHmlAuthTarget, resolveAuthRedirect } from '@/lib/hmlAuthRedirect'

const supabaseUrl = 'https://lsjlbssmasghzrbfnlkl.supabase.co'
const origin = 'https://dfl-finance-hml.vercel.app'

describe('HML OAuth isolation', () => {
  it('restores both approved HML routes without pointing native to production', () => {
    expect(resolveAuthRedirect({ hml: true, native: false, origin, supabaseUrl })).toBe(origin)
    expect(resolveAuthRedirect({ hml: true, native: true, origin: 'https://localhost', supabaseUrl })).toBe('dfl-hml://callback')
  })
  it('fails closed on missing, different or spoofed backends and web origins', () => {
    for (const url of [undefined, '', 'https://production.supabase.co', supabaseUrl + '.example.com']) {
      expect(isHmlAuthTarget(url, true, origin)).toBe(false)
      expect(resolveAuthRedirect({ hml: true, native: true, origin, supabaseUrl: url })).toBeNull()
    }
    expect(resolveAuthRedirect({ hml: true, native: false, origin: origin + '.example.com', supabaseUrl })).toBeNull()
  })
  it('does not change existing production callback contracts', () => {
    expect(resolveAuthRedirect({ hml: false, native: true, origin })).toBe('dfl://callback')
    expect(resolveAuthRedirect({ hml: false, native: false, origin: 'https://finance.example.com' })).toBe('https://finance.example.com')
  })
})
