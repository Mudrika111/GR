# Gold rate analysis

Double-click `start.bat` (or run `python server.py`) and open http://localhost:8765.
Needs Python 3.9+ and an internet connection. No packages to install.

What it does
- Today's live spot gold rate in 14 currencies, per gram / 10 g / tola / sovereign / oz / kg, at 24K–14K,
  with an optional local taxes/premium % (the India button adds about 9.2% for 6% duty + 3% GST).
- Price chart from 1 month to 1800–today, with 50/200-day averages and log scale.
- Today vs the same date 1–50 years ago, with yearly growth (CAGR).
- Return for each calendar year, seasonality by month, and a year-by-month heatmap.
- Trend signals: golden/death cross, price vs 200-day average, RSI, volatility, drawdown.
- Compare any two dates and see what an amount invested would be worth.
- Daily log: while the server runs it records the day's open/high/low/last every 30 minutes
  into `data/daily_log.json`.

Sources: gold-api.com (live spot), Yahoo Finance (daily COMEX gold since 2000 and FX history),
freegoldapi.com (World Bank monthly and MeasuringWorth annual history), open.er-api.com (today's FX).
Prices are international spot converted to your settings, not a jeweller's quote. Not financial advice.
