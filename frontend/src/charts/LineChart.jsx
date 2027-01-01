import { shortDate } from '../lib/format'
import { lines, useWidth } from './helpers'
import Numbers from './Numbers'

const RIGHT = 56

/**
 * One or more lines over time.
 * series: [{ name, values, color, dash, thin, legend: false }] · refs: [{ y, label }] · band: [low, high]
 */
export default function LineChart({ label, dates, series, format, axis = format, refs = [], band, range, height = 240 }) {
  const [ref, w] = useWidth()
  const all = series.flatMap(s => s.values).filter(v => v != null)
  if (all.length < 2) return <p className="muted">Not enough history to draw this yet.</p>

  const extra = [...refs.map(r => r.y), ...(band ?? [])]
  const [lo, hi] = range ?? [Math.min(...all, ...extra), Math.max(...all, ...extra)]
  const x = i => (i * (w - RIGHT)) / (dates.length - 1)
  const y = v => 10 + (height - 42) * (1 - (v - lo) / (hi - lo || 1))
  const ticks = refs.length ? refs : [{ y: hi }, { y: lo }]
  const shown = series.filter(s => s.legend !== false)
  const first = series[0].values.filter(v => v != null)

  return (
    <div>
      <svg ref={ref} className="chart" style={{ height }} role="img"
        aria-label={`${label}. ${shortDate(dates[0])} to ${shortDate(dates.at(-1))}. Latest ${format(first.at(-1))}, lowest ${format(Math.min(...first))}, highest ${format(Math.max(...first))}.`}>
        {w > 0 && <>
          {band && <rect x="0" width={w - RIGHT} y={y(band[1])} height={y(band[0]) - y(band[1])} fill="var(--inset)" />}
          {ticks.map(t => (
            <g key={t.y}>
              <line x1="0" x2={w - RIGHT + 4} y1={y(t.y)} y2={y(t.y)} stroke="var(--line)" />
              <text x={w} y={y(t.y) + 4} textAnchor="end">{t.label ?? axis(t.y)}</text>
            </g>
          ))}
          {series.flatMap(s => lines(s.values, x, y).map((line, i) => (
            <polyline key={`${s.name} ${i}`} points={line} fill="none" stroke={s.color}
              strokeWidth={s.thin ? 1.5 : 3} strokeDasharray={s.dash} strokeLinejoin="round" strokeLinecap="round" />
          )))}
          <text x="0" y={height - 4}>{shortDate(dates[0])}</text>
          <text x={w - RIGHT} y={height - 4} textAnchor="end">{shortDate(dates.at(-1))}</text>
        </>}
      </svg>
      {shown.length > 1 && (
        <p className="row small muted" style={{ marginTop: 8 }}>
          {shown.map(s => (
            <span key={s.name} className="row" style={{ gap: 6 }}>
              <svg width="22" height="8" aria-hidden="true"><line x1="0" x2="22" y1="4" y2="4" stroke={s.color} strokeWidth={s.thin ? 1.5 : 3} strokeDasharray={s.dash} /></svg>
              {s.name}
            </span>
          ))}
        </p>
      )}
      <Numbers head={['Date', ...series.map(s => s.name)]}
        rows={dates.map((d, i) => [shortDate(d), ...series.map(s => (s.values[i] == null ? '–' : format(s.values[i])))])
          .filter(r => r.slice(1).some(c => c !== '–')).reverse()} />
    </div>
  )
}
