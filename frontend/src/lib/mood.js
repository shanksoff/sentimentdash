import { round1, toDate } from './format'

export const MOOD_GOOD = 6.2
export const MOOD_MIXED = 5.4

export const moodWord = v => (round1(v) >= MOOD_GOOD ? 'good' : round1(v) >= MOOD_MIXED ? 'mixed' : 'poor')
export const moodColor = v => `var(--mood-${moodWord(v)})`

const DAY = 86400000

/** Average mood over seven days, weighted by headlines. `weeksAgo` 0 ends on the latest day with news. */
export function weekMood(daily, weeksAgo = 0) {
  if (!daily?.length) return null
  const latest = Math.max(...daily.map(d => +toDate(d.date)))
  const end = latest - weeksAgo * 7 * DAY + DAY / 2 // half a day of slack for clock changes
  const days = daily.filter(d => +toDate(d.date) <= end && +toDate(d.date) > end - 7 * DAY)
  const n = days.reduce((sum, d) => sum + d.count, 0)
  return n ? days.reduce((sum, d) => sum + d.score * d.count, 0) / n : null
}

/** Percent change over the last `sessions` closes. */
export function change(closes, sessions) {
  if (closes.length <= sessions) return null
  return (closes.at(-1) / closes.at(-1 - sessions) - 1) * 100
}

/** The one-sentence answer at the top of a stock page. */
export function summarise(name, closes, daily) {
  const parts = []
  const move = change(closes, 5)
  if (move != null) {
    const r = round1(move)
    parts.push(r === 0 ? `${name} ended the week where it started.`
      : `${name} ${r > 0 ? 'rose' : 'fell'} ${Math.abs(r).toFixed(1)}% in a week.`)
  }
  if (!daily) return parts.join(' ') // mood failed to load: say nothing about it
  const now = weekMood(daily)
  if (now == null) {
    parts.push('There is no scored news for it yet.')
  } else {
    const before = weekMood(daily, 1)
    const diff = before == null ? null : round1(round1(now) - round1(before))
    const versus = diff == null ? '' : Math.abs(diff) <= 0.1 ? ', about the same as the week before'
      : diff > 0 ? ', better than the week before' : ', worse than the week before'
    parts.push(`News was ${moodWord(now)} at ${round1(now).toFixed(1)} out of 10${versus}.`)
  }
  return parts.join(' ')
}
