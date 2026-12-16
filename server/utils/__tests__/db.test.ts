import { describe, expect, it } from 'vitest'
import { buildPoolConfig } from '../db'

describe('server/utils/db buildPoolConfig', () => {
  it('uses serverless-friendly defaults (max=5, connectionTimeoutMillis=10000)', () => {
    const cfg = buildPoolConfig({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/macrotracker',
      NODE_ENV: 'development'
    })

    expect(cfg.max).toBe(5)
    expect(cfg.connectionTimeoutMillis).toBe(10_000)
    expect(cfg.idleTimeoutMillis).toBe(30_000)
    expect(cfg.ssl).toBeUndefined()
  })

  it('enables TLS when DATABASE_SSL=true', () => {
    const cfg = buildPoolConfig({
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/macrotracker',
      DATABASE_SSL: 'true'
    })

    expect(cfg.ssl).toEqual({ rejectUnauthorized: true })
  })

  it('enables TLS automatically in production when DATABASE_SSL is unset', () => {
    const cfg = buildPoolConfig({
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/macrotracker',
      NODE_ENV: 'production'
    })

    expect(cfg.ssl).toEqual({ rejectUnauthorized: true })
  })

  it('respects custom pool max and connect timeout within safe caps', () => {
    const cfg = buildPoolConfig({
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/macrotracker',
      DATABASE_SSL: 'false',
      DATABASE_POOL_MAX: '8',
      DATABASE_CONNECT_TIMEOUT_MS: '15000'
    })

    expect(cfg.max).toBe(8)
    expect(cfg.connectionTimeoutMillis).toBe(15_000)
    expect(cfg.ssl).toBeUndefined()
  })

  it('throws when DATABASE_URL is missing', () => {
    expect(() => buildPoolConfig({})).toThrow(/DATABASE_URL/)
  })
})
