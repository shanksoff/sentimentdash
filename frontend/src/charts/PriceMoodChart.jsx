import { useId, useState } from 'react'
import { axisUsd, round1, shortDate, toDate, usd } from '../lib/format'
import { moodColor, moodWord } from '../lib/mood'
import { moodGaps, useWidth } from './helpers'
import Numbers from './Numbers'

const H = 350
const RIGHT = 60
const PRICE_H = 240
const MOOD_BASE = 326
const DAY = 86400000

/**
 * Price line above daily mood bars on one time axis.
 * Click or tap a bar to choose that day; the buttons below do the same by keyboard.
 */
export default function PriceMoodChart({ prices, daily, name, selected, onSelect }) {
  const [ref, w] = useWidth()
  const [hover, setHover] = useState(null)
  const fill = useId()

  const start = +toDate(prices[0].date)
  const moods = daily.filter(d => +toDate(d.date) >= start).sort((a, b) => a.date.localeCompare(b.date))
  const end = Math.max(+toDate(prices.at(-1).date), moods.length ? +toDate(moods.at(-1).date) : 0)

  const closes = prices.map(p => p.close)
  const lo = Math.min(...closes)
  const hi = Math.max(...closes)
  const plot = w - RIGHT
  const x = d => 6 + ((+toDate(d) - start) / (end - start || 1)) * (plot - 12)
  const y = v => 14 + (PRICE_H - 24) * (1 - (v - lo) / (hi - lo || 1))
  const bar = Math.max(2, Math.min(18, (plot / ((end - start) / DAY + 1)) * 0.64))
  const color = closes.at(-1) >= closes[0] ? 'var(--up)' : 'var(--down)'
  const line = prices.map(p => `${x(p.date).toFixed(1)},${y(p.close).toFixed(1)}`).join(' ')

  const nearest = (list, clientX, box) =>
    list.reduce((best, d) => (Math.abs(x(d.date) - (clientX - box.left)) < Math.abs(x(best.date) - (clientX - box.left)) ? d : best), list[0])
  const onMove = e => setHover(nearest(prices, e.clientX, e.currentTarget.getBoundingClientRect()))
  const onClick = e => {
    if (!moods.length) return
    const day = nearest(moods, e.clientX, e.currentTarget.getBoundingClientRect()).date
    onSelect(day === selected ? null : day)
  }

  const at = moods.findIndex(m => m.date === selected)
  const chosen = moods[at]
  const step = by => onSelect(moods[at === -1 ? moods.length - 1 : at + by].date)
  const shown = hover && w ? hover : null
  const shownMood = shown && moods.find(m => m.date === shown.date)

  return (
    <div>
      <svg ref={ref} className="chart" style={{ height: H, cursor: moods.length ? 'pointer' : 'default', touchAction: 'pan-y' }} role="img"
        aria-label={`${name} price from ${usd(closes[0])} on ${shortDate(prices[0].date)} to ${usd(closes.at(-1))} on ${shortDate(prices.at(-1).date)}, with daily news mood below.`}
        onPointerMove={onMove} onPointerLeave={() => setHover(null)} onClick={onClick}>
        {w > 0 && <>
          <defs>
            <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor={color} stopOpacity="0.22" /><stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width={w} height={H} fill="transparent" />
          {[hi, (hi + lo) / 2, lo].map(v => (
            <g key={v}>
              <line x1="0" x2={plot} y1={y(v)} y2={y(v)} stroke="var(--line)" />
              <text x={w} y={y(v) + 4} textAnchor="end">{axisUsd(v)}</text>
            </g>
          ))}
          <polygon fill={`url(#${fill})`} points={`${x(prices[0].date)},${PRICE_H} ${line} ${x(prices.at(-1).date)},${PRICE_H}`} />
          <polyline points={line} fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" />
          {moods.map(m => {
            const h = 8 + (58 * (m.score - 1)) / 9
            return <rect key={m.date} x={x(m.date) - bar / 2} y={MOOD_BASE - h} width={bar} height={h} rx={Math.min(5, bar / 2)}
              fill={moodColor(m.score)} opacity={selected && m.date !== selected ? 0.35 : 1} />
          })}
          {moodGaps(moods).map(([from, to]) => {
            const [a, b] = [x(from) + bar, x(to) - bar]
            return (
              <g key={from}>
                <line x1={a} x2={b} y1={MOOD_BASE - 1} y2={MOOD_BASE - 1} stroke="var(--muted)" strokeDasharray="2 4" />
                {b - a > 100 && <text x={(a + b) / 2} y={MOOD_BASE - 22} textAnchor="middle">No mood data</text>}
              </g>
            )
          })}
          {moods.length > 0 && x(moods[0].date) > 190 &&
            <text x={x(moods[0].date) - bar - 8} y={MOOD_BASE - 22} textAnchor="end">Mood history starts here</text>}
          {shown && <>
            <line x1={x(shown.date)} x2={x(shown.date)} y1="8" y2={MOOD_BASE} stroke="var(--muted)" strokeDasharray="2 4" />
            <circle cx={x(shown.date)} cy={y(shown.close)} r="5" fill={color} stroke="var(--card)" strokeWidth="2" />
          </>}
          <text x="0" y={H - 4}>{shortDate(prices[0].date)}</text>
          <text x={plot} y={H - 4} textAnchor="end">{shortDate(new Date(end).toLocaleDateString('en-CA'))}</text>
        </>}
      </svg>

      <div className="row between" style={{ marginTop: 10, minHeight: 44 }}>
        {shown ? (
          // Mouse-only extra; the table has the same values
          <p className="small" aria-hidden="true">
            {shortDate(shown.date)}: {usd(shown.close)}{shownMood && `, mood ${round1(shownMood.score).toFixed(1)}`}
          </p>
        ) : <p className="small muted" role="status">
          {chosen ? `${shortDate(chosen.date)}: ${moodWord(chosen.score)} news, mood ${round1(chosen.score).toFixed(1)} from ${chosen.count} headline${chosen.count === 1 ? '' : 's'}`
            : moods.length ? 'Bars show daily news mood. Select one to see that day’s headlines.' + (moodGaps(moods).length ? ' Dotted stretches have no mood data.' : '') : 'No scored news in this period.'}
        </p>}
        {moods.length > 0 && (
          <div className="row">
            <button className="button" onClick={() => step(-1)} disabled={at === 0}>Earlier day</button>
            <button className="button" onClick={() => step(1)} disabled={at === moods.length - 1}>Later day</button>
          </div>
        )}
      </div>
      <Numbers head={['Date', 'Close', 'Mood', 'Headlines']}
        rows={[...new Set([...prices, ...moods].map(d => d.date))].sort().reverse().map(d => {
          const m = moods.find(q => q.date === d)
          const p = prices.find(q => q.date === d)
          return [shortDate(d), p ? usd(p.close) : '–', m ? round1(m.score).toFixed(1) : '–', m?.count ?? '–']
        })} />
    </div>
  )
}
