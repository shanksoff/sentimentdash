import MonthBars from '../../charts/MonthBars'
import RangePlot from '../../charts/RangePlot'
import { longDate } from '../../lib/format'
import { stockName } from '../../lib/names'
import { corr, count, flattering, linkFinding, recordHeadline, whole } from '../../lib/record'
import { useApi } from '../../lib/useApi'
import Layout from '../../ui/Layout'
import Link from '../../ui/Link'
import Load from '../../ui/Load'

function Bar({ label, value, color }) {
  return (
    <li>
      <p className="row between" style={{ flexWrap: 'nowrap' }}><span>{label}</span><span className="strong" style={{ fontSize: 24 }}>{whole(value)}</span></p>
      <span className="bar" aria-hidden="true" style={{ height: 26, marginTop: 6 }}><i style={{ width: whole(value), background: color }} /></span>
    </li>
  )
}

const span = v => `${longDate(v.from)} to ${longDate(v.to)} ${v.to.slice(0, 4)}`

function Approaches({ first }) {
  return (
    <section className="surface c8" aria-labelledby="approaches">
      <h2 id="approaches">How often each approach was right</h2>
      <ul className="stack" style={{ gap: 18 }}>
        {first.recorded && <Bar label="First model, as recorded at the time" value={first.recorded.accuracy} color="var(--mood-mixed)" />}
        <Bar label="First model, checked against stored prices" value={first.accuracy} color="var(--accent)" />
        <Bar label="Always guessing the more common direction" value={first.baseline_accuracy} color="var(--ink)" />
      </ul>
      <p className="small muted">
        {count(first.total)} calls on {first.stocks.length} stocks, {span(first)}, counting one per stock per trading day.
        “Unclear” signals make no call, so they aren’t counted. Calls overlap in time, so small differences mean little.
      </p>
    </section>
  )
}

function Error({ first }) {
  const { recorded } = first
  return (
    <section className="surface c4" aria-labelledby="error">
      <h2 id="error">The error I found</h2>
      {recorded?.changed > 0 ? <>
        <p>{count(recorded.changed)} of {count(recorded.total)} results didn’t match the prices they were judged on. {count(flattering(first))} of those had made the model look better than it was.</p>
        <p>I couldn’t trace how they were stored wrong. So every result now keeps the two prices behind it, and anyone can check it.</p>
      </> : <p>Every stored result matches the prices it was judged on.</p>}
      <h2 style={{ marginTop: 8 }}>What else changed</h2>
      <ul className="stack" style={{ gap: 10 }}>
        <li>The signal now uses the latest closing price. It was using one five days old.</li>
        <li>Accuracy always appears next to a simple guess.</li>
        <li>Old and new results are never mixed.</li>
      </ul>
    </section>
  )
}

function Current({ now, second }) {
  return (
    <section className="surface c12" aria-labelledby="current">
      <h2 id="current">The current model</h2>
      {now ? <>
        <p><span className="figure">{whole(now.accuracy)}</span> <span className="muted">right, against {whole(now.baseline_accuracy)} for a simple guess</span></p>
        <p className="muted">{count(now.correct)} of {count(now.total)} calls, {span(now)}. {now.total < 200 && 'That is too few to judge it yet.'}</p>
      </> : <p>It started from zero and has no results yet. Each signal is judged five trading days after it is made, so the first ones appear about a week after launch.</p>}
      {second && <p className="small muted">A second version ran for only a few days, until older mood data was recovered and changed what the model learns from. It got {count(second.correct)} of {count(second.total)} calls right ({whole(second.accuracy)}, against {whole(second.baseline_accuracy)} for a simple guess), {span(second)}. Those aren’t counted here.</p>}
    </section>
  )
}

function MoodLink() {
  const request = useApi('/api/mood-link')
  return (
    <section className="surface c12" aria-labelledby="link">
      <Load request={request} what="the news and price comparison" height={260}>
        {data => {
          const finding = linkFinding(data)
          if (!finding) return <><h2 id="link">Does news lead prices, or follow them?</h2><p className="muted">This needs at least ten trading days of scored news.</p></>
          return (
            <div className="grid" style={{ alignItems: 'center' }}>
              <div className="c6 stack">
                <h2 id="link">{finding.title}</h2>
                <p>{finding.text}</p>
                <p className="small muted">
                  Correlation of daily news mood with price change, {longDate(data.from)} to {longDate(data.to)}: {data.same_day.days} trading days across all stocks.
                  The bands are 95% ranges, worked out by resampling whole days because stocks tend to move together. Some weeks are missing: scores used to be deleted after 30 days, and only part of the older ones could be recovered from backups.
                </p>
              </div>
              <div className="c6">
                <RangePlot label="Link between news mood and price change" rows={[{ name: 'Same day', ...data.same_day }, { name: 'Next day', ...data.next_day }]} />
                <p className="sr-only">Same day {corr(data.same_day.r)}, next day {corr(data.next_day.r)}.</p>
              </div>
            </div>
          )
        }}
      </Load>
    </section>
  )
}

function ByStock({ stocks }) {
  const sorted = [...stocks].sort((a, b) => b.accuracy - a.accuracy)
  const beat = stocks.filter(s => s.accuracy > s.baseline_accuracy).length
  return (
    <section className="surface c12" aria-labelledby="by-stock">
      <h2 id="by-stock">It beat a simple guess on {beat} of {stocks.length} stocks</h2>
      <p className="small muted">The first model, best to worst. The dark mark is what always guessing the more common direction scored. With this many stocks, a few good results are expected by luck.</p>
      <ul className="by-stock">
        {sorted.map(s => (
          <li key={s.symbol}>
            <Link to={`/stock/${s.symbol}`} aria-label={`${stockName(s.symbol)}: ${s.correct} of ${s.total} right, ${whole(s.accuracy)}, against ${whole(s.baseline_accuracy)} for a simple guess`}>
              <span className="strong">{s.symbol}</span>
              <span className="mark-bar" aria-hidden="true">
                <span className="bar"><i style={{ width: whole(s.accuracy), background: s.accuracy > s.baseline_accuracy ? 'var(--accent)' : 'var(--mood-mixed)' }} /></span>
                <i className="mark" style={{ left: whole(s.baseline_accuracy) }} />
              </span>
              <span className="end">{whole(s.accuracy)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function RecordPage() {
  const request = useApi('/api/track-record')
  const now = request.data?.versions[request.data.current]
  const first = request.data?.versions.v1
  const head = request.data && recordHeadline(now, first)

  return (
    <Layout section="record" title="Track record | SentimentDash">
      <div className="stack" style={{ gap: 12, padding: '8px 4px 12px' }}>
        <h1 style={{ maxWidth: '21ch' }}>{head?.title ?? 'Track record'}</h1>
        {head && <p className="lead muted">{head.text}</p>}
      </div>
      <div className="grid">
        {request.data ? <>
          {first?.total > 0 && <><Approaches first={first} /><Error first={first} /></>}
          <MoodLink />
          <Current now={now} second={request.data.current !== 'v2' && request.data.versions.v2} />
          {first?.total > 0 && <>
            <section className="surface c12" aria-labelledby="by-month">
              <h2 id="by-month">The first model, month by month</h2>
              <p className="small muted">Share of calls that were right. The dashed line marks 50%, a coin flip.</p>
              <MonthBars months={first.months} />
            </section>
            <ByStock stocks={first.stocks} />
          </>}
        </> : <section className="surface c12"><Load request={request} what="the track record" height={420}>{() => null}</Load></section>}
      </div>
    </Layout>
  )
}
