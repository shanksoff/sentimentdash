import { corr } from '../lib/record'
import { useWidth } from './helpers'

/** Estimates with their 95% ranges on one scale. rows: [{ name, r, low, high }] */
export default function RangePlot({ rows, label }) {
  const [ref, w] = useWidth()
  const rowH = 76
  const h = rows.length * rowH + 30
  const lo = Math.min(-0.1, ...rows.map(r => r.low)) - 0.03
  const hi = Math.max(0.5, ...rows.map(r => r.high)) + 0.03
  const x = v => 8 + ((v - lo) / (hi - lo)) * (w - 16)
  return (
    <svg ref={ref} className="chart" style={{ height: h }} role="img"
      aria-label={`${label}. ${rows.map(r => `${r.name}: ${corr(r.r)}, likely between ${corr(r.low)} and ${corr(r.high)}`).join('. ')}.`}>
      {w > 0 && <>
        <line x1={x(0)} x2={x(0)} y1="0" y2={h - 26} stroke="var(--line)" strokeWidth="2" />
        <text x={x(0)} y={h - 6} textAnchor="middle">No link</text>
        <text x={w} y={h - 6} textAnchor="end">Stronger link</text>
        {rows.map((r, i) => {
          const y = i * rowH + 50
          return (
            <g key={r.name}>
              <text className="map-label" x={x(0) + 12} y={y - 24}>{r.name}</text>
              <line x1={x(r.low)} x2={x(r.high)} y1={y} y2={y} stroke="var(--accent)" strokeWidth="10" strokeLinecap="round" opacity="0.35" />
              <circle cx={x(r.r)} cy={y} r="9" fill="var(--accent)" />
              <text className="map-label" x={x(r.high) + 16} y={y + 5} textAnchor={x(r.high) + 60 > w ? 'end' : 'start'}
                dx={x(r.high) + 60 > w ? -24 : 0} dy={x(r.high) + 60 > w ? 22 : 0}>{corr(r.r)}</text>
            </g>
          )
        })}
      </>}
    </svg>
  )
}
