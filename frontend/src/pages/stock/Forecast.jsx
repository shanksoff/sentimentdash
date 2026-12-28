import LineChart from '../../charts/LineChart'
import { arrow, axisUsd, round1, shortDate, tone, usd } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import Load from '../../ui/Load'

export default function Forecast({ symbol, prices }) {
  const request = useApi(`/api/forecast/${symbol}`)
  return (
    <Load request={request} what="the forecast" height={300}>
      {({ forecast }) => {
        const last = prices.at(-1).close
        const target = forecast[4] ?? forecast.at(-1)
        const move = round1((target.yhat / last - 1) * 100)
        const past = prices.slice(-20)
        const blank = Array(past.length - 1).fill(null)
        const ahead = key => [...blank, last, ...forecast.map(f => f[key])]
        return (
          <div className="grid">
            <div className="c4 stack">
              <h2>By {shortDate(target.date)}</h2>
              <p className="figure">{usd(target.yhat)}</p>
              <p className={`strong ${tone(move)}`}>{arrow(move)} {Math.abs(move).toFixed(1)}% from the last close</p>
              <p className="muted">The model expects a price between {usd(target.yhat_lower)} and {usd(target.yhat_upper)}, 95 times out of 100. A wide range means low certainty.</p>
              <p className="muted">This is a separate model (ARIMA) from the signal above, so the two can disagree.</p>
            </div>
            <div className="c8">
              <LineChart label="Recent price and forecast" format={usd} axis={axisUsd} height={280}
                dates={[...past.map(p => p.date), ...forecast.map(f => f.date)]}
                series={[
                  { name: 'Price', color: 'var(--ink)', values: [...past.map(p => p.close), ...forecast.map(() => null)] },
                  { name: 'Forecast', color: 'var(--accent)', dash: '7 6', values: ahead('yhat') },
                  { name: 'Range', color: 'var(--accent)', thin: true, values: ahead('yhat_upper') },
                  { name: 'Bottom of range', color: 'var(--accent)', thin: true, legend: false, values: ahead('yhat_lower') },
                ]} />
            </div>
          </div>
        )
      }}
    </Load>
  )
}
