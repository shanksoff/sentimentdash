import { useSyncExternalStore } from 'react'

// Four routes with no nesting, so the browser's History API is enough.

const subscribe = fn => {
  addEventListener('popstate', fn)
  return () => removeEventListener('popstate', fn)
}

export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname)

export function navigate(to, { keepScroll = false } = {}) {
  if (to === location.pathname) return
  history.pushState(null, '', to)
  dispatchEvent(new PopStateEvent('popstate'))
  if (!keepScroll) scrollTo(0, 0)
}
