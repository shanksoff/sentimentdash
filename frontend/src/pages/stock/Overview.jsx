import { shortDate, longDate } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import Load from '../../ui/Load'
import AiBriefing from './AiBriefing'

const scoreColor = s => `var(--score-${s >= 7 ? 'good' : s >= 4 ? 'mixed' : 'poor'})`
const isWeb = url => /^https?:\/\//i.test(url ?? '')

function Headline({ item }) {
  return (
    <li className="headline">
      <span className="score" style={{ background: scoreColor(item.score) }}>
        <span className="sr-only">Mood </span>{item.score}<span className="sr-only"> out of 10</span>
      </span>
      <div>
        <h3>{isWeb(item.url) ? <a href={item.url} target="_blank" rel="noreferrer">{item.headline}</a> : item.headline}</h3>
        <p className="small muted">{shortDate(item.published_at)}{item.source && ` · ${item.source}`}</p>
        {item.summary && <p className="small" style={{ marginTop: 4 }}>{item.summary}</p>}
      </div>
    </li>
  )
}

export default function Overview({ symbol, name, day, onClearDay }) {
  const request = useApi(`/api/headlines/${symbol}${day ? `?date=${day}` : ''}`)
  return (
    <div className="grid">
      <section className="c8 stack" aria-labelledby="news-title">
        <div className="row between">
          <h2 id="news-title">{day ? `Headlines from ${longDate(day)}` : 'Headlines behind the mood'}</h2>
          {day && <button className="button" onClick={onClearDay}>Show latest</button>}
        </div>
        <p className="small muted">The strongest scores first. AI gives each headline a score from 1 (bad news) to 10 (good news), with its reason.</p>
        <Load request={request} what="the headlines" height={420}>
          {items => (items.length
            ? <ul>{items.map(item => <Headline key={item.url} item={item} />)}</ul>
            : <p className="muted">No headlines are stored for {day ? 'this day. Articles are deleted after 30 days, but the daily score is kept.' : `${name} yet. New ones are scored every night.`}</p>)}
        </Load>
      </section>
      <AiBriefing key={symbol} symbol={symbol} />
    </div>
  )
}
