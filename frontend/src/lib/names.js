// Everyday names for the tracked stocks; Yahoo's legal names are long
const NAMES = {
  SPY: 'S&P 500 fund', NVDA: 'NVIDIA', AAPL: 'Apple', MSFT: 'Microsoft', AMZN: 'Amazon', GOOGL: 'Alphabet', GOOG: 'Alphabet (class C)',
  AVGO: 'Broadcom', META: 'Meta', TSLA: 'Tesla', WMT: 'Walmart', 'BRK-B': 'Berkshire Hathaway', LLY: 'Eli Lilly', JPM: 'JPMorgan',
  MU: 'Micron', AMD: 'AMD', XOM: 'Exxon Mobil', V: 'Visa', INTC: 'Intel', ORCL: 'Oracle', JNJ: 'Johnson & Johnson', COST: 'Costco',
  MA: 'Mastercard', CAT: 'Caterpillar', BAC: 'Bank of America', NFLX: 'Netflix',
}

/** A stock added later falls back to its legal name, minus the "Inc." */
export const stockName = (symbol, legal) =>
  NAMES[symbol] ?? legal?.replace(/,? (Inc\.?|Corporation|Company|plc|& Co\.?|N\.V\.)$/i, '') ?? symbol
