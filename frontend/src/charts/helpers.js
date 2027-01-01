import { useLayoutEffect, useState } from 'react'
import { toDate } from '../lib/format'

/** Width of an element in CSS pixels, kept up to date. The element may appear later, or never. */
export function useWidth() {
  const [el, ref] = useState(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [el])
  return [ref, width]
}

/** Turns values into a polyline string, skipping gaps. */
export const points = (values, x, y) =>
  values.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ')

/** One polyline string per unbroken stretch of values, so a line never crosses missing data. */
export function lines(values, x, y) {
  const runs = []
  values.forEach((v, i) => {
    if (v == null) return
    if (i === 0 || values[i - 1] == null) runs.push([])
    runs.at(-1).push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`)
  })
  return runs.map(r => r.join(' '))
}

/** Stretches of more than a week without mood, as [last day before, first day after]. */
export const moodGaps = moods =>
  moods.slice(1).map((m, i) => [moods[i].date, m.date]).filter(([a, b]) => toDate(b) - toDate(a) > 7.5 * 86400000)
