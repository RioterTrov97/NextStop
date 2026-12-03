import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiUrl, fetchAlerts, fetchTripsDirect, nearbyAt } from './client'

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

describe('nearbyAt', () => {
  const ADDRESS = { id: 'coord:16832514:-3866213:MRCL', name: '1 George St, Sydney', type: 'address' }
  const BUS = { id: '2000421', name: 'George St opp Capitol Theatre, Haymarket', type: 'stop', productClasses: [5] }
  const answer = () => Response.json({ locations: [{ ...ADDRESS, assignedStops: [BUS] }] })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  // Each test uses its own cells, since the cache lasts for the session.
  it('asks once per cell of about 100m', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => answer())
    vi.stubGlobal('fetch', fetch)
    const places = await nearbyAt(-33.86881, 151.20931)
    expect(places.map((p) => p.id)).toEqual([ADDRESS.id, BUS.id])
    expect(await nearbyAt(-33.86889, 151.20939)).toBe(places)
    expect(fetch).toHaveBeenCalledTimes(1)
    await nearbyAt(-33.875, 151.2093)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('sends only the coord lookup parameters', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => answer())
    vi.stubGlobal('fetch', fetch)
    await nearbyAt(-33.8, 151.1)
    const url = new URL(String(fetch.mock.calls[0][0]), 'http://x')
    expect(url.pathname).toBe('/api/tp/stop_finder')
    expect([...url.searchParams]).toEqual([
      ['type_sf', 'coord'],
      ['name_sf', '151.10000:-33.80000:EPSG:4326'],
      ['TfNSWSF', 'true'],
    ])
  })

  it('shares one request between callers waiting on the same cell', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => answer())
    vi.stubGlobal('fetch', fetch)
    const [a, b] = await Promise.all([nearbyAt(-33.81, 151.1), nearbyAt(-33.81, 151.1)])
    expect(a).toBe(b)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('asks again after a failure', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response('{}', { status: 500 }))
      .mockImplementation(async () => answer())
    vi.stubGlobal('fetch', fetch)
    await expect(nearbyAt(-33.82, 151.1)).rejects.toThrow('offline')
    await expect(nearbyAt(-33.82, 151.1)).rejects.toThrow('Request failed (500)')
    expect(await nearbyAt(-33.82, 151.1)).toHaveLength(2)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('rejects only the caller that gives up', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => answer())
    vi.stubGlobal('fetch', fetch)
    const stop = new AbortController()
    const gaveUp = nearbyAt(-33.83, 151.1, stop.signal)
    const waits = nearbyAt(-33.83, 151.1, new AbortController().signal)
    stop.abort(new DOMException('gone', 'AbortError'))
    await expect(gaveUp).rejects.toThrow('gone')
    expect(await waits).toHaveLength(2)
    await nearbyAt(-33.83, 151.1)
    expect(fetch).toHaveBeenCalledTimes(1)
    await expect(nearbyAt(-33.83, 151.1, stop.signal)).rejects.toThrow('gone')
  })

  it('waits its turn in the shared request queue', async () => {
    vi.useFakeTimers({ now: Date.now() + 60_000 })
    const fetch = vi.fn<typeof globalThis.fetch>(async () => answer())
    vi.stubGlobal('fetch', fetch)
    void fetchTripsDirect({ from: '10101100', to: '10101101', mode: 'dep', excluded: {} })
    const nearby = nearbyAt(-33.84, 151.1)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(249)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(String(fetch.mock.calls[1][0])).toContain('tp/stop_finder')
    await nearby
  })
})
