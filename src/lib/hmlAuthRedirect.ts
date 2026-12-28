const HML_SUPABASE_ORIGIN = 'https://lsjlbssmasghzrbfnlkl.supabase.co'
const HML_WEB_ORIGIN = 'https://dfl-finance-hml.vercel.app'

export function isHmlAuthTarget(supabaseUrl: string | undefined, native: boolean, origin: string): boolean {
  return supabaseUrl === HML_SUPABASE_ORIGIN && (native || origin === HML_WEB_ORIGIN)
}

export function resolveAuthRedirect(input: {
  hml: boolean
  native: boolean
  origin: string
  supabaseUrl?: string
}): string | null {
  if (!input.hml) return input.native ? 'dfl://callback' : input.origin
  if (!isHmlAuthTarget(input.supabaseUrl, input.native, input.origin)) return null
  return input.native ? 'dfl-hml://callback' : HML_WEB_ORIGIN
}
