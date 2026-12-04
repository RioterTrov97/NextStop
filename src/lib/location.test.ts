import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { currentPlace, currentPosition, ensureLocationPermission, LOCATION_ERRORS, permissionState } from './location'

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: vi.fn(() => false) } }))
vi.mock('@capacitor/geolocation', () => ({ Geolocation: { getCurrentPosition: vi.fn(), checkPermissions: vi.fn(), requestPermissions: vi.fn() } }))

const isNative = vi.mocked(Capacitor.isNativePlatform)
const plugin = vi.mocked(Geolocation)

const SYDNEY = { coords: { latitude: -33.8688, longitude: 151.2093 } }
const PRECISE = { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
const QUICK = { enableHighAccuracy: false, timeout: 5000, maximumAge: 120000 }

const webError = (code: number) => ({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: '' })

function stubWeb(answer: (ok: PositionCallback, fail: PositionErrorCallback) => void) {
  const getCurrentPosition = vi.fn((ok: PositionCallback, fail: PositionErrorCallback, _options?: PositionOptions) => answer(ok, fail))
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true })
  return getCurrentPosition
}

const webSucceeds = () => stubWeb((ok) => ok(SYDNEY as GeolocationPosition))
const webFails = (code: number) => stubWeb((_, fail) => fail(webError(code) as GeolocationPositionError))

beforeEach(() => {
  isNative.mockReturnValue(false)
})

afterEach(() => {
  localStorage.clear()
  delete (navigator as { geolocation?: unknown }).geolocation
  delete (navigator as { permissions?: unknown }).permissions
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('currentPosition on the web', () => {
  it('returns the position from navigator.geolocation', async () => {
    webSucceeds()
    await expect(currentPosition()).resolves.toEqual({ lat: -33.8688, lon: 151.2093 })
    expect(plugin.getCurrentPosition).not.toHaveBeenCalled()
  })

  it('maps denied, timeout and other errors', async () => {
    webFails(1)
    await expect(currentPosition()).rejects.toBe('denied')
    webFails(3)
    await expect(currentPosition()).rejects.toBe('timeout')
    webFails(2)
    await expect(currentPosition()).rejects.toBe('unavailable')
  })

  it('rejects with unsupported without geolocation', async () => {
    await expect(currentPosition()).rejects.toBe('unsupported')
  })

  it('asks precisely by default and quickly in quick mode', async () => {
    const get = webSucceeds()
    await currentPosition()
    expect(get.mock.calls[0][2]).toEqual(PRECISE)
    await currentPosition({ quick: true })
    expect(get.mock.calls[1][2]).toEqual(QUICK)
  })
})

describe('currentPosition in the native app', () => {
  beforeEach(() => isNative.mockReturnValue(true))

  it('returns the position from the Capacitor plugin', async () => {
    const web = webSucceeds()
    plugin.getCurrentPosition.mockResolvedValue(SYDNEY as Awaited<ReturnType<typeof Geolocation.getCurrentPosition>>)
    await expect(currentPosition()).resolves.toEqual({ lat: -33.8688, lon: 151.2093 })
    expect(web).not.toHaveBeenCalled()
  })

  it('passes the same options as the web', async () => {
    plugin.getCurrentPosition.mockResolvedValue(SYDNEY as Awaited<ReturnType<typeof Geolocation.getCurrentPosition>>)
    await currentPosition()
    expect(plugin.getCurrentPosition).toHaveBeenLastCalledWith(PRECISE)
    await currentPosition({ quick: true })
    expect(plugin.getCurrentPosition).toHaveBeenLastCalledWith(QUICK)
  })

  it('maps the plugin errors to the web values', async () => {
    plugin.getCurrentPosition.mockRejectedValueOnce({ code: 'OS-PLUG-GLOC-0003', message: 'Location permission request was denied.' })
    await expect(currentPosition()).rejects.toBe('denied')
    plugin.getCurrentPosition.mockRejectedValueOnce({ code: 'OS-PLUG-GLOC-0010', message: 'Could not obtain location in time.' })
    await expect(currentPosition()).rejects.toBe('timeout')
    plugin.getCurrentPosition.mockRejectedValueOnce({
      code: 'OS-PLUG-GLOC-0002',
      message: 'There was en error trying to obtain the location.',
    })
    await expect(currentPosition()).rejects.toBe('unavailable')
    plugin.getCurrentPosition.mockRejectedValueOnce(new Error('User denied location permission'))
    await expect(currentPosition()).rejects.toBe('denied')
  })
})

describe('permissionState', () => {
  const stubQuery = (query: () => Promise<{ state: string }>) =>
    Object.defineProperty(navigator, 'permissions', { value: { query }, configurable: true })

  it('reads the Permissions API on the web', async () => {
    for (const state of ['granted', 'prompt', 'denied']) {
      stubQuery(() => Promise.resolve({ state }))
      await expect(permissionState()).resolves.toBe(state)
    }
  })

  it('is unknown without the Permissions API or when it fails', async () => {
    await expect(permissionState()).resolves.toBe('unknown')
    stubQuery(() => Promise.reject(new TypeError('geolocation')))
    await expect(permissionState()).resolves.toBe('unknown')
  })

  it('reads the plugin in the native app without asking', async () => {
    isNative.mockReturnValue(true)
    type Status = Awaited<ReturnType<typeof Geolocation.checkPermissions>>
    const check = (s: Partial<Status>) => plugin.checkPermissions.mockResolvedValueOnce(s as Status)
    check({ location: 'granted', coarseLocation: 'granted' })
    await expect(permissionState()).resolves.toBe('granted')
    check({ location: 'denied', coarseLocation: 'granted' })
    await expect(permissionState()).resolves.toBe('granted')
    check({ location: 'prompt-with-rationale', coarseLocation: 'prompt-with-rationale' })
    await expect(permissionState()).resolves.toBe('prompt')
    check({ location: 'denied', coarseLocation: 'denied' })
    await expect(permissionState()).resolves.toBe('denied')
    plugin.checkPermissions.mockRejectedValueOnce(new Error('Location services are not enabled'))
    await expect(permissionState()).resolves.toBe('unknown')
    expect(plugin.getCurrentPosition).not.toHaveBeenCalled()
  })
})

describe('currentPlace', () => {
  const ADDRESS = { id: 'coord:16832514:-3866213:MRCL', name: '1 George St, Sydney', type: 'address' }

  it('resolves the address at the position', async () => {
    webSucceeds()
    const fetch = vi.fn(() => Promise.resolve(Response.json({ locations: [ADDRESS] })))
    vi.stubGlobal('fetch', fetch)
    await expect(currentPlace()).resolves.toEqual(ADDRESS)
    expect(String(fetch.mock.calls[0])).toContain('name_sf=151.20930%3A-33.86880%3AEPSG%3A4326')
  })

  it('rejects with no-address when the lookup fails', async () => {
    webSucceeds()
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('offline'))),
    )
    await expect(currentPlace()).rejects.toBe('no-address')
  })

  it('rejects with denied without looking up an address', async () => {
    webFails(1)
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(currentPlace()).rejects.toBe('denied')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('stores no coordinates', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    webSucceeds()
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({ locations: [ADDRESS] }))),
    )
    await currentPosition()
    await currentPosition({ quick: true })
    await currentPlace()
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })
})

it('shows a timeout like any other failure to find the position', () => {
  expect(LOCATION_ERRORS.timeout).toBe(LOCATION_ERRORS.unavailable)
})

describe('ensureLocationPermission', () => {
  const stubState = (state: string) =>
    Object.defineProperty(navigator, 'permissions', { value: { query: () => Promise.resolve({ state }) }, configurable: true })

  it('is true without asking when already granted', async () => {
    stubState('granted')
    const get = webSucceeds()
    await expect(ensureLocationPermission()).resolves.toBe(true)
    expect(get).not.toHaveBeenCalled()
  })

  it('is false without asking when denied', async () => {
    stubState('denied')
    const get = webSucceeds()
    await expect(ensureLocationPermission()).resolves.toBe(false)
    expect(get).not.toHaveBeenCalled()
  })

  it('asks the first time and is true when the user allows', async () => {
    stubState('prompt')
    const get = webSucceeds()
    await expect(ensureLocationPermission()).resolves.toBe(true)
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('is still true when allowed but the fix times out', async () => {
    stubState('prompt')
    webFails(3)
    await expect(ensureLocationPermission()).resolves.toBe(true)
  })

  it('is false when the user refuses, and never asks again', async () => {
    stubState('prompt')
    webFails(1)
    await expect(ensureLocationPermission()).resolves.toBe(false)
    const get = webSucceeds()
    await expect(ensureLocationPermission()).resolves.toBe(false)
    expect(get).not.toHaveBeenCalled()
  })

  it('asks the plugin in the native app', async () => {
    isNative.mockReturnValue(true)
    plugin.checkPermissions.mockResolvedValue({ location: 'prompt', coarseLocation: 'prompt' })
    plugin.requestPermissions.mockResolvedValue({ location: 'granted', coarseLocation: 'granted' })
    await expect(ensureLocationPermission()).resolves.toBe(true)
    expect(plugin.requestPermissions).toHaveBeenCalledTimes(1)
  })
})
