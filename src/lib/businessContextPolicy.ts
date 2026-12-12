/** Context discovery, not a substitute for database ownership/RLS. */
export function businessContextAllowed(
  owner: string | null | undefined, appMode: unknown, context: unknown,
  settings: {user_id?: string | null; app_mode?: unknown} | null | undefined
): boolean {
  return !!owner && appMode === 'full' && context === 'dfl' &&
    settings?.user_id === owner && settings?.app_mode === 'full'
}
