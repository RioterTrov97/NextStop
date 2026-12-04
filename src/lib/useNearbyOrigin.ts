import { useEffect, useState } from 'react'
import { nearbyAt } from '../api/client'
import type { Place } from '../api/types'
import { MODES } from './lines'
import { currentPosition, ensureLocationPermission, type Position } from './location'
import { metresFrom, nearestNearby } from './nearby'
import { nearestStation } from './stations'

export type NearbyOrigin = { place: Place; metres: number }

/** Where the device was and the plannable places around it, with the station found for the origin, if any. */
export type Surroundings = { at: Position; places: Place[]; station?: NearbyOrigin }

const MAX_METRES = 5000
const LIGHT_RAIL = 4

type State = { loading: boolean; origin?: NearbyOrigin; around?: Surroundings }

type Lookup = (at: Position, places: Promise<Place[]>) => Promise<NearbyOrigin | undefined>

/** The lookup for the first of train, metro and light rail the modes allow (empty means all), or none. */
function lookupFor(modes: string[]): Lookup | undefined {
  const on = (key: string) => modes.length === 0 || modes.includes(key)
  if (on('train') || on('metro')) {
    const classes = MODES.filter((m) => (m.key === 'train' || m.key === 'metro') && on(m.key)).flatMap((m) => m.classes)
    return async ({ lat, lon }) => nearestStation(lat, lon, classes, MAX_METRES / 1000)
  }
  if (!on('lightrail')) return undefined
  return async (at, places) => {
    const place = nearestNearby(await places, at, [LIGHT_RAIL]).lightRail
    if (!place) return undefined
    const metres = Math.round(metresFrom(at, place))
    return metres <= MAX_METRES ? { place, metres } : undefined
  }
}

/**
 * The nearest station to the device, for prefilling an empty origin, and what is around it for quick selects.
 * Looks once, on mount, if `enabled`, after asking for location permission (the first time only; loading stays on
 * while the user decides) and retrying a failed quick fix once with a precise one. Once `enabled` turns false (the
 * user picked or typed an origin) it gives no origin again, even for a lookup still running, but keeps `around`.
 * Failures (no permission, no fix, nothing within 5 km) give nothing, silently.
 */
export function useNearbyOrigin(modes: string[], enabled: boolean): State {
  const [look] = useState(enabled)
  const [lookup] = useState(() => (enabled ? lookupFor(modes) : undefined))
  const [state, setState] = useState<State>(() => ({ loading: lookup !== undefined }))
  const [off, setOff] = useState(!enabled)
  if (!enabled && !off) setOff(true)

  useEffect(() => {
    if (!look) return
    let live = true
    const locate = async () => {
      if (!(await ensureLocationPermission())) throw 'denied'
      return currentPosition({ quick: true }).catch(() => currentPosition())
    }
    locate().then(
      (at) => {
        const places = nearbyAt(at.lat, at.lon)
        const origin = lookup ? lookup(at, places).catch(() => undefined) : Promise.resolve(undefined)
        void origin.then((found) => live && setState((s) => ({ ...s, loading: false, origin: found })))
        Promise.all([places, origin]).then(
          ([p, station]) => live && setState((s) => ({ ...s, around: { at, places: p, station } })),
          () => {},
        )
      },
      () => live && setState({ loading: false }),
    )
    return () => {
      live = false
    }
  }, [look, lookup])

  return off ? { loading: false, around: state.around } : state
}
