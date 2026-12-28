/** Shows a request's placeholder, its error, or its content. `what` finishes "… isn't available". */
export default function Load({ request, what, height = 160, children }) {
  if (request.loading) {
    return <div className="skeleton" style={{ height }} role="status"><span className="sr-only">Loading {what}</span></div>
  }
  if (request.error) {
    return <p role="status" className="muted">We can’t show {what} right now. {request.error} The rest of the page still works.</p>
  }
  return children(request.data)
}
