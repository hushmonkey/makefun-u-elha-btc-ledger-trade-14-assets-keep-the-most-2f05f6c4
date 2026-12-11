// Baseline: candle momentum with N-candle confirmation. On each asset's line it follows that candle's direction:
// it buys 20% of total holdings when the last N candles closed up (close > open) and it holds none of that asset,
// sells 100% when the last N candles closed down (close < open) and it holds some, and otherwise holds.
// N=5 gave ~990B score in Python simulation.

const STEP_MS = 15 * 60_000;
const N = 5;
const BUY_PCT = 20;
const SELL_PCT = 100;
const HOLD = { action: 'hold' } as const;

/** One asset's view: streak counters, whether it holds some, and the order decided on its last line. */
interface AssetView {
  upCount: number;
  downCount: number;
  held: boolean;
  pending: { side: 'buy' | 'sell'; t: number } | null;
}

const views = new Map<string, AssetView>();

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays inside its line (the replay never sends
 * one), an empty line is a line, and a last line with no newline is yielded too. Each is answered before the next is
 * read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

/**
 * The decision for one candle line: buy BUY_PCT on N consecutive up candles when the asset is not held,
 * sell SELL_PCT on N consecutive down candles when it is, else hold.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !Number.isSafeInteger(t) ||
      typeof open !== 'string' || typeof close !== 'string' ||
      !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return HOLD;

  let v = views.get(asset);
  if (v === undefined) views.set(asset, (v = { upCount: 0, downCount: 0, held: false, pending: null }));

  // The order decided on this asset's previous line filled at this candle's open only when this is the very next step.
  if (v.pending !== null && (t as number) === v.pending.t + STEP_MS) {
    v.held = v.pending.side === 'buy';
    v.pending = null;
  }

  const o = BigInt(open);
  const k = BigInt(close);

  // Update streak counters
  if (k > o) {
    v.upCount++;
    v.downCount = 0;
  } else {
    v.downCount++;
    v.upCount = 0;
  }

  if (v.upCount >= N && !v.held) {
    v.pending = { side: 'buy', t: t as number };
    return { action: 'buy', pct: BUY_PCT };
  }
  if (v.downCount >= N && v.held) {
    v.pending = { side: 'sell', t: t as number };
    return { action: 'sell', pct: SELL_PCT };
  }
  return HOLD;
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}

export {}; // make this a module