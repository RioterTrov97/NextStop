import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiUrl, fetchAlerts } from './client'

describe('apiUrl', () => {
  it('stays on the same origin without a base', () => {
    expect(apiUrl(undefined, 'tp/trip', new URLSearchParams({ a: '1' }))).toBe('/api/tp/trip?a=1')
    expect(apiUrl('', 'tp/trip', new URLSearchParams({ a: '1' }))).toBe('/api/tp/trip?a=1')
  })

  it('prefixes the base without doubling slashes', () => {
    expect(apiUrl('https://x.example', 'vehicles', 'mode=train')).toBe('https://x.example/api/vehicles?mode=train')
    expect(apiUrl('https://x.example/', 'vehicles', 'mode=train')).toBe('https://x.example/api/vehicles?mode=train')
    expect(apiUrl('https://x.example//', 'vehicles', 'mode=train')).toBe('https://x.example/api/vehicles?mode=train')
  })
})

describe('requests', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  const requested = async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('{"infos":[]}'))
    vi.stubGlobal('fetch', fetch)
    await fetchAlerts()
    return String(fetch.mock.calls[0][0])
  }

  it('go to /api on the same origin when VITE_API_BASE is unset', async () => {
    vi.stubEnv('VITE_API_BASE', undefined)
    expect(await requested()).toMatch(/^\/api\/tp\/add_info\?/)
  })

  it('go to the Worker origin when VITE_API_BASE is set', async () => {
    vi.stubEnv('VITE_API_BASE', 'https://x.example/')
    expect(await requested()).toMatch(/^https:\/\/x\.example\/api\/tp\/add_info\?/)
  })
})
