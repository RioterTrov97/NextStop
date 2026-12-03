import { useEffect, useState } from 'react'
import { nearbyAt } from '../api/client'
import type { Place } from '../api/types'
import { MODES } from './lines'
import { currentPosition, type Position } from './location'
import { metresFrom, nearestNearby } from './nearby'
import { nearestStation } from './stations'

export type NearbyOrigin = { place: Place; metres: number }

const MAX_METRES = 5000
const LIGHT_RAIL = 4

type State = { loading: boolean; origin?: NearbyOrigin }

const IDLE: State = { loading: false }

/** The lookup for the first of train, metro and light rail the modes allow (empty means all), or none. */
function lookupFor(modes: string[]): ((at: Position) => Promise<NearbyOrigin | undefined>) | undefined {
  const on = (key: string) => modes.length === 0 || modes.includes(key)
  if (on('train') || on('metro')) {
    const classes = MODES.filter((m) => (m.key === 'train' || m.key === 'metro') && on(m.key)).flatMap((m) => m.classes)
    return async ({ lat, lon }) => nearestStation(lat, lon, classes, MAX_METRES / 1000)
  }
  if (!on('lightrail')) return undefined
  return async (at) => {
    const place = nearestNearby(await nearbyAt(at.lat, at.lon), at, [LIGHT_RAIL]).lightRail
    if (!place) return undefined
    const metres = Math.round(metresFrom(at, place))
    return metres <= MAX_METRES ? { place, metres } : undefined
  }
}

/**
 * The nearest station to the device, for prefilling an empty origin. Looks once, on mount, if `enabled`; once
 * `enabled` turns false (the user picked or typed an origin) it gives nothing again, even for a lookup still running.
 * Failures (no permission, no fix, nothing within 5 km) give nothing, silently. The position is kept nowhere.
 */
export function useNearbyOrigin(modes: string[], enabled: boolean): State {
  const [start] = useState(() => (enabled ? lookupFor(modes) : undefined))
  const [state, setState] = useState<State>(() => ({ loading: start !== undefined }))
  const [off, setOff] = useState(!enabled)
  if (!enabled && !off) setOff(true)

  useEffect(() => {
    if (!start) return
    let live = true
    currentPosition({ quick: true })
      .then(start)
      .then(
        (origin) => live && setState({ loading: false, origin }),
        () => live && setState(IDLE),
      )
    return () => {
      live = false
    }
  }, [start])

  return off ? IDLE : state
}
