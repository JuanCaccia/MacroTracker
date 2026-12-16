import type { H3Error } from 'h3'

function extractPgCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined
  if ('code' in error && typeof (error as { code?: unknown }).code === 'string') {
    return (error as { code: string }).code
  }
  if ('cause' in error) {
    return extractPgCode((error as { cause?: unknown }).cause)
  }
  return undefined
}

/**
 * Ensures unexpected 5xx API errors are logged server-side with full diagnostics
 * while stripping stack traces, raw PostgreSQL messages, and internal metadata
 * from the HTTP response sent to clients.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('error', (error, { event }) => {
    const h3Error = error as Partial<H3Error> & { cause?: unknown }
    const statusCode = typeof h3Error.statusCode === 'number' ? h3Error.statusCode : 500
    const isUnexpectedServerError = statusCode >= 500 || Boolean(h3Error.unhandled)

    if (!isUnexpectedServerError) {
      return
    }

    const method = event?.method ?? 'UNKNOWN'
    const path = event?.path ?? 'UNKNOWN'
    const pgCode = extractPgCode(error)

    console.error(
      `[api-error] ${method} ${path} -> ${statusCode}${pgCode ? ` (pg:${pgCode})` : ''}`,
      h3Error.cause ?? error
    )

    if (event?.path?.startsWith('/api/')) {
      h3Error.statusCode = 500
      h3Error.statusMessage = 'Internal Server Error'
      h3Error.message = 'Internal Server Error'
      h3Error.data = undefined
      h3Error.unhandled = true
    }
  })
})
