export const round1 = v => Math.round(v * 10) / 10
export const arrow = v => (v > 0 ? '↑' : v < 0 ? '↓' : '→')
export const tone = v => (v > 0 ? 'up' : v < 0 ? 'down' : 'muted')

export const usd = v =>
  v == null ? 'No data' : `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Whole dollars for chart axes, cents only for cheap stocks. */
export const axisUsd = v => `$${v.toFixed(v < 100 ? 1 : 0)}`

/** 4.96 → "+5.0%", −0.04 → "0.0%". Uses a real minus sign. */
export function signedPct(v) {
  const r = round1(v)
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(1)}%`
}

export function bigUsd(v) {
  if (v == null) return 'No data'
  const a = Math.abs(v)
  const [n, unit] = a >= 1e12 ? [a / 1e12, 'T'] : a >= 1e9 ? [a / 1e9, 'B'] : [a / 1e6, 'M']
  return `${v < 0 ? '−' : ''}$${n.toFixed(1)}${unit}`
}

// Dates arrive as YYYY-MM-DD; noon keeps them on the right day in every time zone
export const toDate = d => new Date(`${String(d).slice(0, 10)}T12:00:00`)
export const shortDate = d => toDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
export const longDate = d => toDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
