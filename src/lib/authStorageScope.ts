/** Match the Supabase SDK default project namespace; never search other projects. */
export function readProjectCachedUser(storage: Pick<Storage, 'getItem'>, url?: string) {
    if (!url) return null
    try {
        const parsedUrl = new URL(url)
        const project = parsedUrl.hostname.split('.')[0]
        if (!project) return null
        const raw = storage.getItem(`sb-${project}-auth-token`)
        if (!raw) return null
        const session = JSON.parse(raw)
        return typeof session?.user?.id === 'string' && session.user.id ? session.user : null
    } catch {
        return null
    }
}
