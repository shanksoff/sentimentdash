const pct = v => `${Math.round(v * 100)}%`

export const MIN_RESULTS = 20 // fewer than this says nothing either way

/** A plain answer to "can you trust this signal?", from /api/prediction-accuracy. */
export function trustAnswer(acc) {
  if (acc.total >= MIN_RESULTS) {
    const facts = `${acc.correct} of ${acc.total} calls right on this stock (${pct(acc.accuracy)}). ` +
      `Always guessing the more common direction scored ${pct(acc.baseline_accuracy)}.`
    return acc.accuracy > acc.baseline_accuracy
      ? `It is ahead of a simple guess so far: ${facts}`
      : `Not yet. It got ${facts}`
  }
  const start = acc.total
    ? `Too early to say. This version has ${acc.total} result${acc.total === 1 ? '' : 's'} so far.`
    : 'Too early to say. This version is new, and its first results arrive after 5 trading days.'
  const old = acc.previous
  if (!old?.total) return start
  return `${start} The version before it got ${old.correct} of ${old.total} calls right on this stock (${pct(old.accuracy)}), ` +
    `when always guessing the more common direction scored ${pct(old.baseline_accuracy)}.`
}
