import { afterEach, describe, expect, it, vi } from 'vitest'
import { lines, moodGaps } from '../charts/helpers'
import { askAi } from './chat'
import { bigUsd, signedPct, usd } from './format'
import { change, moodWord, summarise, weekMood } from './mood'
import { trustAnswer } from './trust'

const day = (date, score, count = 10) => ({ date, score, count })
const week = (start, score) => Array.from({ length: 7 }, (_, i) => day(`2026-12-${String(start + i).padStart(2, '0')}`, score))

describe('numbers', () => {
  it('uses a real minus sign, never "-0.0"', () => {
    expect([signedPct(8.44), signedPct(-8.57), signedPct(-0.04), signedPct(0)]).toEqual(['+8.4%', '−8.6%', '0.0%', '0.0%'])
  })
  it('says when a value is missing instead of showing zero', () => {
    expect([usd(null), usd(1349.81), bigUsd(null), bigUsd(-267e6), bigUsd(215.938e9)])
      .toEqual(['No data', '$1,349.81', 'No data', '−$267.0M', '$215.9B'])
  })
})

describe('weekly mood', () => {
  it('weights each day by its headlines', () => {
    expect(weekMood([day('2026-12-24', 8, 1), day('2026-12-23', 5, 9)])).toBeCloseTo(5.3)
  })
  it('keeps the two weeks apart, seven days each', () => {
    const daily = [...week(11, 4), ...week(18, 7)]
    expect([weekMood(daily), weekMood(daily, 1), weekMood(daily, 2)]).toEqual([7, 4, null])
  })
  it('has no answer without news', () => expect(weekMood([])).toBeNull())
  it('names a mood by the number on screen, so 6.16 (shown as 6.2) is good', () => {
    expect([6.16, 6.14, 5.36, 5.34].map(moodWord)).toEqual(['good', 'mixed', 'mixed', 'poor'])
  })
})

describe('the summary sentence', () => {
  const up = [100, 1, 1, 1, 1, 110]
  it('gives price, mood and direction', () => {
    expect(summarise('Micron', up, [...week(11, 4), ...week(18, 7)]))
      .toBe('Micron rose 10.0% in a week. News was good at 7.0 out of 10, better than the week before.')
    expect(summarise('Micron', [110, 1, 1, 1, 1, 100], [...week(11, 7), ...week(18, 4)]))
      .toBe('Micron fell 9.1% in a week. News was poor at 4.0 out of 10, worse than the week before.')
  })
  it('does not call a flat price or a tiny mood shift a move', () => {
    expect(summarise('X', [100, 1, 1, 1, 1, 100.01], [...week(11, 6), ...week(18, 6.1)]))
      .toBe('X ended the week where it started. News was mixed at 6.1 out of 10, about the same as the week before.')
  })
  it('copes with missing history, missing news and a failed request', () => {
    expect(summarise('X', [100], week(18, 6))).toBe('News was mixed at 6.0 out of 10.')
    expect(summarise('X', up, [])).toBe('X rose 10.0% in a week. There is no scored news for it yet.')
    expect(summarise('X', up, undefined)).toBe('X rose 10.0% in a week.')
  })
  it('needs enough closes to measure a change', () => expect(change([1, 2], 5)).toBeNull())
})

describe('can you trust it?', () => {
  const acc = (total, correct, baseline, previous) =>
    ({ total, correct, accuracy: total ? correct / total : null, baseline_accuracy: baseline, previous })
  it('claims nothing from too few results, and shows the old record', () => {
    const text = trustAnswer(acc(0, 0, null, acc(99, 36, 0.556)))
    expect(text).toMatch(/^Too early to say/)
    expect(text).toContain('36 of 99 calls right on this stock (36%)')
    expect(text).toContain('56%')
    expect(trustAnswer(acc(1, 1, 1, null))).toContain('1 result so far')
  })
  it('only sounds positive when it beats the baseline; a tie does not count', () => {
    expect(trustAnswer(acc(50, 30, 0.52))).toMatch(/^It is ahead/)
    expect(trustAnswer(acc(50, 26, 0.52))).toMatch(/^Not yet/)
    expect(trustAnswer(acc(50, 20, 0.52))).toMatch(/^Not yet/)
  })
})

describe('AI answers', () => {
  afterEach(() => vi.unstubAllGlobals())
  const stream = chunks => vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
    start(c) { chunks.forEach(x => c.enqueue(new TextEncoder().encode(x))); c.close() },
  })))
  it('joins pieces even when a message is split between network chunks', async () => {
    stream(['data: {"text":"Hel', 'lo"}\n\ndata: {"text":" there"}\n\n', 'data: [DONE]\n\n'])
    let out = ''
    await askAi('SPY', 'q', t => { out += t })
    expect(out).toBe('Hello there')
  })
  it('treats the server’s error text as a failure, not an answer', async () => {
    stream(['data: {"text":"[Error generating response]"}\n\n'])
    await expect(askAi('SPY', 'q', () => {})).rejects.toThrow()
  })
})

describe('gaps in mood history', () => {
  it('breaks a line where values are missing', () => {
    expect(lines([null, 1, 2, null, 3], i => i, v => v)).toEqual(['1.0,1.0 2.0,2.0', '4.0,3.0'])
  })
  it('finds stretches longer than a week, and ignores a quiet weekend', () => {
    const on = (...dates) => dates.map(date => ({ date }))
    expect(moodGaps(on('2026-08-04', '2026-08-05', '2026-09-10', '2026-09-13'))).toEqual([['2026-08-05', '2026-09-10']])
    expect(moodGaps(on('2026-10-28', '2026-11-04'))).toEqual([]) // seven days across a clock change
    expect(moodGaps([])).toEqual([])
  })
})
