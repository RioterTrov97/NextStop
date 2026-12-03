import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'
import { addressAt } from '../api/client'
import type { Place } from '../api/types'

export type LocationError = 'denied' | 'timeout' | 'unavailable' | 'unsupported' | 'no-address'

const UNAVAILABLE = "Couldn't find where you are. Try again outdoors, or search for the address."

export const LOCATION_ERRORS: Record<LocationError, string> = {
  denied: 'Location is off for NextStop. Allow it in Settings > Privacy & Security > Location Services, or search for the address.',
  timeout: UNAVAILABLE,
  unavailable: UNAVAILABLE,
  unsupported: "This browser can't share your location. Search for the address instead.",
  'no-address': "Couldn't find an address here. Search for it instead.",
}

export type Position = { lat: number; lon: number }

export type LocationPermission = 'granted' | 'prompt' | 'denied' | 'unknown'

const OPTIONS = {
  precise: { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
  quick: { enableHighAccuracy: false, timeout: 5_000, maximumAge: 120_000 },
} satisfies Record<string, PositionOptions>

/**
 * Where the device is. `quick` trades accuracy for speed (low accuracy, a fix up to 2 minutes old), for filling in
 * a field without the user asking. May show the OS permission prompt; see `permissionState` to avoid that.
 * Throws a `LocationError`.
 */
export async function currentPosition({ quick = false }: { quick?: boolean } = {}): Promise<Position> {
  const options = quick ? OPTIONS.quick : OPTIONS.precise
  if (Capacitor.isNativePlatform()) {
    const pos = await Geolocation.getCurrentPosition(options).catch((e: unknown) => {
      throw nativeError(e)
    })
    return { lat: pos.coords.latitude, lon: pos.coords.longitude }
  }
  if (!('geolocation' in navigator)) throw 'unsupported' satisfies LocationError
  const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, options),
  ).catch((e: GeolocationPositionError) => {
    throw webError(e)
  })
  return { lat: pos.coords.latitude, lon: pos.coords.longitude }
}

function webError(e: GeolocationPositionError): LocationError {
  if (e.code === e.PERMISSION_DENIED) return 'denied'
  if (e.code === e.TIMEOUT) return 'timeout'
  return 'unavailable'
}

// Error codes from the @capacitor/geolocation README: 0003 permission denied, 0008 restricted (iOS), 0010 timed out.
function nativeError(e: unknown): LocationError {
  const { code, message } = (e ?? {}) as { code?: unknown; message?: unknown }
  const text = `${String(code)} ${String(message)}`
  if (/GLOC-000[38]\b|denied|permission/i.test(text)) return 'denied'
  if (/GLOC-0010\b|time ?out/i.test(text)) return 'timeout'
  return 'unavailable'
}

/**
 * The location permission, checked without asking, so callers that must not surprise the user with an OS prompt
 * (such as autofill) can tell whether `currentPosition` would show one.
 */
export async function permissionState(): Promise<LocationPermission> {
  try {
    if (Capacitor.isNativePlatform()) {
      const { location, coarseLocation } = await Geolocation.checkPermissions()
      if (location === 'granted' || coarseLocation === 'granted') return 'granted'
      if (location === 'denied') return 'denied'
      return location === 'prompt' || location === 'prompt-with-rationale' ? 'prompt' : 'unknown'
    }
    // Older iOS Safari has no Permissions API.
    if (!navigator.permissions?.query) return 'unknown'
    const { state } = await navigator.permissions.query({ name: 'geolocation' })
    return state
  } catch {
    // Android throws when location services are off; some browsers reject the query.
    return 'unknown'
  }
}

/**
 * Where the user is, as the nearest street address. Asks for location permission only when called, which is only
 * on tapping "Current location". The position goes to Transport for NSW once, to look up the address, and is never
 * stored.
 */
export async function currentPlace(): Promise<Place> {
  const { lat, lon } = await currentPosition()
  const place = await addressAt(lat, lon).catch(() => undefined)
  if (!place) throw 'no-address' satisfies LocationError
  return place
}
