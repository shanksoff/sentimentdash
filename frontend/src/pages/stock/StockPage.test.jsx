import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../../App'

const prices = Array.from({ length: 60 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 9, 26 + i, 12)).toISOString().slice(0, 10)
  return { date: d, close: 100 + i }
})
const API = {
  '/api/tickers': [{ symbol: 'NVDA', company_name: 'NVIDIA Corporation' }, { symbol: 'BRK-B', company_name: 'Berkshire Hathaway Inc.' }],
  '/api/price/NVDA': prices,
  '/api/sentiment/NVDA': { articles: [], daily: [{ date: '2026-12-22', score: 4.6, count: 61 }, { date: '2026-12-23', score: 6.3, count: 87 }] },
  '/api/prediction/NVDA': { signal: 'Hold', prob_up: 0.5124, horizon_days: 5, feature_importance: [['MACD Hist', 0.24], ['RSI', 0.2], ['Volatility', 0.2], ['Sentiment', 0]].map(([name, importance]) => ({ name, importance })) },
  '/api/prediction-accuracy/NVDA': { total: 0, correct: 0, accuracy: null, baseline_accuracy: null, previous: { total: 121, correct: 62, accuracy: 0.512, baseline_accuracy: 0.521 } },
  '/api/headlines/NVDA': [
    { headline: 'Latest story', url: 'https://example.com/a', source: 'Example', score: 8, summary: 'Good.', published_at: '2026-12-23T10:00:00Z' },
    { headline: 'Odd link', url: 'javascript:alert(1)', source: null, score: 2, summary: null, published_at: '2026-12-23T10:00:00Z' },
  ],
  '/api/headlines/NVDA?date=2026-12-22': [],
  '/api/analysis/NVDA': 503,
  '/api/forecast/NVDA': { forecast: Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-${25 + i}`, yhat: 160, yhat_lower: 140, yhat_upper: 180 })) },
}
let calls

beforeEach(() => {
  calls = []
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('scrollTo', () => {})
  vi.stubGlobal('fetch', async url => {
    calls.push(url)
    const hit = API[url]
    if (hit == null) return new Response('{}', { status: 404 })
    if (hit === 503) return new Response(JSON.stringify({ detail: 'The AI service is not available right now.' }), { status: 503 })
    return new Response(JSON.stringify(hit))
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const open = path => { history.replaceState(null, '', path); render(<App />) }

it('answers how the stock is doing, with the signal beside its track record', async () => {
  open('/stock/NVDA')
  await screen.findByRole('heading', { level: 1, name: 'NVIDIA' })
  await screen.findByText(/NVIDIA rose 3\.2% in a week\. News was mixed at 5\.6 out of 10\./)
  await screen.findByText('Unclear')
  screen.getByText(/62 of 121 calls right/)
  expect(within(screen.getByText('News mood').closest('li')).getByText('0%')).toBeTruthy()
  expect(document.title).toBe('NVIDIA | SentimentDash')
})

it('explains an AI outage and keeps everything else', async () => {
  open('/stock/NVDA')
  await screen.findByText(/We can’t show the AI briefing right now\. The AI service is not available/)
  await screen.findByText('Latest story')
  expect(screen.queryByText('Ask about this stock')).toBeNull()
})

it('only links to web addresses', async () => {
  open('/stock/NVDA')
  expect((await screen.findByRole('link', { name: 'Latest story' })).getAttribute('href')).toBe('https://example.com/a')
  screen.getByText('Odd link')
  expect(screen.queryByRole('link', { name: 'Odd link' })).toBeNull()
})

it('shows one day’s headlines, says why an old day is empty, and goes back', async () => {
  open('/stock/NVDA')
  await screen.findByText('Latest story')
  fireEvent.click(screen.getByRole('button', { name: 'Earlier day' })) // the first press picks the latest day
  fireEvent.click(await screen.findByRole('button', { name: 'Earlier day' }))
  await screen.findByRole('heading', { name: 'Headlines from 22 December' })
  await screen.findByText(/Articles are deleted after 30 days/)
  expect(screen.getByRole('button', { name: 'Earlier day' }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Show latest' }))
  await screen.findByText('Latest story')
})

it('gives each tab a link and arrow-key control', async () => {
  open('/stock/NVDA/forecast')
  await screen.findByText('$160.00')
  const tab = screen.getByRole('tab', { name: 'Forecast' })
  expect(tab.getAttribute('aria-selected')).toBe('true')
  fireEvent.keyDown(tab, { key: 'ArrowRight' })
  await waitFor(() => expect(location.pathname).toBe('/stock/NVDA/financials'))
  expect(document.activeElement.textContent).toBe('Financials')
})

it('offers the tracked list for an unknown ticker without asking the server about it', async () => {
  open('/stock/zzzz')
  await screen.findByRole('heading', { name: 'We don’t track that stock' })
  expect(calls).toEqual(['/api/tickers'])
  fireEvent.click(screen.getByRole('button', { name: 'NVDA' }))
  await screen.findByRole('heading', { level: 1, name: 'NVIDIA' })
})

it('finds a stock by part of its name', async () => {
  open('/stock/NVDA')
  const box = await screen.findByRole('combobox')
  await screen.findByRole('heading', { level: 1, name: 'NVIDIA' })
  fireEvent.change(box, { target: { value: 'berk' } })
  fireEvent.submit(box.form)
  await waitFor(() => expect(location.pathname).toBe('/stock/BRK-B'))
})

it('explains gaps in the mood history, only when there are some', async () => {
  const key = '/api/sentiment/NVDA'
  const original = API[key]
  open('/stock/NVDA')
  await screen.findByText(/^Bars show daily news mood/)
  expect(screen.queryByText(/Dotted stretches/)).toBeNull()
  cleanup()
  API[key] = { articles: [], daily: [{ date: '2026-11-02', score: 6, count: 9 }, ...original.daily] }
  try {
    open('/stock/NVDA')
    await screen.findByText(/Dotted stretches have no mood data/)
  } finally {
    API[key] = original
  }
})
