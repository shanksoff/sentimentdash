import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../../App'

const daily = (before, now) => [{ date: '2026-12-17', score: before, count: 5 }, { date: '2026-12-24', score: now, count: 5 }]
const stock = (symbol, end, moods, signal, prob_up) => ({ symbol, company_name: symbol, closes: [100, 100, 100, 100, 100, end], as_of: '2026-12-24', daily: moods, signal, prob_up })
const MARKET = [
  stock('MU', 88.4, daily(5.9, 5.8), 'Watch', 0.7), stock('NFLX', 108.4, daily(5, 7), 'Avoid', 0.3), stock('V', 103, [], null, null),
]
let answer

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('scrollTo', () => {})
  vi.stubGlobal('fetch', async url => (url === '/api/market' ? answer() : new Response('[]')))
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(700)
  answer = () => new Response(JSON.stringify(MARKET))
  history.replaceState(null, '', '/')
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const names = () => within(screen.getByRole('region', { name: 'All stocks' })).getAllByRole('listitem').map(li => li.querySelector('.strong').textContent)

it('opens with the finding and the map', async () => {
  render(<App />)
  await screen.findByRole('heading', { level: 1, name: 'Micron fell 12% on mixed news' })
  screen.getByText(/2 of 3 stocks rose in the week to 24 December\. News was good overall, at 6\.4 out of 10\./)
  const map = screen.getByRole('group', { name: 'Map of 2 stocks by weekly price change and news mood' })
  fireEvent.click(within(map).getByRole('link', { name: 'Micron: price −11.6%, mood 5.8' }))
  expect(location.pathname).toBe('/stock/MU')
})

it('sorts the list, with missing values last', async () => {
  render(<App />)
  await screen.findByRole('heading', { name: 'All stocks' })
  expect(names()).toEqual(['Netflix', 'Visa', 'Micron'])
  fireEvent.click(screen.getByRole('button', { name: 'Signal' }))
  expect(names()).toEqual(['Micron', 'Netflix', 'Visa'])
  screen.getByText('No signal yet')
})

it('says what went wrong when the data can’t load', async () => {
  answer = () => new Response('{}', { status: 500 })
  render(<App />)
  await screen.findByRole('heading', { name: 'We can’t load today’s stocks' })
})

it('still works before any news is scored', async () => {
  answer = () => new Response(JSON.stringify(MARKET.map(s => ({ ...s, daily: [] }))))
  render(<App />)
  await screen.findByRole('heading', { level: 1, name: 'Micron fell 12% this week' })
  screen.getByText(/The map appears once/)
})
