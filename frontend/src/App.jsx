import { lazy, Suspense } from 'react'
import { usePath } from './lib/router'

const TodayPage = lazy(() => import('./pages/today/TodayPage'))
const StockPage = lazy(() => import('./pages/stock/StockPage'))
// The old dashboard, until "How it works" and "Track record" have replaced the rest of it
const Dashboard = lazy(() => import('./components/Dashboard'))

function Page() {
  const [section, symbol, tab] = usePath().split('/').filter(Boolean)
  if (section === 'stock') return <StockPage symbol={decodeURIComponent(symbol ?? 'SPY').toUpperCase()} tab={tab ?? 'overview'} />
  if (section === 'classic') return <Dashboard />
  return <TodayPage />
}

export default function App() {
  return <Suspense fallback={null}><Page /></Suspense>
}
