import { readProjectCachedUser } from '@/lib/authStorageScope'

describe('project-specific offline identity', () => {
    const storage = { getItem: (key: string) => ({
        'sb-production-auth-token': JSON.stringify({user: {id: 'production-user'}}),
        'sb-lsjlbssmasghzrbfnlkl-auth-token': JSON.stringify({user: {id: 'hml-user'}}),
        'sb-malformed-auth-token': '{',
    } as Record<string, string>)[key] ?? null }
    it('reads only the configured project, independently of storage ordering', () => {
        expect(readProjectCachedUser(storage, 'https://lsjlbssmasghzrbfnlkl.supabase.co')).toEqual({id: 'hml-user'})
        expect(readProjectCachedUser(storage, 'https://production.supabase.co')).toEqual({id: 'production-user'})
    })
    it('never falls back to another account when target storage is missing or invalid', () => {
        for (const url of [undefined, 'bad', 'https://missing.supabase.co', 'https://malformed.supabase.co']) {
            expect(readProjectCachedUser(storage, url)).toBeNull()
        }
    })
})
