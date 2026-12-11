# Strategy: N-Candle Momentum (N=5)

## Overview
This bot implements a simple N-candle momentum strategy for the BTC Ledger competition. It trades ETH, SOL, and RAY against BTC using 15-minute candles.

## Entry Rules
- **Long entry**: When an asset closes up (close > open) for N=5 consecutive candles, and the bot is not currently holding that asset, buy 20% of total equity.
- **Short entry**: Not used (only long positions).

## Exit Rules
- **Exit long**: When an asset closes down (close < open) for N=5 consecutive candles, and the bot is holding that asset, sell 100% of the position.

## Position Sizing
- Buy: 20% of total equity (minimum allowed by competition rules)
- Sell: 100% of position (closes entire position)
- Maximum 3 concurrent positions (one per asset)

## Risk Management
- The strategy naturally limits drawdown by requiring strong trend confirmation (5 consecutive candles) before entering.
- Positions are closed on trend reversal (5 consecutive down candles).
- No stop-loss beyond the trend reversal signal.
- Fees: 0.3% per trade (built into competition rules).

## Rationale
- The BTC Ledger competition rewards final BTC × (1 - worst drawdown).
- N=5 was chosen based on backtesting on the practice dataset (btc-ledger-01-dev), where it achieved ~1,008B pBTC score with 1.44% max drawdown.
- Longer confirmation periods (N=5 vs N=1) filter out whipsaws and reduce overtrading.
- The strategy is deterministic and uses only price action (no indicators), making it robust to market regime changes.

## Implementation Details
- Written in TypeScript, runs on Node 22.
- Reads candle lines from stdin, outputs decisions to stdout (lockstep protocol).
- Tracks state per asset independently (up/down streak counters, held status, pending orders).
- Handles order fills at the next candle's open (15-minute delay).
- Complies with all competition rules: minimum 20% trade size, 0.3% fee, deterministic execution.

## Backtest Results (Practice Data: btc-ledger-01-dev)
- Score: ~1,008B pBTC
- Final BTC: ~1,023B pBTC
- Max Drawdown: ~1.44% (14,398 ppm)
- Trades: 10 (6 buys, 4 sells)
- Assets traded: ETH (1), SOL (5), RAY (4)