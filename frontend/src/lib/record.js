export const whole = v => `${Math.round(v * 100)}%`
export const count = n => n.toLocaleString('en-US')

export const ENOUGH = 200 // calls before the current model gets its own headline

/** Title and opening line, from the numbers. `now` is the current model, `first` the retired one. */
export function recordHeadline(now, first) {
  const compare = v => {
    const gap = Math.round(v.accuracy * 100) - Math.round(v.baseline_accuracy * 100)
    return gap > 0 ? 'better than' : gap < 0 ? 'worse than' : 'no better than'
  }
  if (now?.total >= ENOUGH) {
    return {
      title: `The model is ${compare(now)} a simple guess`,
      text: `It has been right ${whole(now.accuracy)} of the time. Always guessing the more common direction scored ${whole(now.baseline_accuracy)}.`,
    }
  }
  if (!first?.total) return { title: 'The track record starts here', text: 'The first results arrive five trading days after the first signal.' }
  const old = first.recorded
  const drop = old && Math.round(old.accuracy * 100) !== Math.round(first.accuracy * 100)
  return {
    title: `The first model was ${compare(first)} a simple guess`,
    text: drop
      ? `It looked right ${whole(old.accuracy)} of the time. When I re-checked every call against stored prices, the real figure was ${whole(first.accuracy)}.`
      : `It was right ${whole(first.accuracy)} of the time. Always guessing the more common direction scored ${whole(first.baseline_accuracy)}.`,
  }
}

/** How many of the wrongly stored results had flattered the model. */
export const flattering = v => (v.recorded.changed + v.recorded.correct - v.correct) / 2

/** What the mood correlations say, no more strongly than their ranges allow. */
export function linkFinding({ same_day: same, next_day: next }) {
  if (!same || !next) return null
  const share = r => { const p = r * r * 100; return p < 1 ? 'less than 1%' : `about ${Math.round(p)}%` }
  const sure = l => l.low > 0 || l.high < 0
  const title = sure(same) && Math.abs(same.r) > Math.abs(next.high) && Math.abs(same.r) > Math.abs(next.low)
    ? 'News follows prices more than it predicts them'
    : 'No clear pattern between news and prices yet'
  const today = sure(same)
    ? `Mood explains ${share(same.r)} of the same day’s price moves. That fits with news often describing what a price just did.`
    : 'Mood has no clear link with the same day’s price moves.'
  const tomorrow = sure(next)
    ? `For the next day’s move, it explains ${share(next.r)}. That link is faint, too small to rely on, and may not hold up with more data.`
    : 'For the next day’s move, any link could easily be chance.'
  return { title, text: `${today} ${tomorrow}` }
}

export const monthName = m => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'short' })

/** 0.428 → "0.43", −0.1 → "−0.10", −0.001 → "0.00" */
export function corr(v) {
  const r = Math.round(v * 100) / 100
  return `${r < 0 ? '−' : ''}${Math.abs(r).toFixed(2)}`
}
