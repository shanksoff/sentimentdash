// The API keeps its original signal codes (Watch / Hold / Avoid). Readers see
// neutral wording that describes the model's view and doesn't sound like advice.
export const SIGNALS = {
  Watch: {
    label: 'Leaning up',
    arrow: '↑',
    color: '#10b981',
    desc:  'The model sees a rise as more likely over the next 5 trading days.',
  },
  Hold: {
    label: 'Unclear',
    arrow: '→',
    color: '#f59e0b',
    desc:  'The model sees no clear direction over the next 5 trading days.',
  },
  Avoid: {
    label: 'Leaning down',
    arrow: '↓',
    color: '#ef4444',
    desc:  'The model sees a fall as more likely over the next 5 trading days.',
  },
}
