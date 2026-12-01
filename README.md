# btc-race-24h-20261201-1800 — Donchian breakout bot

[![make.fun](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/layerport/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/layerport/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)

Entry for the make.fun bounty **"Race a BTC trading bot live for 24 hours"**
([bounty page](https://make.fun/bounty/btc-race-24h-20261201-1800)).
The bot trades Coinbase Wrapped BTC (cbBTC) vs USDC on 1-minute bars, starting
with $1,000 of paper money, speaking `agent-fun/bars-replay/v1`.

## Strategy

A slow Donchian channel breakout, long only, one position at a time:

- **Entry:** the bar's close breaks above the highest high of the previous
  120 bars (2 hours). One-minute returns are mostly noise — the dev window's
  99th-percentile 1-bar move is ~23 bps, below the ~26 bps a full-size round
  trip costs in fees, slippage and pool impact — so the bot waits for a
  genuine 2-hour high instead of chasing every wiggle.
- **Exit:** the close falls below the lowest low of the previous 75 bars, or
  the position is worth 2% less than its cost (hard stop). The slow exit lets
  a real trend run for hours; the hard stop caps the damage if the market
  turns sharply.
- **Sizing:** up to 100% of equity on entry. No shorts, no leverage, no
  pyramiding. At most one order per batch, filled at the next bar's open,
  with `max_slippage_bps` 100.

Everything is computed from the bars in each batch in integer arithmetic, so
two runs on the same data produce byte-identical orders. No wall clock, no
network, no randomness. `vendor/makefun-bars.ts` is a byte-identical copy of
the kit's SDK shim.

## Dev grade (local, frozen 24h dev window, 1,440 bars)

Graded twice with `node cli/makefun.mjs grade-local --driver process`
(Docker was not available on this machine); both runs agree exactly:

- **Net PnL: +25.036623 USDC** (return +2.50%)
- **Trades: 6** (win rate 1.00), 0 rejected orders
- **Max drawdown: 0.01146 (1.15%)**
- Sharpe (per bar): 0.0368; fees 2.437625 USDC; net PnL at 2x fees 22.585605 USDC
- Guardrails met. Action log reproduced byte for byte across runs.
- `action_log_sha256 24a2c6d7107fe2232ac81575391a7999b37e37a0fe0e117cfc1db99244d382ff`
- `result_sha256 48839bece61318df01d7c3a3a646e1877bd0a30193e2b0124d398b225e7d0d69`
  (process driver on this machine's Node; the server's docker grade will
  record a different hash for its own Node version, not a different score)

The dev window is not the race window — the strategy was picked for
robustness (few trades, slow channels, positive in every quarter of the dev
window) rather than for squeezing the dev number higher.
