import { describe, expect, it } from 'vitest'
import { corr, flattering, linkFinding, recordHeadline } from './record'

const v = (total, accuracy, baseline_accuracy, recorded = null) => ({ total, correct: Math.round(total * accuracy), accuracy, baseline_accuracy, recorded })
const first = v(2854, 0.4699, 0.5168, { total: 2854, correct: 1569, accuracy: 0.5498, changed: 662 })

describe('the title', () => {
  it('leads with the corrected first model until the new one has enough calls', () => {
    for (const now of [undefined, v(199, 0.9, 0.5)]) {
      expect(recordHeadline(now, first)).toEqual({
        title: 'The first model was worse than a simple guess',
        text: 'It looked right 55% of the time. When I re-checked every call against stored prices, the real figure was 47%.',
      })
    }
  })
  it('then reports the new model, good or bad, by the figures shown', () => {
    expect(recordHeadline(v(200, 0.58, 0.52), first).title).toBe('The model is better than a simple guess')
    expect(recordHeadline(v(200, 0.45, 0.52), first).title).toBe('The model is worse than a simple guess')
    expect(recordHeadline(v(200, 0.524, 0.516), first).title).toBe('The model is no better than a simple guess')
  })
  it('works with nothing to report', () => {
    expect(recordHeadline(undefined, undefined).title).toBe('The track record starts here')
  })
})

it('counts how many errors flattered the model', () => {
  // 662 changed and the total fell by 228: 445 went from right to wrong, 217 the other way
  expect(flattering({ ...first, correct: 1341 })).toBe(445)
})

describe('news and prices', () => {
  const link = (r, low, high) => ({ r, low, high, n: 400, days: 19 })
  it('describes a strong same-day link and a faint next-day one', () => {
    const f = linkFinding({ same_day: link(0.428, 0.342, 0.511), next_day: link(0.118, 0.022, 0.218) })
    expect(f.title).toBe('News follows prices more than it predicts them')
    expect(f.text).toContain('about 18%')
    expect(f.text).toContain('about 1%')
    expect(f.text).toContain('too small to rely on')
  })
  it('does not claim a next-day link when the range includes zero', () => {
    expect(linkFinding({ same_day: link(0.4, 0.3, 0.5), next_day: link(0.1, -0.05, 0.25) }).text).toContain('could easily be chance')
  })
  it('makes no claim when the ranges overlap or data is missing', () => {
    expect(linkFinding({ same_day: link(0.2, 0.05, 0.35), next_day: link(0.1, -0.1, 0.3) }).title).toMatch(/^No clear pattern/)
    expect(linkFinding({ same_day: null, next_day: null })).toBeNull()
  })
  it('writes correlations with a real minus sign and no negative zero', () => {
    expect([corr(0.428), corr(-0.1), corr(-0.001)]).toEqual(['0.43', '−0.10', '0.00'])
  })
})
