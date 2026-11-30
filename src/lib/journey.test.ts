import { describe, expect, it } from 'vitest'
import type { Journey, StopPoint } from '../api/types'
import { journeyComparator, platformAt, shortestTransferSec, transferFits, transfers } from './journey'

const trip = (dep: string, arr: string, legs = 1, stops = 5): Journey => ({
  legs: Array.from({ length: legs }, (_, i) => ({
    origin: { departureTimePlanned: i === 0 ? dep : arr },
    destination: { arrivalTimePlanned: arr },
    transportation: { product: { class: 1 } },
    stopSequence: Array.from({ length: stops }, () => ({})),
  })),
})

describe('journeyComparator', () => {
  it('depart: earliest arrival first, then total time, changes, stops', () => {
    const sort = journeyComparator('dep')
    const late = trip('2026-01-01T00:00:00Z', '2026-01-01T00:40:00Z')
    const early = trip('2026-01-01T00:20:00Z', '2026-01-01T00:35:00Z')
    expect([late, early].sort(sort)).toEqual([early, late])

    const longer = trip('2026-01-01T00:00:00Z', '2026-01-01T00:30:00Z')
    const shorter = trip('2026-01-01T00:10:00Z', '2026-01-01T00:30:00Z')
    expect([longer, shorter].sort(sort)).toEqual([shorter, longer])

    const direct = trip('2026-01-01T00:00:00Z', '2026-01-01T00:30:00Z', 1)
    const change = trip('2026-01-01T00:00:00Z', '2026-01-01T00:30:00Z', 2)
    expect([change, direct].sort(sort)).toEqual([direct, change])

    const fewer = trip('2026-01-01T00:00:00Z', '2026-01-01T00:30:00Z', 1, 4)
    const more = trip('2026-01-01T00:00:00Z', '2026-01-01T00:30:00Z', 1, 9)
    expect([more, fewer].sort(sort)).toEqual([fewer, more])
  })

  it('arrive by: arrivals nearest the target first, late arrivals last', () => {
    const sort = journeyComparator('arr', new Date('2026-01-01T01:00:00Z'))
    const near = trip('2026-01-01T00:20:00Z', '2026-01-01T00:58:00Z')
    const far = trip('2026-01-01T00:00:00Z', '2026-01-01T00:30:00Z')
    const late = trip('2026-01-01T00:40:00Z', '2026-01-01T01:05:00Z')
    expect([late, far, near].sort(sort)).toEqual([near, far, late])
  })

  it('arrive by: within the same 5 minute band, shorter total time wins', () => {
    const sort = journeyComparator('arr', new Date('2026-01-01T01:00:00Z'))
    const slow = trip('2026-01-01T00:10:00Z', '2026-01-01T00:59:00Z')
    const quick = trip('2026-01-01T00:35:00Z', '2026-01-01T00:56:00Z')
    expect([slow, quick].sort(sort)).toEqual([quick, slow])
  })
})

describe('platformAt', () => {
  it('drops leading zeros', () => {
    expect(platformAt({ properties: { platform: '01' } } as StopPoint)).toBe('1')
    expect(platformAt({ properties: { platform: 'Platform 01' } } as StopPoint)).toBe('1')
  })

  it('reads the platform from the stop name', () => {
    expect(platformAt({ name: 'Central Station, Platform 16' } as StopPoint)).toBe('16')
    expect(platformAt({ name: 'Lidcombe Station' } as StopPoint)).toBeUndefined()
  })
})

describe('transfers', () => {
  const ride = (dep: string, arr: string) => ({
    origin: { departureTimePlanned: dep },
    destination: { arrivalTimePlanned: arr },
    transportation: { product: { class: 1 } },
  })
  const walk = { origin: {}, destination: {}, transportation: { product: { class: 99 } } }

  it('measures the tightest change, walks included', () => {
    const j: Journey = {
      legs: [
        ride('2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z'),
        walk,
        ride('2026-01-01T00:12:00Z', '2026-01-01T00:20:00Z'),
        ride('2026-01-01T00:25:00Z', '2026-01-01T00:30:00Z'),
      ],
    }
    expect(shortestTransferSec(j)).toBe(120)
    expect(transferFits(j, 2)).toBe(true)
    expect(transferFits(j, 3)).toBe(false)
  })

  it('marks a change delayed only when the live gap is below the planned gap', () => {
    const legs = (arrEst?: string, depEst?: string): Journey => ({
      legs: [
        { ...ride('2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z'), destination: { arrivalTimePlanned: '2026-01-01T00:10:00Z', arrivalTimeEstimated: arrEst } },
        { ...ride('2026-01-01T00:15:00Z', '2026-01-01T00:20:00Z'), origin: { departureTimePlanned: '2026-01-01T00:15:00Z', departureTimeEstimated: depEst } },
      ],
    })
    expect(transfers(legs())[0]).toMatchObject({ gapSec: 300, plannedGapSec: 300, delayed: false })
    expect(transfers(legs('2026-01-01T00:12:00Z'))[0]).toMatchObject({ gapSec: 180, plannedGapSec: 300, delayed: true })
    expect(transfers(legs(undefined, '2026-01-01T00:14:00Z'))[0]).toMatchObject({ gapSec: 240, plannedGapSec: 300, delayed: true })
    expect(transfers(legs('2026-01-01T00:08:00Z'))[0]).toMatchObject({ gapSec: 420, delayed: false })
  })

  it('counts a change without planned times as not delayed', () => {
    const j: Journey = {
      legs: [
        { ...ride('2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z'), destination: { arrivalTimeEstimated: '2026-01-01T00:12:00Z' } },
        ride('2026-01-01T00:15:00Z', '2026-01-01T00:20:00Z'),
      ],
    }
    expect(transfers(j)[0]).toMatchObject({ gapSec: 180, plannedGapSec: 180, delayed: false })
  })

  it('always fits without a change', () => {
    const j: Journey = { legs: [walk, ride('2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z'), walk] }
    expect(shortestTransferSec(j)).toBeUndefined()
    expect(transferFits(j, 6)).toBe(true)
  })
})
