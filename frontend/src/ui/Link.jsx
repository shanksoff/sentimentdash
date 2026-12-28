import { navigate } from '../lib/router'

export default function Link({ to, keepScroll, ...props }) {
  const onClick = e => {
    // Let the browser handle "open in new tab" and friends
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(to, { keepScroll })
  }
  return <a href={to} onClick={onClick} {...props} />
}
