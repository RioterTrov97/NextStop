import { Button, Flex, Text } from '@chakra-ui/react'
import type { Place } from '../api/types'
import { MODES } from '../lib/lines'
import { nearestNearby } from '../lib/nearby'
import { placeKind } from '../lib/places'
import type { Surroundings } from '../lib/useNearbyOrigin'

interface Props {
  /** Undefined until the position resolves, and when locating fails. */
  around?: Surroundings
  /** The Plan screen's mode selection; empty means all. */
  modes: string[]
  value?: Place
  onSelect: (place: Place) => void
}

type Chip = { kind: string; place: Place }

function chipsFor({ at, places, station }: Surroundings, modes: string[]): Chip[] {
  const classes = MODES.filter((m) => modes.includes(m.key)).flatMap((m) => m.classes)
  const { bus, address } = nearestNearby(places, at, classes)
  const chips: Chip[] = []
  if (station) chips.push({ kind: placeKind(station.place) === 'station' ? 'Station' : 'Light rail', place: station.place })
  if (bus && bus.id !== station?.place.id) chips.push({ kind: 'Bus stop', place: bus })
  if (address) chips.push({ kind: 'Address', place: address })
  return chips
}

// Horizontal rows scroll on narrow phones instead of wrapping into uneven lines.
const scrollRow = {
  overflowX: 'auto',
  scrollbarWidth: 'none',
  '&::-webkit-scrollbar': { display: 'none' },
} as const

/** Quick selects for From: the station found nearby, the nearest bus stop (when buses are allowed) and the address. */
export function NearbyChips({ around, modes, value, onSelect }: Props) {
  if (!around) return null
  const chips = chipsFor(around, modes)
  if (!chips.some((c) => c.kind === 'Bus stop' || c.kind === 'Address')) return null
  return (
    <Flex gap={1.5} align="center" css={scrollRow} role="group" aria-label="Near you">
      <Text fontSize="xs" color="fg.muted" fontWeight="medium" flexShrink={0} me={1}>
        Near you
      </Text>
      {chips.map(({ kind, place }) => {
        const selected = value?.id === place.id
        return (
          <Button
            key={place.id}
            size="xs"
            flexShrink={0}
            borderRadius="full"
            whiteSpace="nowrap"
            variant={selected ? 'solid' : 'outline'}
            colorPalette="brand"
            aria-pressed={selected}
            onClick={() => onSelect(place)}
          >
            {kind} · {place.name}
          </Button>
        )
      })}
    </Flex>
  )
}
