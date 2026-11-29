// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { preflight, withCors } from './cors'
import worker, { type Env } from './index'

const ALLOWED = ['capacitor://localhost', 'https://localhost', 'http://localhost']
const req = (origin?: string, method = 'GET', path = '/api/tp/add_info?filterPublicationStatus=current') =>
  new Request(`https://nextstop.example${path}`, { method, headers: origin ? { Origin: origin } : {} })

describe('withCors', () => {
  it.each(ALLOWED)('echoes the allowed origin %s', (origin) => {
    const res = withCors(req(origin), new Response('ok'))
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    expect(res.headers.get('Vary')).toBe('Origin')
  })

  it.each(['https://evil.example', 'http://localhost:5173', undefined])('adds no CORS headers for origin %s', async (origin) => {
    const res = withCors(req(origin), new Response('nope', { status: 404 }))
    expect([...res.headers.keys()].filter((k) => k.startsWith('access-control-'))).toEqual([])
    expect(res.headers.get('Vary')).toBe('Origin')
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('nope')
  })

  it('keeps an existing Vary', () => {
    const res = withCors(req(ALLOWED[0]), new Response('ok', { headers: { Vary: 'Accept' } }))
    expect(res.headers.get('Vary')).toBe('Accept, Origin')
  })
})

describe('preflight', () => {
  it('answers an allowed origin with the methods and headers', () => {
    const res = preflight(req('capacitor://localhost', 'OPTIONS'))
    expect(res?.status).toBe(204)
    expect(Object.fromEntries(res?.headers ?? [])).toEqual({
      'access-control-allow-origin': 'capacitor://localhost',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': 'Content-Type',
      'access-control-max-age': '86400',
      vary: 'Origin',
    })
  })

  it('ignores other origins', () => {
    expect(preflight(req('https://evil.example', 'OPTIONS'))).toBeUndefined()
    expect(preflight(req(undefined, 'OPTIONS'))).toBeUndefined()
  })
})

describe('worker', () => {
  const store = new Map<string, Response>()
  const match = vi.fn(async (key: Request) => store.get(key.url)?.clone())
  const put = vi.fn(async (key: Request, res: Response) => void store.set(key.url, res))
  const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as unknown as ExecutionContext
  const assets = vi.fn(async () => new Response('asset'))
  const env = { TFNSW_API_KEY: 'k', ASSETS: { fetch: assets } } as unknown as Env
  const upstream = vi.fn(async () => new Response('{"infos":[]}'))

  beforeEach(() => {
    store.clear()
    vi.clearAllMocks()
    vi.stubGlobal('caches', { default: { match, put } })
    vi.stubGlobal('fetch', upstream)
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => vi.unstubAllGlobals())

  it('answers a preflight from an allowed origin', async () => {
    const res = await worker.fetch(req('capacitor://localhost', 'OPTIONS', '/api/tp/trip'), env, ctx)
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('capacitor://localhost')
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('GET, OPTIONS')
  })

  it('refuses a preflight from another origin as before', async () => {
    const res = await worker.fetch(req('https://evil.example', 'OPTIONS', '/api/tp/trip'), env, ctx)
    expect(res.status).toBe(405)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('stores no CORS headers in the edge cache and adds them to hits', async () => {
    const miss = await worker.fetch(req('capacitor://localhost'), env, ctx)
    expect(miss.headers.get('Access-Control-Allow-Origin')).toBe('capacitor://localhost')
    expect(await miss.json()).toEqual({ infos: [] })
    expect(put).toHaveBeenCalledTimes(1)
    const stored = put.mock.calls[0][1]
    expect(stored.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(stored.headers.get('Vary')).toBeNull()

    const hit = await worker.fetch(req('https://localhost'), env, ctx)
    expect(upstream).toHaveBeenCalledTimes(1)
    expect(hit.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost')

    const sameOrigin = await worker.fetch(req(), env, ctx)
    expect(sameOrigin.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(sameOrigin.headers.get('Vary')).toBe('Origin')
  })

  it('uses the same cache key whatever the origin', async () => {
    await worker.fetch(req('capacitor://localhost'), env, ctx)
    await worker.fetch(req(), env, ctx)
    expect(match).toHaveBeenCalledTimes(2)
    expect(match.mock.calls[0][0].url).toBe(match.mock.calls[1][0].url)
  })

  it('lets an allowed origin read error responses', async () => {
    const res = await worker.fetch(req('capacitor://localhost', 'GET', '/api/tp/nope'), env, ctx)
    expect(res.status).toBe(404)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('capacitor://localhost')
  })

  it('passes other paths to the assets unchanged', async () => {
    const request = req('capacitor://localhost', 'GET', '/index.html')
    const res = await worker.fetch(request, env, ctx)
    expect(assets).toHaveBeenCalledWith(request)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
})
