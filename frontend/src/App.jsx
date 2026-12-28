import { lazy, Suspense } from 'react'
import { usePath } from './lib/router'

const TodayPage = lazy(() => import('./pages/today/TodayPage'))
const StockPage = lazy(() => import('./pages/stock/StockPage'))
const RecordPage = lazy(() => import('./pages/record/RecordPage'))
const HowPage = lazy(() => import('./pages/how/HowPage'))

function Page() {
  const [section, symbol, tab] = usePath().split('/').filter(Boolean)
  if (section === 'stock') return <StockPage symbol={decodeURIComponent(symbol ?? 'SPY').toUpperCase()} tab={tab ?? 'overview'} />
  if (section === 'track-record') return <RecordPage />
  if (section === 'how-it-works') return <HowPage />
  return <TodayPage />
}

export default function App() {
  return <Suspense fallback={null}><Page /></Suspense>
}
