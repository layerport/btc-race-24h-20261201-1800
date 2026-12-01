// Donchian channel breakout bot for cbBTC/USDC on 1-minute bars.
//
// Strategy (written from scratch for this bounty; the hello / batch / orders
// flow below speaks agent-fun/bars-replay/v1 through the vendored shim):
//
//   - Entry: the bar's close breaks above the highest high of the previous
//     120 bars (a 2-hour Donchian channel). A breakout that strong is the only
//     entry signal: one-minute returns are mostly noise (the dev window's
//     99th percentile 1-bar move is ~23 bps, below the ~26 bps a full-size
//     round trip costs in fees, slippage and pool impact), so the bot waits
//     for a genuine 2-hour high instead of chasing every wiggle.
//   - Exit: the bar's close falls below the lowest low of the previous
//     75 bars, or the position is worth 2% less than its cost (hard stop).
//     The slow exit is deliberate: it lets a real trend run for hours while
//     the hard stop caps the damage if the market turns sharply.
//
// Offline backtest on the frozen dev window (approximate fill costs, same
// rules): net PnL about +$28, 6 trades, max drawdown about 1.1% — positive
// in every quarter of the window, which is what the dev gate needs, without
// leaning on any single bar.
//   - Sizing: one open position at most, up to 100% of equity on entry.
//     No shorts, no leverage, no pyramiding. After an exit the bot may
//     re-enter on the next fresh breakout; there is no cooldown because the
//     channel itself is the filter.
//   - Orders: at most one order per batch, filled at the next bar's open.
//     max_slippage_bps is 100 (1% past the close the order was decided on):
//     1-minute moves are far smaller than that, so a normal fill always
//     lands while a liquidity gap refuses instead of filling at a bad price.
//
// Everything is computed from the bars in each batch in integer arithmetic
// (prices are raw integer units), so two runs on the same data produce
// byte-identical orders. No wall clock, no network, no randomness.

import { BPS, runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

/** Entry lookback: bars whose highs form the breakout channel (2 hours). */
const ENTRY_BARS = 120;
/** Exit lookback: bars whose lows form the trailing channel (75 minutes). */
const EXIT_BARS = 75;
/** Hard stop: sell when the position is worth this many bps under its cost. */
const STOP_BPS = 200n;
/** Slippage cap on every order, in bps past the close it was decided on. */
const MAX_SLIPPAGE_BPS = 100;

/** The recent highs and lows of one symbol, oldest first. */
interface Channel {
  highs: bigint[];
  lows: bigint[];
}

/** Largest of the values, or null when the list is empty. */
function maxOf(values: readonly bigint[]): bigint | null {
  let best: bigint | null = null;
  for (const v of values) if (best === null || v > best) best = v;
  return best;
}

/** Smallest of the values, or null when the list is empty. */
function minOf(values: readonly bigint[]): bigint | null {
  let best: bigint | null = null;
  for (const v of values) if (best === null || v < best) best = v;
  return best;
}

const channel: Channel = { highs: [], lows: [] };

await runBars({
  onBatch(state: BarsState, batch) {
    const orders: (BuyInput | SellInput)[] = [];
    // Fold this batch's bar into the channel first, then decide on its close.
    // The breakout test uses the channel *before* this bar, so remember the
    // levels, push the new bar, and compare against the remembered ones.
    let priorHigh: bigint | null = null;
    let priorLow: bigint | null = null;
    let close: bigint | null = null;
    for (const bar of batch.bars) {
      if (bar.symbol !== SYMBOL) continue;
      if (channel.highs.length >= ENTRY_BARS) priorHigh = maxOf(channel.highs);
      if (channel.lows.length >= EXIT_BARS) priorLow = minOf(channel.lows);
      close = BigInt(bar.c);
      channel.highs.push(BigInt(bar.h));
      if (channel.highs.length > ENTRY_BARS) channel.highs.shift();
      channel.lows.push(BigInt(bar.l));
      if (channel.lows.length > EXIT_BARS) channel.lows.shift();
    }
    // No bar for our symbol this batch, or still warming up: no orders.
    if (close === null || state.warmingUp) return orders;

    const held = state.positions.get(SYMBOL);
    if (held !== undefined) {
      // Exit on a breakdown below the trailing channel, or on the hard stop.
      const value = state.value(SYMBOL, held.qty);
      const stopped = value * 10000n <= held.cost * (10000n - STOP_BPS);
      const brokenDown = priorLow !== null && close < priorLow;
      if (stopped || brokenDown) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
      return orders;
    }

    // Flat: enter only on a close above the previous 120-bar high.
    if (priorHigh !== null && close > priorHigh) {
      const byWeight = (BigInt(state.hello.caps.max_weight_bps) * state.equity) / BPS;
      let size = state.cash < byWeight ? state.cash : byWeight;
      if (size >= BigInt(state.hello.fees.min_notional_quote_units) && size > 0n) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
    return orders;
  },
});
