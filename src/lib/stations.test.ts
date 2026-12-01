import { describe, expect, it } from 'vitest'
import stationRows from '../data/stations.json'
import { nearestStation, searchStations } from './stations'

const names = (q: string, n = 3) => searchStations(q, n).map((p) => p.name)

describe('searchStations', () => {
  it('finds stations from the first letters, shortest name first', () => {
    expect(names('cen')[0]).toBe('Central Station')
    expect(names('chats')).toEqual(['Chatswood Station'])
    expect(names('stra')[0]).toBe('Strathfield Station')
  })

  it('matches the start of any word, ignoring case, punctuation and the word "station"', () => {
    expect(names('marys')).toContain('St Marys Station')
    expect(names('MARTIN PLACE station')).toEqual(['Martin Place Station'])
    expect(names('macq uni')).toEqual(['Macquarie University Station'])
  })

  it('carries stop ids and modes the trip planner understands', () => {
    expect(searchStations('central', 1)[0]).toMatchObject({ id: '200060', type: 'stop', modes: [1, 2] })
  })

  it('returns nothing for blank or unmatched text', () => {
    expect(searchStations('   ')).toEqual([])
    expect(searchStations('zzzz')).toEqual([])
  })
})

const KM_PER_DEGREE = 111.195
const TOWN_HALL = { id: '200070', lat: -33.8736, lon: 151.2069 }
const BARANGAROO = { id: '200046', lat: -33.85964, lon: 151.20264 }
const BONDI_JUNCTION = { lat: -33.8912, lon: 151.24838 }
/** A point due east of Bondi Junction, over the sea, so Bondi Junction stays the nearest station. */
const eastOfBondi = (km: number) => ({
  lat: BONDI_JUNCTION.lat,
  lon: BONDI_JUNCTION.lon + km / (KM_PER_DEGREE * Math.cos((BONDI_JUNCTION.lat * Math.PI) / 180)),
})

describe('bundled station coordinates', () => {
  it('has a finite latitude and longitude of at most 5 decimals in every row', () => {
    for (const [id, , , lat, lon] of stationRows as [string, string, number[], number, number][]) {
      expect(Number.isFinite(lat) && Number.isFinite(lon), id).toBe(true)
      expect(Math.round(lat * 1e5) / 1e5, id).toBe(lat)
      expect(Math.round(lon * 1e5) / 1e5, id).toBe(lon)
    }
  })
})

describe('nearestStation', () => {
  it('finds the closest station and its distance in metres', () => {
    const hit = nearestStation(TOWN_HALL.lat + 0.1 / KM_PER_DEGREE, TOWN_HALL.lon, [])
    expect(hit?.place.id).toBe(TOWN_HALL.id)
    expect(hit?.place.coord).toEqual([TOWN_HALL.lat, TOWN_HALL.lon])
    expect(hit!.metres).toBeGreaterThan(99)
    expect(hit!.metres).toBeLessThan(101)
  })

  it('applies the 5 km cut-off and honours a custom one', () => {
    expect(nearestStation(eastOfBondi(4.9).lat, eastOfBondi(4.9).lon, [])?.place.name).toBe('Bondi Junction Station')
    expect(nearestStation(eastOfBondi(5.1).lat, eastOfBondi(5.1).lon, [])).toBeUndefined()
    expect(nearestStation(eastOfBondi(2.1).lat, eastOfBondi(2.1).lon, [], 2)).toBeUndefined()
    expect(nearestStation(eastOfBondi(1.9).lat, eastOfBondi(1.9).lon, [], 2)?.place.name).toBe('Bondi Junction Station')
  })

  it('finds nothing outside Sydney', () => {
    expect(nearestStation(-37.81, 144.96, [])).toBeUndefined()
  })

  it('treats an empty selection as train and metro', () => {
    expect(nearestStation(BARANGAROO.lat, BARANGAROO.lon, [])).toEqual(nearestStation(BARANGAROO.lat, BARANGAROO.lon, [1, 2]))
  })

  it('skips metro-only stations when only train is enabled', () => {
    expect(nearestStation(BARANGAROO.lat, BARANGAROO.lon, [2])?.place.id).toBe(BARANGAROO.id)
    const train = nearestStation(BARANGAROO.lat, BARANGAROO.lon, [1])
    expect(train?.place.modes).toContain(1)
    expect(train?.place.id).not.toBe(BARANGAROO.id)
  })

  it('skips train-only stations when only metro is enabled', () => {
    expect(nearestStation(TOWN_HALL.lat, TOWN_HALL.lon, [1])?.place.id).toBe(TOWN_HALL.id)
    const metro = nearestStation(TOWN_HALL.lat, TOWN_HALL.lon, [2])
    expect(metro?.place.modes).toContain(2)
    expect(metro?.place.id).not.toBe(TOWN_HALL.id)
  })

  it('counts a station with both modes for either', () => {
    expect(nearestStation(-33.88388, 151.20583, [1])?.place.id).toBe('200060')
    expect(nearestStation(-33.88388, 151.20583, [2])?.place.id).toBe('200060')
  })

  it('finds nothing when neither train nor metro is enabled', () => {
    expect(nearestStation(TOWN_HALL.lat, TOWN_HALL.lon, [4])).toBeUndefined()
    expect(nearestStation(TOWN_HALL.lat, TOWN_HALL.lon, [4, 5, 11])).toBeUndefined()
  })

  it('finds nothing for a position that is not a number', () => {
    expect(nearestStation(NaN, 151.2, [])).toBeUndefined()
    expect(nearestStation(-33.87, Infinity, [])).toBeUndefined()
  })
})
