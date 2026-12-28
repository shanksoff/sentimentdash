import { round1 } from './format'
import { change, moodWord, weekMood } from './mood'
import { stockName } from './names'

// GOOG and GOOGL are the same company and move together, so only one is shown
const DUPLICATE = 'GOOG'

/** /api/market rows with the weekly figures the page shows. */
export const readMarket = rows =>
  rows.filter(r => r.symbol !== DUPLICATE).map(r => ({
    ...r,
    name: stockName(r.symbol, r.company_name),
    closes: r.closes ?? [],
    move: change(r.closes ?? [], 5),
    mood: weekMood(r.daily),
    before: weekMood(r.daily, 1),
  }))

const mean = list => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null)

/** Average of the stocks' weekly moods, so one with many headlines doesn't drown out the rest. */
export function marketMood(stocks) {
  const both = stocks.filter(s => s.mood != null && s.before != null)
  return { now: mean(stocks.map(s => s.mood).filter(m => m != null)), before: mean(both.map(s => s.before)) }
}

// A normal day has hundreds of headlines. A handful, as when scoring stops partway, says nothing about the market.
const MIN_HEADLINES = 50

/** One mood per day across all stocks, weighted by headlines, leaving out days with too few. */
export function moodByDay(stocks) {
  const days = {}
  for (const d of stocks.flatMap(s => s.daily)) {
    const day = (days[d.date] ??= { sum: 0, count: 0 })
    day.sum += d.score * d.count
    day.count += d.count
  }
  return Object.entries(days).filter(([, d]) => d.count >= MIN_HEADLINES).sort(([a], [b]) => a.localeCompare(b)).map(([date, d]) => ({ date, mood: d.sum / d.count }))
}

export const biggestShifts = (stocks, n = 5) =>
  stocks.filter(s => s.mood != null && s.before != null)
    .map(s => ({ ...s, shift: round1(round1(s.mood) - round1(s.before)) }))
    .filter(s => s.shift !== 0)
    .sort((a, b) => Math.abs(b.shift) - Math.abs(a.shift))
    .slice(0, n)

const QUIET = 2 // percent: below this, no single stock is worth a headline

/** The page title: the week's biggest price move, and what the news was like. */
export function todayHeadline(stocks) {
  const moved = stocks.filter(s => s.move != null)
  if (!moved.length) return 'Prices are still loading in'
  const top = moved.reduce((a, b) => (Math.abs(b.move) > Math.abs(a.move) ? b : a))
  if (Math.abs(top.move) < QUIET) return 'A quiet week for prices'
  const what = `${top.name} ${top.move > 0 ? 'rose' : 'fell'} ${Math.round(Math.abs(top.move))}%`
  return top.mood == null ? `${what} this week` : `${what} on ${moodWord(top.mood)} news`
}

/** Sort for the list. Stocks without a value always go last. */
export const sortBy = (stocks, key) =>
  [...stocks].sort((a, b) => (b[key] ?? -Infinity) - (a[key] ?? -Infinity) || a.name.localeCompare(b.name))
