import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../App'

const tally = (total, correct, baseline_accuracy) => ({ total, correct, accuracy: correct / total, baseline_accuracy })
const v1 = {
  ...tally(2854, 1341, 0.5168), from: '2026-05-08', to: '2026-12-17',
  recorded: { total: 2854, correct: 1569, accuracy: 0.5498, changed: 662 },
  months: [{ month: '2026-05', ...tally(149, 55, 0.5) }, { month: '2026-06', ...tally(459, 207, 0.5) }],
  stocks: [{ symbol: 'MU', ...tally(99, 36, 0.56) }, { symbol: 'BAC', ...tally(119, 83, 0.52) }],
}
const link = (r, low, high) => ({ r, low, high, n: 493, days: 19 })
let api

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(700)
  vi.stubGlobal('fetch', async url => (api[url] ? new Response(JSON.stringify(api[url])) : new Response('{}', { status: 500 })))
  api = {
    '/api/track-record': { current: 'v2', versions: { v1 } },
    '/api/mood-link': { same_day: link(0.43, 0.34, 0.51), next_day: link(0.12, 0.02, 0.22), from: '2026-11-30', to: '2026-12-24' },
    '/api/status': { prices_as_of: '2026-12-24', sentiment_scored_at: '2026-12-28T02:00:00+00:00' },
  }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const open = path => { history.replaceState(null, '', path); render(<App />) }

it('tells the story of the wrong results, with every figure beside its baseline', async () => {
  open('/track-record')
  await screen.findByRole('heading', { level: 1, name: 'The first model was worse than a simple guess' })
  screen.getByText(/662 of 2,854 results didn’t match.*445 of those/)
  screen.getByText(/2,854 calls on 2 stocks, 8 May to 17 December 2026/)
  screen.getByRole('heading', { name: 'It beat a simple guess on 1 of 2 stocks' })
  screen.getByRole('link', { name: 'Micron: 36 of 99 right, 36%, against 56% for a simple guess' })
  screen.getByText(/It started from zero and has no results yet/)
  await screen.findByRole('heading', { name: 'News follows prices more than it predicts them' })
  expect(screen.getByRole('link', { name: 'Track record' }).getAttribute('aria-current')).toBe('page')
})

it('shows the new model’s few results without judging it', async () => {
  api['/api/track-record'].versions.v2 = { ...tally(26, 15, 0.54), from: '2026-12-28', to: '2026-12-28', months: [], stocks: [], recorded: null }
  open('/track-record')
  await screen.findByText(/15 of 26 calls.*too few to judge it yet/)
})

it('keeps the page when one request fails, and works on an empty database', async () => {
  delete api['/api/mood-link']
  api['/api/track-record'] = { current: 'v2', versions: {} }
  open('/track-record')
  await screen.findByRole('heading', { level: 1, name: 'The track record starts here' })
  await screen.findByText(/We can’t show the news and price comparison/)
})

it('explains the process, the limits and who built it', async () => {
  open('/how-it-works')
  await screen.findByRole('heading', { level: 1, name: 'From headline to tested prediction' })
  expect(screen.getAllByRole('listitem').slice(0, 5).map(li => li.querySelector('h3').textContent)).toEqual(['Collect', 'Score', 'Save', 'Predict', 'Check'])
  await screen.findByText(/Prices run to 24 December/)
  screen.getByText('Nothing here is financial advice.')
  expect(screen.getByRole('link', { name: 'Code on GitHub' }).getAttribute('href')).toBe('https://github.com/shanksoff/sentimentdash')
})

it('mentions the short-lived second version without mixing it in', async () => {
  api['/api/track-record'] = { current: 'v3', versions: { v1, v2: { ...tally(40, 21, 0.55), from: '2026-12-24', to: '2026-12-31', months: [], stocks: [], recorded: null } } }
  open('/track-record')
  await screen.findByText(/It started from zero and has no results yet/)
  screen.getByText(/It got 21 of 40 calls right \(53%, against 55% for a simple guess\), 24 December to 31 December 2026\. Those aren’t counted here/)
})
