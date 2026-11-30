import { describe, expect, it } from 'vitest'
import type { Journey, Leg } from '../api/types'
import { bestOptions, leadingWalk, leaveAt, setOff, summarize, transferFits, transfers, tripList, walksAtPace } from './journey'
import { loadCaption, rideLoad } from './rideLoad'

const T = (hhmm: string) => `2026-10-30T${hhmm}:00Z`

function ride(id: string, from: string, to: string, dep: string, arr: string, o: { arrEst?: string; footSec?: number } = {}): Leg {
  return {
    origin: { id: from, name: `${from} Station`, departureTimePlanned: T(dep) },
    destination: { id: to, name: `${to} Station`, arrivalTimePlanned: T(arr), arrivalTimeEstimated: o.arrEst && T(o.arrEst) },
    transportation: { number: id.split('-')[0], product: { class: 1 }, properties: { RealtimeTripId: id } },
    footPathInfo: o.footSec ? [{ position: 'AFTER', duration: o.footSec }] : undefined,
  }
}
const j = (...legs: Leg[]): Journey => ({ legs })

describe('transfers', () => {
  it('uses live arrival times and the planner platform walk', () => {
    const late = j(
      ride('T1-a', 'SVH', 'TH', '08:18', '08:57', { arrEst: '09:00', footSec: 120 }),
      ride('T4-a', 'TH', 'BJ', '09:06', '09:15'),
    )
    expect(transfers(late)).toEqual([{ at: 'TH', gapSec: 360, plannedGapSec: 540, delayed: true, walkSec: 120, index: 1 }])
    expect(transferFits(late, 6)).toBe(true)
    expect(transferFits(late, 7)).toBe(false)
  })

  it('rejects a change whose platform walk leaves under a minute spare, whatever the minimum gap', () => {
    const tight = j(ride('T1-a', 'A', 'B', '08:00', '08:10', { footSec: 180 }), ride('T2-a', 'B', 'C', '08:13', '08:20'))
    expect(transferFits(tight, 1)).toBe(false)
  })
})

describe('bestOptions', () => {
  it('keeps the roomier station when the same trains can be changed at two', () => {
    const viaTownHall = j(ride('T1-a', 'SVH', 'TH', '08:18', '08:57', { footSec: 120 }), ride('T4-a', 'TH', 'BJ', '09:06', '09:15'))
    const viaCentral = j(ride('T1-a', 'SVH', 'CE', '08:18', '08:56', { footSec: 240 }), ride('T4-a', 'CE', 'BJ', '09:05', '09:15'))
    // Leg ids differ, so these aren't byte-identical, yet only one is worth showing.
    viaCentral.legs[0].origin.departureTimePlanned = viaTownHall.legs[0].origin.departureTimePlanned
    expect(bestOptions([viaCentral, viaTownHall])).toEqual([viaTownHall])
  })

  it('drops a detour that leaves with a direct train but arrives later, and keeps a faster trip with a change', () => {
    const direct = j(ride('T1-a', 'HBY', 'WYN', '08:00', '08:40'))
    const detour = j(ride('T1-a', 'HBY', 'TH', '08:00', '08:45'), ride('T1-b', 'TH', 'WYN', '08:50', '08:55'))
    const fasterWithChange = j(ride('T9-a', 'HBY', 'CH', '08:05', '08:20'), ride('M1-a', 'CH', 'WYN', '08:25', '08:35'))
    expect(bestOptions([direct, detour, fasterWithChange])).toEqual([direct, fasterWithChange])
  })
})

describe('tripList', () => {
  const opts = { now: Date.parse(T('07:50')), mode: 'dep' as const, maxEndWalkMin: 10, minTransferMin: 3, pace: 'normal' as const }

  it('hides tight changes and counts only hidden trips that would have added an option', () => {
    const ok = j(ride('T1-a', 'A', 'B', '08:00', '08:10'), ride('T2-a', 'B', 'C', '08:16', '08:30'))
    const tightButFaster = j(ride('T1-b', 'A', 'B', '08:02', '08:12'), ride('T2-b', 'B', 'C', '08:14', '08:25'))
    const tightAndSlower = j(ride('T1-c', 'A', 'B', '07:55', '08:05'), ride('T2-c', 'B', 'C', '08:07', '08:40'))
    const r = tripList([ok, tightButFaster, tightAndSlower], opts)
    expect(r.visible).toEqual([ok])
    expect(r.hiddenByTransfer).toBe(1)
  })

  it('shows the tighter trip once the user allows it', () => {
    const tight = j(ride('T1-b', 'A', 'B', '08:02', '08:12'), ride('T2-b', 'B', 'C', '08:14', '08:25'))
    expect(tripList([tight], { ...opts, minTransferMin: 2 }).visible).toEqual([tight])
  })
})

describe('rideLoad', () => {
  const leg = ride('T1-a', 'A', 'B', '08:00', '08:10')

  it('summarises carriages from quietest to busiest', () => {
    const load = rideLoad(leg, {
      tripId: 'T1-a',
      carriages: [
        { position: 1, quiet: false, occupancy: 1 },
        { position: 2, quiet: false, occupancy: 3 },
      ],
    })
    expect(load).toMatchObject({ carriages: true, predicted: false, level: { label: 'Plenty to standing', level: 3 } })
    // One quiet and one busy carriage: the status leans to the busier one.
    expect(load?.typical?.short).toBe('Standing')
  })

  it('falls back to the planner forecast, marked as predicted, and to nothing without data', () => {
    expect(rideLoad({ ...leg, origin: { ...leg.origin, properties: { occupancy: 'FEW_SEATS' } } }, undefined)).toMatchObject({
      predicted: true,
      level: { label: 'Few seats' },
    })
    expect(rideLoad(leg, { tripId: 'T1-a', carriages: [] })).toBeUndefined()
  })
})

describe('loadCaption', () => {
  const level = { label: 'Few seats', short: 'Few seats', color: '#eab308', level: 2 }

  it('gives the typical carriage status for exact carriage readings', () => {
    const plenty = { label: 'Plenty of seats', short: 'Plenty', color: '#22c55e', level: 1 }
    expect(loadCaption('train', { mode: 'train', carriages: true, level, typical: plenty, predicted: false }).caption).toBe('Plenty')
  })

  it('flags forecasts, whole-train readings and missing data', () => {
    expect(loadCaption('train', { mode: 'train', carriages: false, level, predicted: true }).caption).toBe('Few seats · est.')
    expect(loadCaption('metro', { mode: 'metro', carriages: false, level, predicted: false }).caption).toBe('Few seats · overall')
    expect(loadCaption('bus', { mode: 'bus', carriages: false, level, predicted: false }).caption).toBe('Few seats')
    expect(loadCaption('train', undefined)).toMatchObject({ caption: 'No data' })
  })
})

describe('walk at the start', () => {
  // 800m at the normal 5 km/h is 9:36, rounded to 10 minutes on cards.
  const walkTo = (to: string, metres: number, dep: string): Leg => ({
    origin: { id: 'coord:home', name: '72 Joseph St, Lidcombe', departureTimePlanned: T(dep) },
    destination: { id: to, name: `${to} Station` },
    transportation: { product: { class: 100 } },
    distance: metres,
    duration: 900,
  })
  const fromHome = j(walkTo('LID', 800, '07:50'), ride('T1-a', 'LID', 'WYN', '08:00', '08:30'))
  // A longer walk to an express that arrives sooner, so hiding it loses a real option.
  const farther = j(walkTo('AUB', 2000, '07:40'), ride('T2-a', 'AUB', 'WYN', '08:04', '08:20'))

  it('sizes the walk from its distance at the user pace, and leaves that long before the ride', () => {
    expect(leadingWalk(fromHome)).toMatchObject({ durationSec: 576, distanceM: 800 })
    expect(leadingWalk(fromHome, 'slow')?.durationSec).toBe(720)
    expect(new Date(leaveAt(fromHome)).toISOString()).toBe('2026-10-30T07:50:24.000Z')
  })

  it('counts the total from the leave time, with the walk at the user pace, not the planner\'s', () => {
    // The planner set off at 07:50 (a 10 min walk); at the normal pace it is 9:36, so 08:30 less 07:50:24.
    expect(summarize(fromHome).durationSec).toBe(30 * 60 + 576)
    expect(summarize(fromHome, 'slow').durationSec).toBe(30 * 60 + 720)
  })

  it('ignores trips from a station and walks under two minutes', () => {
    expect(leadingWalk(j(ride('T1-a', 'LID', 'WYN', '08:00', '08:30')))).toBeUndefined()
    expect(leadingWalk(j(walkTo('LID', 100, '07:58'), ride('T1-a', 'LID', 'WYN', '08:00', '08:30')))).toBeUndefined()
  })

  it('counts down to leaving, then to the train once that time has passed', () => {
    const at = Date.parse(T('07:45'))
    expect(setOff(fromHome, 'normal', at)).toMatchObject({ leaving: true, countTo: '2026-10-30T07:50:24.000Z' })
    const late = Date.parse(T('07:52'))
    expect(setOff(fromHome, 'normal', late)).toMatchObject({ leaving: false, countTo: T('08:00') })
    expect(setOff(j(ride('T1-a', 'LID', 'WYN', '08:00', '08:30')), 'normal', at)).toEqual({ countTo: T('08:00'), leaving: false })
  })

  it('hides trips whose first walk is over the limit, and counts them apart from end walks', () => {
    const base = { now: Date.parse(T('07:00')), mode: 'dep' as const, maxEndWalkMin: 5, minTransferMin: 3, pace: 'normal' as const }
    const out = tripList([fromHome, farther], { ...base, maxStartWalkMin: 15 })
    expect(out.visible).toEqual([fromHome])
    expect(out).toMatchObject({ hiddenByStartWalk: 1, hiddenByWalk: 0 })
    expect(tripList([fromHome, farther], base).visible).toHaveLength(2)
  })

  it('compares the walk in the whole minutes the card shows', () => {
    const base = { now: Date.parse(T('07:00')), mode: 'dep' as const, maxEndWalkMin: 5, minTransferMin: 3, pace: 'normal' as const }
    // 1690m at 5 km/h is 20 min 17 s, shown as "20m": a 20 min limit keeps it, 15 min hides it.
    const twenty = j(walkTo('AUB', 1690, '07:40'), ride('T2-a', 'AUB', 'WYN', '08:04', '08:20'))
    expect(tripList([twenty], { ...base, maxStartWalkMin: 20 }).visible).toEqual([twenty])
    expect(tripList([twenty], { ...base, maxStartWalkMin: 15 }).visible).toEqual([])
  })
})

describe('walksAtPace', () => {
  // A trip the planner found at the fast pace: a 1.84km walk to the station, a change with a 60s platform walk.
  const fast = j(
    {
      origin: { id: 'coord:home', departureTimePlanned: T('07:44') },
      destination: { id: 'LID' },
      transportation: { product: { class: 100 } },
      distance: 1840,
      duration: 960,
    },
    ride('T2-a', 'LID', 'STR', '08:00', '08:06', { footSec: 60 }),
    ride('T9-a', 'STR', 'WYN', '08:08', '08:25'),
  )

  it('stretches walks to the user pace, so a change that only fits fast walking is caught', () => {
    expect(transferFits(fast, 2)).toBe(true)
    const normal = walksAtPace(fast, 'normal')
    expect(transfers(normal)[0].walkSec).toBe(108)
    expect(transferFits(normal, 2)).toBe(false)
    expect(normal.legs[0].duration).toBe(1728)
    expect(normal.legs[0].origin.departureTimePlanned).toBe('2026-10-30T07:31:12.000Z')
    // The rides keep their times; the walk limit still comes from the distance.
    expect(normal.legs[1].origin.departureTimePlanned).toBe(T('08:00'))
    expect(leadingWalk(normal)?.durationSec).toBe(1325)
  })

  it('shortens a normal-pace answer for a fast walker', () => {
    const normal = walksAtPace(fast, 'normal')
    expect(transfers(walksAtPace(normal, 'fast', 'normal'))[0].walkSec).toBe(60)
  })

  it('leaves fast trips alone at the fast pace', () => {
    expect(walksAtPace(fast, 'fast')).toBe(fast)
  })
})
