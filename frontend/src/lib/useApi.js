import { useEffect, useState } from 'react'

const LOADING = { data: null, error: null, loading: true }

/** GET some JSON. Pass null to skip. A new url drops the previous answer. */
export function useApi(url) {
  const [state, setState] = useState({ url: null, ...LOADING })

  useEffect(() => {
    if (!url) return
    const ctrl = new AbortController()
    fetch(url, { signal: ctrl.signal })
      .then(async res => {
        const body = await res.json().catch(() => null)
        if (!res.ok) throw new Error(typeof body?.detail === 'string' ? body.detail : 'The server did not answer.')
        setState({ url, data: body, error: null, loading: false })
      })
      .catch(err => {
        if (ctrl.signal.aborted) return
        const message = err instanceof TypeError ? 'The server could not be reached.' : err.message
        setState({ url, data: null, error: message, loading: false })
      })
    return () => ctrl.abort()
  }, [url])

  return state.url === url ? state : LOADING
}
