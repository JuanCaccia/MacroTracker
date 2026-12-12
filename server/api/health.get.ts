import { checkDbHealth } from '../utils/db'

export default defineEventHandler(async () => {
  const db = await checkDbHealth()

  return {
    status: db.connected ? 'ok' : 'degraded',
    app: 'MacroTracker',
    timestamp: new Date().toISOString(),
    db
  }
})
