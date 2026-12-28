import { useMemo, useState } from 'react'
import { round1, signedPct } from '../lib/format'
import { navigate } from '../lib/router'
import { useWidth } from './helpers'
import { layoutMap, nearestDot } from './mapLayout'

const AXIS = 30
const facts = s => `${s.name}: price ${signedPct(s.move)}, mood ${round1(s.mood).toFixed(1)}`

/** Every stock by weekly price change (across) and news mood (up). */
export default function MoodMap({ stocks, average }) {
  const [ref, w] = useWidth()
  const [near, setNear] = useState(null)
  const h = w && w < 520 ? 430 : 640
  const shown = useMemo(() => stocks.filter(s => s.move != null && s.mood != null), [stocks])
  const map = useMemo(() => (w && shown.length ? layoutMap(shown, average, w, h) : null), [shown, average, w, h])

  if (!shown.length) return <p className="muted">The map appears once there are a week of prices and some scored news.</p>

  const at = e => {
    const box = e.currentTarget.getBoundingClientRect()
    return nearestDot(map.dots, e.clientX - box.left, e.clientY - box.top)?.stock ?? null
  }
  const wide = w >= 520
  const corners = wide
    ? [['Better news, price fell', 'Better news, price rose'], ['Worse news, price fell', 'Worse news, price rose']]
    : [['Price fell', 'Price rose']]

  return (
    <div>
      {/* The nearest dot wins, so crowded ones are still easy to hit. Each dot is also a real link for keyboards. */}
      <svg ref={ref} className="chart map" style={{ height: h + AXIS, cursor: near ? 'pointer' : 'default' }} role="group"
        aria-label={`Map of ${shown.length} stocks by weekly price change and news mood`}
        onPointerMove={e => map && setNear(at(e))} onPointerLeave={() => setNear(null)}
        onClick={e => { const s = !e.defaultPrevented && map && at(e); if (s) navigate(`/stock/${s.symbol}`) }}>
        {map && <>
          <rect width={w} height={h} rx="20" fill="var(--inset)" />
          <line x1={map.zero} x2={map.zero} y1="10" y2={h - 10} stroke="var(--line)" strokeWidth="2" />
          <line x1="10" x2={w - 10} y1={map.middle} y2={map.middle} stroke="var(--line)" strokeWidth="2" />
          {corners.map(([left, right], i) => (
            <g key={left} aria-hidden="true">
              <text x="14" y={i ? h - 13 : 24}>{left}</text>
              <text x={w - 14} y={i ? h - 13 : 24} textAnchor="end">{right}</text>
            </g>
          ))}
          <g aria-hidden="true">
            <text x="2" y={h + 22}>−{map.reach}%</text>
            <text x={map.zero} y={h + 22} textAnchor="middle">No price change</text>
            <text x={w - 2} y={h + 22} textAnchor="end">+{map.reach}%</text>
          </g>
          {map.dots.map(d => (
            <a key={d.stock.symbol} href={`/stock/${d.stock.symbol}`} aria-label={facts(d.stock)}
              onFocus={() => setNear(d.stock)} onBlur={() => setNear(null)}
              onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) { e.stopPropagation(); return } e.preventDefault(); e.stopPropagation(); navigate(`/stock/${(near ?? d.stock).symbol}`) }}>
              <circle cx={d.x} cy={d.y} r={near === d.stock ? 12 : 9} fill={d.stock.move >= 0 ? 'var(--up)' : 'var(--down)'}
                stroke={near === d.stock ? 'var(--ink)' : 'var(--inset)'} strokeWidth={near === d.stock ? 3 : 1.5} />
              {d.label && <text className="map-label" x={d.label.x} y={d.label.y} textAnchor={d.label.anchor}>{d.stock.symbol}</text>}
            </a>
          ))}
        </>}
      </svg>
      <p className="small" aria-hidden="true" style={{ marginTop: 8, minHeight: 21 }}>{near && facts(near)}</p>
    </div>
  )
}
