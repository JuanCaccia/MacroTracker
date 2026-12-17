import { sendRedirect } from 'nuxt/server'

export default defineOAuthGitHubEventHandler({
  async onSuccess(event, { user }) {
    const allowedRaw = process.env.ALLOWED_GITHUB_ID?.trim()
    const allowedId = allowedRaw ? Number(allowedRaw) : Number.NaN
    const isAllowed =
      Number.isSafeInteger(allowedId) && allowedId > 0 && Number(user.id) === allowedId

    if (!isAllowed) {
      return sendRedirect(event, '/login?error=unauthorized')
    }

    await setUserSession(event, {
      user: {
        id: user.id,
        login: user.login,
        avatarUrl: user.avatar_url
      }
    })

    return sendRedirect(event, '/')
  },
  onError(event, error) {
    console.error('[auth/github] OAuth error:', error.message)
    return sendRedirect(event, '/login?error=oauth')
  }
})
