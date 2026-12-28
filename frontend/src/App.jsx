import { lazy, Suspense } from 'react'
import { usePath } from './lib/router'

// The old dashboard stays at "/" until the new Today page replaces it
const Dashboard = lazy(() => import('./components/Dashboard'))
const StockPage = lazy(() => import('./pages/stock/StockPage'))

export default function App() {
  const [section, symbol, tab] = usePath().split('/').filter(Boolean)
  return (
    <Suspense fallback={null}>
      {section === 'stock'
        ? <StockPage symbol={decodeURIComponent(symbol ?? 'SPY').toUpperCase()} tab={tab ?? 'overview'} />
        : <Dashboard />}
    </Suspense>
  )
}
