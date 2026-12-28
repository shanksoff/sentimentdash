import { useState } from 'react'

/** The same data as a table, for screen readers and anyone who wants exact values. */
export default function Numbers({ head, rows }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="numbers" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Show the numbers</summary>
      {open && (
        <div className="scroll" tabIndex={0} role="region" aria-label="Chart data">
          <table className="table small">
            <thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{rows.map(r => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </details>
  )
}
