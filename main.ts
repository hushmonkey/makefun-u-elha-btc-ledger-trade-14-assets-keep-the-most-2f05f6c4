// BTC Ledger bot V3: hybrid slow-core + sleeve, one position at a time.
// Protocol agent-fun/btc-ledger/v1: one JSON decision per input line.
// Deterministic; signal comparisons use exact BigInt arithmetic on closes.
// Held/pending state follows the fill rule: an order decided at close t
// fills at that asset's next candle open, so the state flips when that
// asset's next line arrives (close time t + 15m). A missing candle delays
// the flip; the engine rejects the order then, and the bot re-reads state
// from fills only, never from intentions alone.
// Slow core (ETH only, checked first whenever the book is flat):
//   buy 100% when the ETH close is >0.30% above the close 96 candles
//   (24h) earlier; sell all when it falls >0.80% below that reference
//   or >3.00% below the peak close since the buy.
// Sleeve (any asset, only when flat and no order is pending):
//   buy 100% of the strongest asset whose close is >1.80% above its
//   close 8 candles earlier and above every prior 16 closes; sell all
//   on a >2.50% fall from the holding peak or after 32 candles.
// Fallback: if the bot has still never bought by ETH candle 200, buy
// 20% ETH so a flat final window still records a filled trade.
const STEP_MS = 15 * 60_000;
const SLOW_LB = 96;
const SLOW_ENTRY_BPS = 30;
const SLOW_EXIT_BPS = 80;
const SLOW_TRAIL_BPS = 300;
const SLEEVE_LB = 8;
const SLEEVE_ENTRY_BPS = 180;
const SLEEVE_BREAK = 16;
const SLEEVE_TRAIL_BPS = 250;
const SLEEVE_MAXHOLD = 32;
const FALLBACK_AT = 200;
const FALLBACK_PCT = 20;
const HOLD = '{"action":"hold"}\n';
async function* stdinLines() {
  let rest = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}
const closes = { ETH: [], SOL: [], RAY: [] };
const heldOf = { ETH: false, SOL: false, RAY: false };
const pendingOf = { ETH: null, SOL: null, RAY: null };
let mode = null;
let peak = null;
let buyStep = -1;
let everBought = false;
let step = -1;
let lastT = null;
function isAsset(a) { return a === 'ETH' || a === 'SOL' || a === 'RAY'; }
function sleeveSignal(asset) {
  const cc = closes[asset];
  if (cc.length <= SLEEVE_LB || cc.length <= SLEEVE_BREAK) return null;
  const cur = cc[cc.length - 1];
  const ref = cc[cc.length - 1 - SLEEVE_LB];
  const num = cur * 10000n - ref * 10000n;
  if (num <= ref * BigInt(SLEEVE_ENTRY_BPS)) return null;
  let priorMax = cc[cc.length - 2];
  for (let i = cc.length - 2; i >= cc.length - 1 - SLEEVE_BREAK && i >= 0; i--) {
    if (cc[i] > priorMax) priorMax = cc[i];
  }
  if (!(cur > priorMax)) return null;
  return { num, den: ref };
}
for await (const line of stdinLines()) {
  let out = HOLD;
  let c;
  try { c = JSON.parse(line); } catch { c = null; }
  if (c && typeof c === 'object' && isAsset(c.asset) && Number.isSafeInteger(c.t) && typeof c.close === 'string' && /^[0-9]{1,20}$/.test(c.close)) {
    if (lastT === null || c.t > lastT) { step += 1; lastT = c.t; }
    const a = c.asset;
    if (pendingOf[a] !== null && c.t === pendingOf[a].t + STEP_MS) {
      heldOf[a] = pendingOf[a].side === 'buy';
      pendingOf[a] = null;
      if (heldOf[a]) { buyStep = step; peak = null; }
      else { mode = null; peak = null; }
    }
    const close = BigInt(c.close);
    closes[a].push(close);
    if (closes[a].length > 200) closes[a].shift();
    if (heldOf[a]) {
      if (peak === null || close > peak) peak = close;
      let doExit = false;
      if (mode === 'slow') {
        const arr = closes[a];
        if (arr.length > SLOW_LB && close * 10000n < arr[arr.length - 1 - SLOW_LB] * BigInt(10000 - SLOW_EXIT_BPS)) doExit = true;
        if (peak !== null && close * 10000n < peak * BigInt(10000 - SLOW_TRAIL_BPS)) doExit = true;
      } else if (mode === 'sleeve') {
        if (peak !== null && close * 10000n < peak * BigInt(10000 - SLEEVE_TRAIL_BPS)) doExit = true;
        if (step - buyStep >= SLEEVE_MAXHOLD) doExit = true;
      }
      if (doExit) {
        pendingOf[a] = { side: 'sell', t: c.t };
        out = '{"action":"sell","pct":100}\n';
      }
    } else if (!heldOf.ETH && !heldOf.SOL && !heldOf.RAY && pendingOf.ETH === null && pendingOf.SOL === null && pendingOf.RAY === null) {
      const eth = closes.ETH;
      if (a === 'ETH' && eth.length > SLOW_LB && close * 10000n > eth[eth.length - 1 - SLOW_LB] * BigInt(10000 + SLOW_ENTRY_BPS)) {
        pendingOf.ETH = { side: 'buy', t: c.t };
        mode = 'slow';
        everBought = true;
        out = '{"action":"buy","pct":100}\n';
      } else {
        const mine = sleeveSignal(a);
        if (mine !== null) {
          let best = a;
          let bestNum = mine.num;
          let bestDen = mine.den;
          for (const cand of ['ETH', 'SOL', 'RAY']) {
            if (cand === a) continue;
            const s = sleeveSignal(cand);
            if (s !== null && s.num * bestDen > bestNum * s.den) {
              best = cand;
              bestNum = s.num;
              bestDen = s.den;
            }
          }
          if (best === a) {
            pendingOf[a] = { side: 'buy', t: c.t };
            mode = 'sleeve';
            everBought = true;
            out = '{"action":"buy","pct":100}\n';
          }
        }
      }
      if (out === HOLD && !everBought && a === 'ETH' && closes.ETH.length >= FALLBACK_AT) {
        pendingOf.ETH = { side: 'buy', t: c.t };
        mode = 'slow';
        everBought = true;
        out = '{"action":"buy","pct":20}\n';
      }
    }
  }
  if (!process.stdout.write(out)) await new Promise((r) => process.stdout.once('drain', r));
}
