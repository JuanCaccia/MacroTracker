const PUBLIC_API_PATHS = ['/api/health']
const PUBLIC_API_PREFIXES = ['/api/_auth/', '/api/auth/']

function isPublicApiPath(pathname: string): boolean {
  if (PUBLIC_API_PATHS.includes(pathname)) return true
  return PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

/**
 * Blocks unauthenticated access to every `/api/**` route before any handler
 * or database query runs. Non-API paths (assets, PWA manifest/icons, /_nuxt,
 * /auth, /login) are never touched by this middleware.
 */
export default defineEventHandler(async (event) => {
  const pathname = getRequestURL(event).pathname

  if (!pathname.startsWith('/api/')) return
  if (isPublicApiPath(pathname)) return

  const session = await getUserSession(event)
  if (!session.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
})
