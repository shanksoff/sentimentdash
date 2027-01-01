---
version: 1
name: SentimentDash
status: In use. All four pages follow this file.
description: >
  A calm, rounded, data-first dashboard about one question: does news mood say anything about stock prices?
  Soft grey ground, borderless cards with continuous corners, one mint accent, large plain numbers.
  Every page answers one question, and every prediction sits beside its own track record.

colors:            # light / dark
  bg:      { light: "#f5f5f7", dark: "#000000" }   # page
  card:    { light: "#ffffff", dark: "#1c1c1e" }   # raised surface
  inset:   { light: "#f5f5f7", dark: "#2c2c2e" }   # surface inside a card
  raised:  { light: "#ffffff", dark: "#55555a" }   # selected segment of a control
  ink:     { light: "#1d1d1f", dark: "#f5f5f7" }   # text, selected pill
  muted:   { light: "#5f5f65", dark: "#a1a1a8" }   # secondary text
  line:    { light: "#e3e3e8", dark: "#38383c" }   # dividers, grid lines
  accent:  { light: "#00795f", dark: "#00e5b3" }   # links, focus, the model's own line
  up:      { light: "#007a4d", dark: "#30d08c" }   # price rose
  down:    { light: "#c9252d", dark: "#ff6961" }   # price fell
  mood-good:  { light: "#00866b", dark: "#00d1a4" }   # 6.2 and above
  mood-mixed: { light: "#8a8a92", dark: "#8e8e96" }   # 5.4 to 6.1
  mood-poor:  { light: "#d9480f", dark: "#ff9f5a" }   # below 5.4
  score-good:  "#00866b"   # headline score 7-10, white text, both themes
  score-mixed: "#6e6e76"   # 4-6
  score-poor:  "#c2410c"   # 1-3

typography:
  family: '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif'
  numerals: tabular-nums
  title:   { size: "clamp(32px, 4.6vw, 52px)", weight: 700, line: 1.06, tracking: "-0.022em" }
  figure:  { size: 44px, weight: 700, line: 1.05, tracking: "-0.03em" }   # 38px on phones
  signal:  { size: 30px, weight: 700, tracking: "-0.02em" }
  heading: { size: 21px, weight: 650, line: 1.25, tracking: "-0.01em" }
  lead:    { size: 18px, weight: 400, line: 1.5 }
  body:    { size: 16px, weight: 400, line: 1.5 }
  small:   { size: 14px, weight: 400, line: 1.5 }
  chart:   { size: 13px, weight: 500 }   # the smallest text allowed anywhere

radius:            # multiply by 1.55 when the browser supports corner-shape: squircle
  card: 28px       # 24px on phones
  row: 14px
  inset: 16px
  score: 12px
  pill: 99px       # always a true circle, never a squircle

spacing: { card-padding: 24px, card-padding-phone: 18px, gap: 20px, gap-phone: 14px, page-max: 1240px, gutter: "max(16px, 3vw)" }
target: 44px       # minimum height of anything you can press
---

# SentimentDash design

## Overview

**Who it's for.** Recruiters and hiring managers judging a data analyst's work. Curious investors come second.
A visitor should understand the project in 30 seconds and be able to check any claim in two clicks.

**Four rules that settle arguments**

1. **One question per page.** If something doesn't help answer it, it goes elsewhere or behind a tab.
2. **Say the finding, then show the chart.** Titles are conclusions ("Micron fell 12% on mixed news"), not labels ("Market overview").
3. **Never show a prediction without its track record.**
4. **Quiet frame, clear data.** Cards, menus and controls stay neutral. Color belongs to the data.

**Influences.** Apple for corners, soft ground and floating menu. Coinbase for calm cards. Linear for one accent only.

## Pages

| Page | Route | Question | Order of content |
|---|---|---|---|
| **Today** (home) | `/` | What's interesting right now? | Headline, **mood-and-price map**, overall mood, biggest shifts, all stocks |
| **Stock** | `/stock/NVDA` | How is this one doing, and why? | Name, summary sentence, price and mood chart beside the signal, then tabs |
| **Track record** | `/track-record` | Can I trust it? | Finding, accuracy against the baseline, what changed, by month, by stock |
| **How it works** | `/how-it-works` | How was it built? | The nightly steps, limits, author and links |

**The map always comes first on Today.** It is the signature of the site and the first thing people see.

Stock tabs, in order:

- **Overview:** headlines behind the mood, AI briefing and Q&A
- **Forecast:** price forecast with its range
- **Financials:** 52-week position, key ratios, income by year
- **Deep dive:** mood against next-day return, volatility, rolling correlation, trend decomposition, RSI, MACD, Bollinger bands

Every stock and every tab has its own URL, title and link preview.

## Colors

Both themes are equal. Follow the visitor's device setting, and offer a Light / Dark / Auto choice in the footer that is remembered.

- **Accent is for interaction and the model's own output:** links, focus rings, forecast lines. Never use it for a price change.
- **Up and down are for price only.** Always pair them with an arrow or a sign.
- **Mood has its own three colors.** Always show the number or the word "mood" next to them.
- Accent, up and mood-good are close in hue. That is why each one needs its sign, word or shape. Never let two of them meet in one chart without direct labels.
- **Selected state is ink, not accent:** ink background, `bg`-colored text.
- No gradients, except a price line's fill, which fades from 22% to 0%.

Contrast is measured on `bg`, `card` and `inset` in both themes. Text tokens are at least 4.9:1 (the minimum is 4.5:1). Chart colors are at least 3.1:1 (the minimum is 3:1). Measure again before changing a value.

## Typography

- One family. Apple devices get San Francisco and others get Inter. JetBrains Mono is retired: tabular numerals already keep columns aligned.
- Sentence case everywhere. No all-caps labels and no wide letter spacing.
- Keep text under about 66 characters a line.
- Numbers: one decimal for percentages and mood, two for prices, `$1,349.81`. Use a real minus sign (−), and a dash or "No data" for missing values, never 0.
- Dates are written out: "24 December", or "24 Dec" in charts.

## Layout

- 12 columns, 1240px maximum. Main content takes 8 and supporting content takes 4.
- The page scrolls. **Never put a scrolling area inside a card**, apart from a row of tabs on a narrow phone.
- Cards in a row end at the same height. If one has empty space, make the chart taller or change the split.
- One large picture on each page, filling 35 to 55% of the first screen.
- Aim for four or fewer cards above the fold.

## Shapes

Corners are continuous, like Apple's, with a normal rounded corner as the fallback.

```css
:root { --k: 1 }
@supports (corner-shape: squircle) {
  :root { --k: 1.55 }              /* squircles look tighter, so enlarge the radius */
  .card, .inset, .row, .score { corner-shape: squircle }
}
.card { border-radius: calc(28px * var(--k)) }
```

- **Corners nest:** the inner radius is always smaller than the outer one, roughly outer radius minus the gap between them.
- Pills, dots and progress bars stay perfectly round.

## Elevation & depth

- Cards separate by color, not by border or shadow.
- Only two things float: the menu (blurred, with a soft shadow) and the selected segment of a control.
- In dark mode, lighter means closer: `bg`, then `card`, then `inset`.

## Components

**Menu.** A floating pill that stays at the top. Name on the left, four links on the right, the current one in ink. The name hides on phones.

**Mood-and-price map.** X is the one-week price change with zero in the middle. Y is the week's average mood, weighted by number of headlines, and its center line is the average of all stocks. Alphabet appears once (GOOGL). Dots are colored by price direction and labeled with their ticker. Labels never overlap: if there's no room, leave the label out and rely on the tooltip and the list below. The nearest dot within 28px takes the click, so crowded ones stay easy to hit. Each dot takes keyboard focus and opens its stock.

**Price and mood chart.** Price line on top, daily mood bars below, sharing one time axis. Ranges are 1M, 3M (default) and 6M. Selecting a bar filters the headlines to that day. Mark where mood history starts, and label any gap of more than a week “No mood data”. Lines never cross missing data. Indicators never appear here.

**Signal card.** In order: arrow and name (**Leaning up / Unclear / Leaning down**), chance of a rise, probability bar, "Can you trust it?" with its accuracy *and* the baseline, then the inputs it weighed most. News mood is always listed, even at 0%.

**Headline row.** Score tile, headline, date and source, then the AI's one-line reason. Always link to the original article.

**Stock row.** Name and ticker, small price line, price change, mood bar, signal. On phones, keep name, line and change.

**Segmented control.** For ranges, sorting and tabs. Inset track with a `raised` segment. Four options at most.

**Accuracy bar.** Always drawn with a mark or a second bar showing the baseline.

**AI panel.** Sits beside the headlines on the Overview tab and is labeled as AI-written, with the time it was generated.

### States every component needs

| State | What to show |
|---|---|
| Loading | A still placeholder the same size as the content. Each section loads on its own; nothing waits for the slowest. |
| Empty | Why it's empty and when it will fill: "First results arrive after 5 trading days." |
| Error | What failed, and what still works: "The AI briefing isn't available right now. Prices and the signal are not affected." |
| Out of date | The date of the data, in plain sight. Never hide a section silently. |

## Writing

- Plain words, short sentences, no jargon in titles. Put the technical term in brackets after: "Overbought level (RSI)".
- Never sound like advice. No "buy", "sell", "entry point" or "target".
- Admit weak results directly: "Not yet. The last version got 36 of 99 right."
- First person is fine on Track record and How it works. This is one person's project.

| Don't write | Write |
|---|---|
| 5dF | Forecast |
| P(up) 51% | 51% chance of a rise |
| Sent. vs Price | News mood against price |
| Rolling Corr. | How closely mood and price move together |
| WATCH / AVOID | Leaning up / Leaning down |

## Data honesty

1. Accuracy never appears without the number of calls and the baseline.
2. Model versions are never combined.
3. State the date range and what was counted, next to the figure.
4. Bars start at zero. A line chart may use a cropped axis if its ends are labeled.
5. The overall mood chart skips days with fewer than 50 scored headlines.
6. Text generated from data must be tested against that data, including ties, zeros and missing values.

## Accessibility

Target: WCAG 2.2 AA.

- Everything works by keyboard, with a visible 3px accent focus ring.
- Tabs, sort buttons and ranges announce which one is selected.
- Every chart has a text summary, and its values are available without hovering.
- Color is never the only signal.
- Respect reduced motion. Nothing animates on load.
- Nothing scrolls sideways at 320px or at 200% zoom.

## Responsive behavior

| Width | Change |
|---|---|
| Above 900px | 8 and 4 column split |
| 641 to 900px | One column of cards, map 460px tall |
| 640px and below | Smaller gaps and corners, menu fills the width, stock rows show three items, map keeps only "Price fell" and "Price rose" |

## Do's and don'ts

**Do**
- Start each page with a finding
- Label data directly on the chart
- Reuse the components above before making a new one

**Don't**
- Add a fifth menu item or a fifth stock tab
- Use emoji as icons
- Put a box inside a box inside a box
- Show an indicator by default because it's available

## Known gaps

- Not tested with real visitors yet. Before launch, watch five people answer "How is NVIDIA doing, and why?"
- Not yet checked with a screen reader, or in Safari and Firefox.
- Link previews are the same for every stock. Per-stock previews need the server to write the page's tags.
- `corner-shape` is missing in some browsers, which show normal rounded corners.
- The map has been checked with 25 stocks. More than about 40 will need grouping or filtering.
- The deep dive has seven charts, which is a lot. Watch whether visitors open it.
- The mood limits (5.4 and 6.2) were chosen by eye from four weeks of data. Review them after three months of history.

## Iteration guide

1. Change the token here first, then in code. Components never contain raw color values.
2. Check both themes and a 375px phone for every change.
3. If a rule here is wrong, change the rule in the same pull request. Don't quietly break it.

Reference mockup: "SentimentDash redesign" (private artifact owned by the author).
