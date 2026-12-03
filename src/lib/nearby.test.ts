import { describe, expect, it } from 'vitest'
import type { Place } from '../api/types'
import { flattenNearby, nearestNearby } from './nearby'

// Shaped like a stop_finder type_sf=coord answer near Haymarket: the address at the position, with the stops around
// it nested under assignedStops (coord is [lat, lon], classes in productClasses, distance in metres).
const AT = { lat: -33.8758, lon: 151.2069 }

const FAR_BUS: Place = {
  id: '200039',
  name: 'Central Station, Railway Square, Stand D, Haymarket',
  type: 'stop',
  coord: [-33.8828, 151.2063],
  productClasses: [5],
  distance: 780,
}
const NEAR_BUS: Place = {
  id: '2000421',
  name: 'George St opp Capitol Theatre, Haymarket',
  type: 'stop',
  coord: [-33.8763, 151.2068],
  productClasses: [5],
  distance: 60,
}
const LIGHT_RAIL: Place = {
  id: '2000449',
  name: 'Haymarket Light Rail, Haymarket',
  type: 'stop',
  coord: [-33.8786, 151.2047],
  productClasses: [4],
  distance: 370,
}
const FAR_LIGHT_RAIL: Place = {
  id: '2000447',
  name: 'Chinatown Light Rail, Haymarket',
  type: 'stop',
  coord: [-33.8795, 151.2026],
  productClasses: [4],
  distance: 560,
}
const STATION: Place = {
  id: '200070',
  name: 'Town Hall Station, Sydney',
  type: 'stop',
  coord: [-33.8732, 151.2069],
  productClasses: [1, 5],
  distance: 290,
}
const ADDRESS: Place = {
  id: 'coord:16832351:-3866939:MRCL',
  name: '640 George St, Haymarket',
  type: 'address',
  coord: [-33.8758, 151.2069],
  assignedStops: [FAR_BUS, LIGHT_RAIL, NEAR_BUS, FAR_LIGHT_RAIL, STATION],
}
const SUBURB: Place = { id: 'suburbID:95357', name: 'Haymarket', type: 'suburb', coord: [-33.8794, 151.2045] }

const ANSWER = [ADDRESS, SUBURB]

describe('nearestNearby', () => {
  it('picks the nearest bus stop, light-rail stop and the address with every mode on', () => {
    expect(nearestNearby(ANSWER, AT, [])).toEqual({ bus: NEAR_BUS, lightRail: LIGHT_RAIL, address: ADDRESS })
  })

  it('leaves out stops of modes that are off, but always offers the address', () => {
    expect(nearestNearby(ANSWER, AT, [5])).toEqual({ bus: NEAR_BUS, address: ADDRESS })
    expect(nearestNearby(ANSWER, AT, [4])).toEqual({ lightRail: LIGHT_RAIL, address: ADDRESS })
    expect(nearestNearby(ANSWER, AT, [1, 2])).toEqual({ address: ADDRESS })
  })

  it('takes a station with buses as a bus stop', () => {
    const withoutNear = { ...ADDRESS, assignedStops: [FAR_BUS, STATION] }
    expect(nearestNearby([withoutNear], AT, [5]).bus).toEqual(STATION)
  })

  it('reads stops listed at the top level and their modes', () => {
    const { productClasses: _, ...rest } = NEAR_BUS
    const bus = { ...rest, modes: [5] }
    const address = { ...ADDRESS, assignedStops: undefined }
    expect(nearestNearby([FAR_BUS, bus, address], AT, [])).toEqual({ bus, address })
  })

  it('uses the finder distance when a stop has no position', () => {
    const { coord: _a, ...near } = NEAR_BUS
    const { coord: _b, ...far } = FAR_BUS
    expect(nearestNearby([far, near], AT, []).bus).toEqual(near)
    const { distance: _c, ...nowhere } = near
    expect(nearestNearby([nowhere], AT, []).bus).toBeUndefined()
  })

  it('ignores suburbs and finds nothing in an empty answer', () => {
    expect(nearestNearby([SUBURB], AT, [])).toEqual({})
    expect(nearestNearby([], AT, [])).toEqual({})
  })
})

describe('flattenNearby', () => {
  it('lists the address and its stops once each, without suburbs', () => {
    expect(flattenNearby([...ANSWER, NEAR_BUS]).map((p) => p.id)).toEqual([
      ADDRESS.id,
      FAR_BUS.id,
      LIGHT_RAIL.id,
      NEAR_BUS.id,
      FAR_LIGHT_RAIL.id,
      STATION.id,
    ])
  })
})
