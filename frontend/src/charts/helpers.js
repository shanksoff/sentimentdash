import { useLayoutEffect, useState } from 'react'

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
