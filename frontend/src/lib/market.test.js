import { describe, expect, it } from 'vitest'
import { layoutMap, nearestDot } from '../charts/mapLayout'
import { biggestShifts, marketMood, moodByDay, readMarket, sortBy, todayHeadline } from './market'

const day = (n, score, count = 10) => ({ date: `2026-12-${String(n).padStart(2, '0')}`, score, count })
const row = (symbol, closes, daily) => ({ symbol, company_name: `${symbol} Inc.`, closes, daily, signal: null, prob_up: null })
const week = (from, to) => [from, 1, 1, 1, 1, to]

describe('today’s headline', () => {
  const head = rows => todayHeadline(readMarket(rows))
  it('names the biggest move in either direction, with its mood', () => {
    expect(head([row('AAPL', week(100, 105), [day(24, 7)]), row('MU', week(100, 88.4), [day(24, 5.9)])])).toBe('Micron fell 12% on mixed news')
    expect(head([row('NFLX', week(100, 108), [day(24, 7)]), row('MU', week(100, 95), [])])).toBe('Netflix rose 8% on good news')
  })
  it('does not oversell a quiet week, and copes with gaps', () => {
    expect(head([row('AAPL', week(100, 101.9), [day(24, 7)])])).toBe('A quiet week for prices')
    expect(head([row('MU', week(100, 88), [])])).toBe('Micron fell 12% this week')
    expect(head([row('MU', null, []), row('V', [1, 2], [])])).toBe('Prices are still loading in')
  })
})

it('shows Alphabet once and uses everyday names', () => {
  expect(readMarket([row('GOOG', [1], []), row('GOOGL', [1], []), row('NEW', [1], [])]).map(s => s.name)).toEqual(['Alphabet', 'NEW'])
})

it('averages stocks equally, but days by their headlines', () => {
  const stocks = readMarket([row('MU', [1], [day(24, 8, 1), day(17, 6)]), row('V', [1], [day(24, 4, 99), day(17, 5)])])
  expect(marketMood(stocks)).toEqual({ now: 6, before: 5.5 })
  expect(moodByDay(stocks)).toEqual([{ date: '2026-12-24', mood: 4.04 }]) // the 17th has only 20 headlines
  expect(marketMood([])).toEqual({ now: null, before: null })
})

it('ranks mood shifts by the figures shown, leaving out no change and no history', () => {
  const stocks = readMarket([
    row('MU', [1], [day(17, 6), day(24, 6.04)]), row('V', [1], [day(17, 5), day(24, 6)]),
    row('AMD', [1], [day(17, 6.5), day(24, 5)]), row('JPM', [1], [day(24, 9)]),
  ])
  expect(biggestShifts(stocks).map(s => [s.symbol, s.shift])).toEqual([['AMD', -1.5], ['V', 1]])
})

it('sorts missing values last', () => {
  const stocks = readMarket([row('V', null, []), row('MU', week(100, 90), []), row('AMD', week(100, 110), [])])
  expect(sortBy(stocks, 'move').map(s => s.symbol)).toEqual(['AMD', 'MU', 'V'])
})

describe('the map', () => {
  // A crowded cluster, like a day when most stocks rise together
  const stocks = Array.from({ length: 25 }, (_, i) => ({ symbol: `S${i}XY`, move: 3 + (i % 5) * 0.4, mood: 5.8 + Math.floor(i / 5) * 0.08 }))
  it.each([320, 700])('never overlaps labels with labels, dots or edges at %ipx', width => {
    const { dots } = layoutMap(stocks, 5.9, width, 500)
    const boxes = dots.filter(d => d.label).map(d => d.label.box)
    expect(boxes.length).toBeGreaterThan(5)
    boxes.forEach((a, i) => {
      expect(a.x >= 0 && a.x + a.w <= width).toBe(true)
      boxes.slice(i + 1).forEach(b => expect(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y).toBe(false))
      dots.forEach(d => expect(d.x > a.x && d.x < a.x + a.w && d.y > a.y && d.y < a.y + a.h).toBe(false))
    })
  })
  it('draws a single stock without dividing by zero', () => {
    const { dots } = layoutMap([{ symbol: 'A', move: 0, mood: 6 }], 6, 300, 300)
    expect([dots[0].x, dots[0].y]).toEqual([150, 150])
  })
  it('picks the nearest dot within reach', () => {
    const dots = [{ x: 10, y: 10, id: 1 }, { x: 24, y: 10, id: 2 }]
    expect([nearestDot(dots, 20, 10).id, nearestDot(dots, 90, 90)]).toEqual([2, null])
  })
})
