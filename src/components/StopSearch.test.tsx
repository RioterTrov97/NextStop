import { ChakraProvider } from '@chakra-ui/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { system } from '../theme'
import { StopSearch } from './StopSearch'

afterEach(() => vi.unstubAllGlobals())

describe('StopSearch', () => {
  it('lists matching stations straight away, with a loader while the stop finder is still answering', () => {
    // A network that never answers: anything shown must come from the bundled station list.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    )
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ChakraProvider value={system}>
          <StopSearch label="From" onChange={() => {}} />
        </ChakraProvider>
      </QueryClientProvider>,
    )
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'chats' } })
    expect(screen.getByText('Chatswood Station')).toBeTruthy()
    expect(screen.getByText('Searching stops, addresses and places…')).toBeTruthy()
  })

  it('keeps a departure board search to stations and stops', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    )
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ChakraProvider value={system}>
          <StopSearch label="Station or stop" stopsOnly onChange={() => {}} />
        </ChakraProvider>
      </QueryClientProvider>,
    )
    const input = screen.getByLabelText('Station or stop')
    fireEvent.focus(input)
    expect(screen.queryByText('Current location')).toBeNull()
    fireEvent.change(input, { target: { value: 'chats' } })
    expect(screen.getByText('Searching all stops…')).toBeTruthy()
  })

  it('shows a loader in the empty field while prefilling, without blocking typing', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    )
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ChakraProvider value={system}>
          <StopSearch label="From" loading onChange={() => {}} />
        </ChakraProvider>
      </QueryClientProvider>,
    )
    expect(screen.getByRole('status')).toBeTruthy()
    const input = screen.getByLabelText('From') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'chats' } })
    expect(input.value).toBe('chats')
    expect(screen.getByText('Chatswood Station')).toBeTruthy()
  })

  it('shows the hint under a chosen place', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ChakraProvider value={system}>
          <StopSearch label="From" value={{ id: '200060', name: 'Central Station' }} hint="450 m away" onChange={() => {}} />
        </ChakraProvider>
      </QueryClientProvider>,
    )
    expect(screen.getByText('Central Station')).toBeTruthy()
    expect(screen.getByText('450 m away')).toBeTruthy()
  })
})
