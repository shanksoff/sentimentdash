import { monthName, whole } from '../lib/record'
import Numbers from './Numbers'
import { useWidth } from './helpers'

const H = 260

/** Accuracy per month as bars from zero, with a line at 50%. */
export default function MonthBars({ months }) {
  const [ref, w] = useWidth()
  const top = Math.max(0.65, ...months.map(m => m.accuracy))
  const y = v => H - 28 - (H - 62) * (v / top)
  const slot = w / months.length
  const bar = Math.min(76, slot * 0.66)
  return (
    <div>
      <svg ref={ref} className="chart" style={{ height: H }} role="img"
        aria-label={`Share of calls that were right each month: ${months.map(m => `${monthName(m.month)} ${whole(m.accuracy)}`).join(', ')}.`}>
        {w > 0 && <>
          <line x1="0" x2={w} y1={y(0.5)} y2={y(0.5)} stroke="var(--ink)" strokeWidth="2" strokeDasharray="3 5" />
          {months.map((m, i) => {
            const mid = slot * i + slot / 2
            return (
              <g key={m.month}>
                <rect x={mid - bar / 2} y={y(m.accuracy)} width={bar} height={H - 28 - y(m.accuracy)} rx="10"
                  fill={m.accuracy > 0.5 ? 'var(--accent)' : 'var(--mood-mixed)'} />
                <text className="map-label halo" x={mid} y={y(m.accuracy) - 8} textAnchor="middle">{whole(m.accuracy)}</text>
                <text x={mid} y={H - 6} textAnchor="middle">{monthName(m.month)}</text>
              </g>
            )
          })}
        </>}
      </svg>
      <Numbers head={['Month', 'Right', 'Calls', 'Accuracy']} rows={months.map(m => [`${monthName(m.month)} ${m.month.slice(0, 4)}`, m.correct, m.total, whole(m.accuracy)])} />
    </div>
  )
}
