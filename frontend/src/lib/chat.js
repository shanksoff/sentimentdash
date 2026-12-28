/** Ask the AI a question and call onText with each piece of the answer as it arrives. */
export async function askAi(symbol, question, onText, signal) {
  const res = await fetch(`/api/chat/${symbol}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
    signal,
  })
  if (!res.ok || !res.body) throw new Error('No answer')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    buffer += decoder.decode(value, { stream: true })
    const events = buffer.split('\n\n')
    buffer = events.pop()
    for (const event of events) {
      const payload = event.replace(/^data: /, '').trim()
      if (payload === '[DONE]') return
      const { text } = JSON.parse(payload)
      if (text.startsWith('[Error')) throw new Error('No answer')
      onText(text)
    }
  }
}
