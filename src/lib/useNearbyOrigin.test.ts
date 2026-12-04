import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nearbyAt } from '../api/client'
import type { Place } from '../api/types'
import { currentPosition, ensureLocationPermission } from './location'
import { nearestStation } from './stations'
import { useNearbyOrigin } from './useNearbyOrigin'

vi.mock('./location', () => ({ currentPosition: vi.fn(), ensureLocationPermission: vi.fn() }))
vi.mock('./stations', async (original) => ({ ...(await original<typeof import('./stations')>()), nearestStation: vi.fn() }))
vi.mock('../api/client', () => ({ nearbyAt: vi.fn() }))

const locate = vi.mocked(currentPosition)
const permit = vi.mocked(ensureLocationPermission)
const nearest = vi.mocked(nearestStation)
const nearby = vi.mocked(nearbyAt)

const AT = { lat: -33.8758, lon: 151.2069 }
const CENTRAL: Place = { id: '200060', name: 'Central Station', type: 'stop', modes: [1, 2] }
const HAYMARKET_LR: Place = {
  id: '2000449',
  name: 'Haymarket Light Rail, Haymarket',
  type: 'stop',
  coord: [-33.8786, 151.2047],
  productClasses: [4],
}

beforeEach(() => {
  permit.mockResolvedValue(true)
  locate.mockResolvedValue(AT)
  nearest.mockReturnValue({ place: CENTRAL, metres: 450 })
  nearby.mockResolvedValue([HAYMARKET_LR])
})

afterEach(() => vi.clearAllMocks())

describe('useNearbyOrigin', () => {
  it('waits for the user to decide on the permission prompt before looking, loading meanwhile', async () => {
    let decide!: (granted: boolean) => void
    permit.mockReturnValue(new Promise((resolve) => (decide = resolve)))
    const { result } = renderHook(() => useNearbyOrigin([], true))
    await new Promise((r) => setTimeout(r, 20))
    expect(result.current.loading).toBe(true)
    expect(locate).not.toHaveBeenCalled()
    decide(true)
    await waitFor(() => expect(result.current.origin?.place).toEqual(CENTRAL))
  })

  it('looks up nothing and shows nothing when permission is refused or already asked', async () => {
    permit.mockResolvedValue(false)
    const { result } = renderHook(() => useNearbyOrigin([], true))
    await waitFor(() => expect(result.current).toEqual({ loading: false }))
    expect(locate).not.toHaveBeenCalled()
  })

  it('retries once with the precise fix when the quick one fails', async () => {
    locate.mockRejectedValueOnce('timeout')
    const { result } = renderHook(() => useNearbyOrigin([], true))
    await waitFor(() => expect(result.current.origin?.place).toEqual(CENTRAL))
    expect(locate).toHaveBeenNthCalledWith(1, { quick: true })
    expect(locate).toHaveBeenNthCalledWith(2)
  })

  it('leaves the origin empty without an error when the retry fails too', async () => {
    locate.mockRejectedValue('timeout')
    const { result } = renderHook(() => useNearbyOrigin([], true))
    await waitFor(() => expect(result.current).toEqual({ loading: false }))
    expect(locate).toHaveBeenCalledTimes(2)
  })

  it('finds the nearest train or metro station with a quick fix, loading until it answers', async () => {
    const { result } = renderHook(() => useNearbyOrigin([], true))
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.origin).toEqual({ place: CENTRAL, metres: 450 }))
    expect(result.current.loading).toBe(false)
    expect(locate).toHaveBeenCalledWith({ quick: true })
    expect(nearest).toHaveBeenCalledWith(AT.lat, AT.lon, [1, 2], 5)
  })

  it('keeps the position, the places around it and the station for quick selects, from one location request', async () => {
    const { result } = renderHook(() => useNearbyOrigin([], true))
    await waitFor(() => expect(result.current.around).toEqual({ at: AT, places: [HAYMARKET_LR], station: { place: CENTRAL, metres: 450 } }))
    expect(locate).toHaveBeenCalledTimes(1)
    expect(nearby).toHaveBeenCalledTimes(1)
  })

  it('still fills the origin when the places around cannot be found', async () => {
    nearby.mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useNearbyOrigin([], true))
    await waitFor(() => expect(result.current.origin?.place).toEqual(CENTRAL))
    expect(result.current.around).toBeUndefined()
  })

  it('looks only for the enabled one of train and metro', async () => {
    const { result } = renderHook(() => useNearbyOrigin(['metro', 'bus'], true))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(nearest).toHaveBeenCalledWith(AT.lat, AT.lon, [2], 5)
  })

  it('takes the nearest light-rail stop when train and metro are off but light rail is on', async () => {
    const { result } = renderHook(() => useNearbyOrigin(['lightrail', 'bus'], true))
    await waitFor(() => expect(result.current.origin?.place).toEqual(HAYMARKET_LR))
    expect(result.current.origin!.metres).toBeGreaterThan(300)
    expect(result.current.origin!.metres).toBeLessThan(450)
    expect(nearest).not.toHaveBeenCalled()
  })

  it('leaves a light-rail stop more than 5 km away out', async () => {
    locate.mockResolvedValue({ lat: -33.6, lon: 151.0 })
    const { result } = renderHook(() => useNearbyOrigin(['lightrail'], true))
    await waitFor(() => expect(result.current.around).toBeDefined())
    expect(result.current.origin).toBeUndefined()
  })

  it('fills nothing but still finds the places around when none of train, metro and light rail is enabled', async () => {
    const { result } = renderHook(() => useNearbyOrigin(['bus', 'ferry'], true))
    expect(result.current.loading).toBe(false)
    await waitFor(() => expect(result.current.around).toEqual({ at: AT, places: [HAYMARKET_LR], station: undefined }))
    expect(result.current.origin).toBeUndefined()
    expect(nearest).not.toHaveBeenCalled()
  })

  it('does not look when the origin is already set on opening', () => {
    const { result } = renderHook(() => useNearbyOrigin([], false))
    expect(result.current).toEqual({ loading: false })
    expect(locate).not.toHaveBeenCalled()
  })

  it.each(['denied', 'timeout', 'unsupported', 'unavailable'])('gives nothing, silently, when locating fails (%s)', async (error) => {
    locate.mockRejectedValue(error)
    const { result } = renderHook(() => useNearbyOrigin([], true))
    await waitFor(() => expect(result.current).toEqual({ loading: false }))
  })

  it('gives no origin when no station is within 5 km', async () => {
    nearest.mockReturnValue(undefined)
    const { result } = renderHook(() => useNearbyOrigin([], true))
    await waitFor(() => expect(result.current.around).toBeDefined())
    expect(result.current.origin).toBeUndefined()
  })

  it('drops a late answer once the user has set the origin, and never fills again', async () => {
    let answer!: (p: typeof AT) => void
    locate.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { result, rerender } = renderHook(({ enabled }) => useNearbyOrigin([], enabled), { initialProps: { enabled: true } })
    rerender({ enabled: false })
    expect(result.current).toEqual({ loading: false })
    answer(AT)
    await waitFor(() => expect(result.current.around).toBeDefined())
    rerender({ enabled: true })
    expect(result.current.loading).toBe(false)
    expect(result.current.origin).toBeUndefined()
    expect(locate).toHaveBeenCalledTimes(1)
  })
})
