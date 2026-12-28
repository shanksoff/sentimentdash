import { round1, shortDate, signedPct } from '../lib/format'
import { useWidth } from './helpers'
import Numbers from './Numbers'

/** One dot per day: news mood across, the next day's price change up. */
export default function ScatterChart({ points, slope, intercept, height = 240 }) {
  const [ref, w] = useWidth()
  const right = 52
  const xs = points.map(p => p.sentiment)
  const x0 = Math.min(...xs) - 0.2
  const x1 = Math.max(...xs) + 0.2
  const max = Math.max(...points.map(p => Math.abs(p.next_return)), 0.5) * 1.1
  const x = v => ((v - x0) / (x1 - x0)) * (w - right)
  const y = v => ((height - 42) / 2) * (1 - v / max) + 10
  const fit = v => intercept + slope * v

  return (
    <div>
      <svg ref={ref} className="chart" style={{ height }} role="img" aria-label={`${points.length} days, comparing news mood with the next day’s price change`}>
        {w > 0 && <>
          {[max, 0, -max].map(v => (
            <g key={v}>
              <line x1="0" x2={w - right + 4} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth={v ? 1 : 2} />
              <text x={w} y={y(v) + 4} textAnchor="end">{signedPct(v)}</text>
            </g>
          ))}
          {slope != null && <line x1={x(x0)} x2={x(x1)} y1={y(fit(x0))} y2={y(fit(x1))} stroke="var(--accent)" strokeWidth="2" strokeDasharray="7 6" />}
          {points.map(p => <circle key={p.date} cx={x(p.sentiment)} cy={y(p.next_return)} r="6" fill="var(--ink)" fillOpacity="0.6" />)}
          <text x="0" y={height - 4}>Worse news</text>
          <text x={w - right} y={height - 4} textAnchor="end">Better news</text>
        </>}
      </svg>
      <Numbers head={['Date', 'Mood', 'Next day']} rows={points.map(p => [shortDate(p.date), round1(p.sentiment).toFixed(1), signedPct(p.next_return)]).reverse()} />
    </div>
  )
}
