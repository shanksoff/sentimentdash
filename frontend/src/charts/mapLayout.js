const DOT = 11
const LABEL_H = 15
const CHAR_W = 8.5

const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

/**
 * Places dots and as many ticker labels as fit without touching anything.
 * The most unusual stocks choose first; one without room keeps its dot only.
 */
export function layoutMap(stocks, average, width, height) {
  const reach = Math.ceil(Math.max(...stocks.map(s => Math.abs(s.move)), 1) + 1)
  const moods = stocks.map(s => s.mood)
  const lo = Math.min(...moods, average) - 0.18
  const hi = Math.max(...moods, average) + 0.18
  const x = v => 8 + ((width - 16) * (v + reach)) / (2 * reach)
  const y = v => height * (1 - (v - lo) / (hi - lo))

  const unusual = s => Math.abs(s.move) + 8 * Math.abs(s.mood - average)
  const dots = [...stocks].sort((a, b) => unusual(b) - unusual(a)).map(s => ({ stock: s, x: x(s.move), y: y(s.mood) }))

  const corner = Math.min(195, width / 2 - 4)
  const taken = [
    ...dots.map(d => ({ x: d.x - DOT, y: d.y - DOT, w: 2 * DOT, h: 2 * DOT })),
    { x: 0, y: 0, w: corner, h: 34 }, { x: width - corner, y: 0, w: corner, h: 34 },
    { x: 0, y: height - 34, w: corner, h: 34 }, { x: width - corner, y: height - 34, w: corner, h: 34 },
  ]
  for (const d of dots) {
    const w = d.stock.symbol.length * CHAR_W + 2
    const spots = [
      { dx: 14, dy: 5, anchor: 'start', left: 14 },
      { dx: -14, dy: 5, anchor: 'end', left: -14 - w },
      { dx: 0, dy: -15, anchor: 'middle', left: -w / 2 },
      { dx: 0, dy: 26, anchor: 'middle', left: -w / 2 },
    ]
    for (const s of spots) {
      const box = { x: d.x + s.left, y: d.y + s.dy - 12, w, h: LABEL_H }
      if (box.x < 2 || box.x + w > width - 2 || box.y < 2 || box.y + LABEL_H > height - 2) continue
      if (taken.some(t => overlaps(box, t))) continue
      taken.push(box)
      d.label = { x: d.x + s.dx, y: d.y + s.dy, anchor: s.anchor, box }
      break
    }
  }
  return { dots, reach, zero: x(0), middle: y(average) }
}

/** The dot closest to a point, if it is within a fingertip. */
export function nearestDot(dots, px, py, within = 28) {
  let best = null
  let gap = within
  for (const d of dots) {
    const g = Math.hypot(d.x - px, d.y - py)
    if (g < gap) { best = d; gap = g }
  }
  return best
}
