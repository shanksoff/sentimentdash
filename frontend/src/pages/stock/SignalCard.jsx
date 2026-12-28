import Load from '../../ui/Load'
import { trustAnswer } from '../../lib/trust'
import { useApi } from '../../lib/useApi'

const SIGNAL = {
  Watch: ['↑', 'Leaning up', 'var(--up)'],
  Hold: ['→', 'Unclear', 'var(--muted)'],
  Avoid: ['↓', 'Leaning down', 'var(--down)'],
}

const INPUT = {
  RSI: 'Overbought level (RSI)',
  'MACD Hist': 'Momentum trend (MACD)',
  '5d Momentum': '5-day price change',
  '10d Momentum': '10-day price change',
  Volatility: 'Volatility',
  '%B (BB position)': 'Position in price band',
  Sentiment: 'News mood',
}

function Signal({ data }) {
  if (data.error) return <p className="muted">There isn’t enough price history to judge this stock yet.</p>
  const [arrow, text, color] = SIGNAL[data.signal]
  const chance = Math.round(data.prob_up * 100)
  // Top three inputs, and always news mood: it is the question this project asks
  const mood = data.feature_importance.find(f => f.name === 'Sentiment')
  const inputs = data.feature_importance.slice(0, 3)
  if (mood && !inputs.includes(mood)) inputs.push(mood)

  return (
    <>
      <p className="signal" style={{ color }}><span aria-hidden="true">{arrow} </span>{text}</p>
      <p>{chance}% chance of a rise over the next {data.horizon_days} trading days.</p>
      <span className="bar" aria-hidden="true"><i style={{ width: `${chance}%`, background: color }} /></span>
      <h3 style={{ marginTop: 8 }}>What it looked at most</h3>
      <ul className="small stack" style={{ gap: 6 }}>
        {inputs.map(f => (
          <li key={f.name} className="row between"><span>{INPUT[f.name] ?? f.name}</span><span className="strong">{Math.round(f.importance * 100)}%</span></li>
        ))}
      </ul>
    </>
  )
}

export default function SignalCard({ symbol }) {
  const prediction = useApi(`/api/prediction/${symbol}`)
  const accuracy = useApi(`/api/prediction-accuracy/${symbol}`)
  return (
    <section className="surface c4" aria-labelledby="signal-title">
      <h2 id="signal-title">What the model thinks</h2>
      <Load request={prediction} what="the signal" height={190}>{data => <Signal data={data} />}</Load>
      <div className="inset stack" style={{ gap: 4 }}>
        <h3>Can you trust it?</h3>
        <Load request={accuracy} what="the track record" height={60}>{acc => <p className="small">{trustAnswer(acc)}</p>}</Load>
      </div>
    </section>
  )
}
