import { ChakraProvider } from '@chakra-ui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import type { Place } from '../api/types'
import type { Surroundings } from '../lib/useNearbyOrigin'
import { system } from '../theme'
import { NearbyChips } from './NearbyChips'

const AT = { lat: -33.8495, lon: 151.0322 }
const LIDCOMBE: Place = { id: '214110', name: 'Lidcombe Station', type: 'stop', modes: [1] }
const BUS_STOP: Place = {
  id: '214122',
  name: 'Bombay St at Church St, Lidcombe',
  type: 'stop',
  coord: [-33.8497, 151.0325],
  productClasses: [5],
}
const ADDRESS: Place = {
  id: 'coord:151.0322:-33.8495:EPSG:4326',
  name: '120A Bombay St, Lidcombe',
  type: 'address',
  coord: [-33.8495, 151.0322],
}
const AROUND: Surroundings = { at: AT, places: [BUS_STOP, ADDRESS], station: { place: LIDCOMBE, metres: 1500 } }

function Harness({ around = AROUND, modes = [] }: { around?: Surroundings; modes?: string[] }) {
  const [from, setFrom] = useState<Place | undefined>(around.station?.place)
  return (
    <ChakraProvider value={system}>
      <NearbyChips around={around} modes={modes} value={from} onSelect={setFrom} />
      <output>{from?.name}</output>
    </ChakraProvider>
  )
}

const chip = (name: string) => screen.getByRole('button', { name })
const pressed = () => screen.queryAllByRole('button', { pressed: true }).map((b) => b.textContent)

describe('NearbyChips', () => {
  it('offers the station, the nearest bus stop and the address, with the autofilled station selected', () => {
    render(<Harness />)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Station · Lidcombe Station',
      'Bus stop · Bombay St at Church St, Lidcombe',
      'Address · 120A Bombay St, Lidcombe',
    ])
    expect(pressed()).toEqual(['Station · Lidcombe Station'])
  })

  it('leaves the bus stop out when buses are not selected, but keeps the address', () => {
    const { rerender } = render(<Harness modes={['train', 'bus']} />)
    expect(chip('Bus stop · Bombay St at Church St, Lidcombe')).toBeTruthy()
    rerender(<Harness modes={['train', 'ferry']} />)
    expect(screen.queryByText(/Bus stop/)).toBeNull()
    expect(chip('Address · 120A Bombay St, Lidcombe')).toBeTruthy()
  })

  it('sets From to a tapped chip, and back to the station', () => {
    render(<Harness />)
    fireEvent.click(chip('Bus stop · Bombay St at Church St, Lidcombe'))
    expect(screen.getByRole('status').textContent).toBe(BUS_STOP.name)
    expect(pressed()).toEqual(['Bus stop · Bombay St at Church St, Lidcombe'])

    fireEvent.click(chip('Address · 120A Bombay St, Lidcombe'))
    expect(screen.getByRole('status').textContent).toBe(ADDRESS.name)

    fireEvent.click(chip('Station · Lidcombe Station'))
    expect(screen.getByRole('status').textContent).toBe(LIDCOMBE.name)
    expect(pressed()).toEqual(['Station · Lidcombe Station'])
  })

  it('offers the bus stop and address without a station when none was autofilled', () => {
    render(<Harness around={{ ...AROUND, station: undefined }} modes={['bus']} />)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Bus stop · Bombay St at Church St, Lidcombe',
      'Address · 120A Bombay St, Lidcombe',
    ])
    expect(pressed()).toEqual([])
  })

  it('shows nothing when the position is unknown (denied or unavailable)', () => {
    const { container } = render(
      <ChakraProvider value={system}>
        <NearbyChips modes={[]} onSelect={() => {}} />
      </ChakraProvider>,
    )
    expect(container.querySelector('button')).toBeNull()
  })
})
