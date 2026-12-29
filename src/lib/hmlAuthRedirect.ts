const HML_SUPABASE_ORIGIN = 'https://lsjlbssmasghzrbfnlkl.supabase.co'
const HML_WEB_ORIGIN = 'https://dfl-finance-hml.vercel.app'

export function isHmlAuthTarget(supabaseUrl: string | undefined, native: boolean, origin: string): boolean {
  return supabaseUrl === HML_SUPABASE_ORIGIN && (native || origin === HML_WEB_ORIGIN)
}

// Password sign-in needs no redirect. A protected Vercel preview may use only
// its own build-time origin; OAuth remains restricted to the official callback.
export function isHmlPasswordAuthTarget(
  supabaseUrl: string | undefined, native: boolean, origin: string,
  previewOrigin = process.env.NEXT_PUBLIC_DFL_HML_PREVIEW_ORIGIN,
): boolean {
  if (isHmlAuthTarget(supabaseUrl, native, origin)) return true
  return supabaseUrl === HML_SUPABASE_ORIGIN && !native &&
    Boolean(previewOrigin && /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(previewOrigin) && origin === previewOrigin)
}

export function resolveAuthRedirect(input: {
  hml: boolean
  native: boolean
  origin: string
  supabaseUrl?: string
  certificationOrigin?: string
}): string | null {
  if (!input.hml) return input.native ? 'dfl://callback' : input.origin
  if (isHmlAuthTarget(input.supabaseUrl, input.native, input.origin)) {
    return input.native ? 'dfl-hml://callback' : HML_WEB_ORIGIN
  }
  // The build stamps this origin only for the isolated certification environment.
  // Supabase must independently allowlist this exact URL; no wildcard or alias.
  const certOrigin = input.certificationOrigin ?? process.env.NEXT_PUBLIC_DFL_HML_CERT_ORIGIN
  if (!input.native && input.supabaseUrl === HML_SUPABASE_ORIGIN &&
      certOrigin && /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(certOrigin) &&
      input.origin === certOrigin) return certOrigin
  return null
}
