import type { NearbyResult, Place } from '../api/types'
import { isPlannable, placeKind } from './places'
import { haversineKm } from './stations'

const LIGHT_RAIL = 4
const BUS = 5

/** Every plannable place in a stop finder answer, with the stops it nests under `assignedStops`, each once. */
export function flattenNearby(locations: Place[]): Place[] {
  const seen = new Set<string>()
  return locations
    .flatMap((p) => [p, ...(p.assignedStops ?? [])])
    .filter((p) => {
      if (!isPlannable(p) || seen.has(p.id)) return false
      seen.add(p.id)
      return true
    })
}

export const metresFrom = (at: { lat: number; lon: number }, p: Place) =>
  p.coord ? haversineKm(at.lat, at.lon, p.coord[0], p.coord[1]) * 1000 : (p.distance ?? Infinity)

/**
 * The nearest light-rail stop, bus stop and street address in a reverse stop finder answer. `modes` is the mode
 * selection of the Plan screen: empty means all. The address is offered whatever the modes.
 */
export function nearestNearby(locations: Place[], at: { lat: number; lon: number }, modes: number[]): NearbyResult {
  const places = flattenNearby(locations)
    .map((place) => ({ place, metres: metresFrom(at, place) }))
    .sort((a, b) => a.metres - b.metres)
  const nearest = (keep: (x: (typeof places)[number]) => boolean) => places.find(keep)?.place
  const stopWith =
    (m: number) =>
    ({ place: p, metres }: (typeof places)[number]) =>
      (p.type === 'stop' || p.type === 'platform') && (p.modes ?? p.productClasses ?? []).includes(m) && metres < Infinity
  const enabled = (m: number) => modes.length === 0 || modes.includes(m)

  const result: NearbyResult = {}
  const lightRail = enabled(LIGHT_RAIL) && nearest(stopWith(LIGHT_RAIL))
  const bus = enabled(BUS) && nearest(stopWith(BUS))
  const address = nearest(({ place: p }) => p.id.startsWith('coord:') && placeKind(p) === 'address')
  if (lightRail) result.lightRail = lightRail
  if (bus) result.bus = bus
  if (address) result.address = address
  return result
}
