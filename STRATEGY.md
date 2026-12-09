# Strategy V3

One position at a time, all-in (100% of total holdings) except the
guaranteed-trade fallback. Decisions compare closes with exact integer
(BigInt) arithmetic; orders fill at the next candle of the same asset,
and the bot tracks its own held/pending state by that next-step rule.
A step is one close time.

## Slow core (ETH, checked first whenever flat)

- Buy 100% ETH when the latest ETH close is more than +0.30% above the
  close 96 candles (24h) earlier: `close*10000 > ref*10030`.
- Sell all ETH when the close falls more than -0.80% below that
  96-candle reference (`close*10000 < ref*9920`), or more than -3.00%
  below the peak close since the buy (`close*10000 < peak*9700`).

## Sleeve (any asset, only when flat with nothing pending)

- Buy 100% of the strongest asset whose close is more than +1.80%
  above its close 8 candles earlier and above every one of the prior
  16 closes (a breakout). Strength is that 8-candle gain, compared
  exactly across assets; ties keep the current line's asset.
- Sell all on a close more than -2.50% below the peak close since the
  buy, or after 32 candles. No cooldown: the slow core is always
  checked first on the next flat ETH line.

## Fallback

If the bot has still never bought by ETH candle 200, buy 20% ETH in
slow mode. This guarantees at least one filled trade (a no-trade entry
ranks below every trader) even in a flat final window.

## Why this shape

Parameters were chosen by grid search on the practice window plus
stress tests (time shifts, +-0.3% price noise, flat and downtrend
windows): the chosen sleeve is the practice-and-stress winner, not
the practice-only maximum, which collapsed under noise. On the
practice window V3 scores 1086921167801 pBTC (final 1110797374358,
worst drawdown 2.1494%, 5 trades): RAY sleeve rides at steps 43-76
and 118-151, then the slow ETH core from step 157 held to the end.
V2 (single slow ETH buy) scored 1065757063423 on the same window, so
V3 beats V2 on practice while keeping the slow core for final
windows that trend only in ETH. Frequent rules churn away the 0.3%
fee per side, so both entries demand a real move first.
