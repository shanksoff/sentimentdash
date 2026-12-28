import { useEffect, useRef, useState } from 'react'
import { askAi } from '../../lib/chat'
import { useApi } from '../../lib/useApi'
import Load from '../../ui/Load'

const QUESTIONS = [
  'What is the good news?',
  'What are the main risks?',
  'Does the news mood match the price?',
  'What would change this signal?',
]

function Ask({ symbol }) {
  const [asked, setAsked] = useState(null)
  const [answer, setAnswer] = useState('')
  const [state, setState] = useState('idle') // idle | busy | failed
  const ctrl = useRef(null)
  useEffect(() => () => ctrl.current?.abort(), [])

  const ask = async question => {
    ctrl.current = new AbortController()
    setAsked(question)
    setAnswer('')
    setState('busy')
    try {
      await askAi(symbol, question, text => setAnswer(a => a + text), ctrl.current.signal)
      setState('idle')
    } catch {
      if (!ctrl.current.signal.aborted) setState('failed')
    }
  }

  return (
    <div className="stack" style={{ gap: 10 }}>
      <h3>Ask about this stock</h3>
      <div className="row" style={{ gap: 8 }}>
        {QUESTIONS.map(q => <button key={q} className="button" disabled={state === 'busy'} onClick={() => ask(q)}>{q}</button>)}
      </div>
      {asked && (
        <div className="inset" aria-live="polite" aria-busy={state === 'busy'}>
          <p className="strong">{asked}</p>
          <p className="answer">{state === 'failed' ? 'The AI could not answer that. Please try again later.' : answer || 'Thinking…'}</p>
        </div>
      )}
    </div>
  )
}

export default function AiBriefing({ symbol }) {
  const request = useApi(`/api/analysis/${symbol}`)
  return (
    <section className="c4 stack" aria-labelledby="ai-title">
      <h2 id="ai-title">AI briefing</h2>
      <Load request={request} what="the AI briefing" height={200}>
        {data => (
          <>
            <p>{data.briefing}</p>
            {data.key_risk && <p className="inset"><span className="strong">Main risk: </span>{data.key_risk}</p>}
            <p className="small muted">
              Written by AI (Gemini) at {new Date(data.generated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. It can be wrong.
            </p>
            <Ask symbol={symbol} />
          </>
        )}
      </Load>
    </section>
  )
}
