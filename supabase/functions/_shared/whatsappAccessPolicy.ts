/** FIN-W02: proof for an existing enrollment, not permission to move money.
 * No fallback from a failed authority lookup. No inference from provider alias. */
export function canonicalPilotPhone(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const phone = value.trim().replace(/^\+/, '')
  return /^[1-9][0-9]{9,14}$/.test(phone) ? phone : null
}
export function proofSender(jid: unknown, fromMe: unknown): string | null {
  if (fromMe !== false || typeof jid !== 'string') return null
  const match = /^([1-9][0-9]{9,14})@s\.whatsapp\.net$/.exec(jid)
  return match?.[1] ?? null
}
export function isPilotProof(text: string): boolean {
  return /^\/?vincular(?:\s|$)/i.test(text.trim())
}
export function proofToken(text: string): string | null {
  return /^\/vincular ([0-9a-f]{64})$/.exec(text.trim())?.[1] ?? null
}
export function pilotEnabled(value: unknown): boolean {
  return value === 'owner-pilot-v1'
}
export function canEnterExistingBot(state: unknown): boolean {
  return state === 'legacy' || state === 'verified'
}
export function newProofToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('')
}
export async function proofDigest(token: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}
