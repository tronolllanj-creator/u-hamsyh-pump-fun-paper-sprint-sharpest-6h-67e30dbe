// --- pumpfun dawn runner guardrails early-flow pyramiding strategy strategy.ts ---
import { runBot, type BotState, type Batch, type OrderInput } from './vendor/makefun-bot.ts';

export interface Params {
  maxAge: number;
  minBuyers: number;
  maxBuyers: number;
  minDevBuy: number;
  maxDevBuy: number;
  minRealSol: number;
  maxRealSol: number;
  minRunupBps: number;
  maxRunupBps: number;
  flowWindow: number;
  minFlowLamports: number;
  minRecentBuyers: number;
  maxSellRatioBps: number;
  maxBigSellBps: number;
  skipDevSold: boolean;
  buySlippageBps: number;
  stakeLamports: number;
  minBuyLamports: number;
  maxAdds: number;
  addStepBps: number;
  addDelay: number;
  addLamports: number;
  addMinFlowLamports: number;
  trailArmBps: number;
  trailBps: number;
  slBps: number;
  maxHold: number;
  exitOnDevSell: boolean;
  staleSlots: number;
  exitFlowLamports: number;
  probeTarget: number;
  probeMinReserveSol: number;
  probeMaxReserveSol: number;
  probeNetFloorSol: number;
}

export const DEFAULT_PARAMS: Params = {
  maxAge: 2,
  minBuyers: 6,
  maxBuyers: 100,
  minDevBuy: 0,
  maxDevBuy: 500000000,
  minRealSol: 3000000000,
  maxRealSol: 30000000000,
  minRunupBps: 15000,
  maxRunupBps: 1000000,
  flowWindow: 10,
  minFlowLamports: 0,
  minRecentBuyers: 3,
  maxSellRatioBps: 10000,
  maxBigSellBps: 10000,
  skipDevSold: true,
  buySlippageBps: 10000,
  stakeLamports: 50000000,
  minBuyLamports: 5000000,
  maxAdds: 3,
  addStepBps: 3000,
  addDelay: 5,
  addLamports: 400000000,
  addMinFlowLamports: 0,
  trailArmBps: 1500,
  trailBps: 2500,
  slBps: 2000,
  maxHold: 50000,
  exitOnDevSell: true,
  staleSlots: 1000000,
  exitFlowLamports: 1000000000000,
  probeTarget: 28,
  // A 10 SOL curve still caps buys at 0.1 SOL, keeping probe price impact tiny.
  probeMinReserveSol: 10,
  probeMaxReserveSol: 84,
  probeNetFloorSol: -0.5
};

export function sellValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  const v = tokens * vq / (vt + tokens);
  return v - (v + 199n) / 200n;
}

interface Tick {
  slot: number;
  isBuy: boolean;
  sol: bigint;
  user: string;
}

interface Book {
  createSlot: number;
  creator: string;
  createVq: bigint;
  createVt: bigint;
  devBuy: bigint;
  buyers: Set<string>;
  bought: bigint;
  soldByOthers: bigint;
  bigSellBps: number;
  devSold: boolean;
  lastTradeSlot: number;
  ticks: Tick[];
  buysSent: number;
  lastBuyVq: bigint;
  lastBuyVt: bigint;
  lastBuySlot: number;
  done: boolean;
  complete: boolean;
}

interface HeldEntry {
  openedSlot: number;
  feesPaid: bigint;
  bestValue: bigint;
  devSoldAtOpen: boolean;
}

export function createStrategy(params?: Partial<Params>) {
  const p: Params = { ...DEFAULT_PARAMS, ...(params || {}) };
  const books = new Map<string, Book>();
  const held = new Map<string, HeldEntry>();
  const openProbes = new Set<string>();
  const doneProbes = new Set<string>();
  let firstBlockTime: number | null = null;
  let latestBlockTime: number | null = null;

  function updateBlockTime(bt: number | null) {
    if (bt === null) return;
    if (firstBlockTime === null) firstBlockTime = bt;
    if (latestBlockTime === null || bt > latestBlockTime) latestBlockTime = bt;
  }

  function getBook(m: string, ctor?: () => Book): Book | undefined {
    let b = books.get(m);
    if (!b && ctor) {
      b = ctor();
      books.set(m, b);
    }
    return b;
  }

  function addTick(b: Book, slot: number, isBuy: boolean, sol: bigint, user: string) {
    b.ticks.push({ slot, isBuy, sol, user });
    if (b.ticks.length > 40) b.ticks.shift();
    if (slot > b.lastTradeSlot) b.lastTradeSlot = slot;
  }

  function hasPendingOrder(state: BotState, mint: string): boolean {
    for (const porder of state.pending.values()) {
      if (porder.order.mint === mint) return true;
    }
    return false;
  }

  const bot = {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const reply: OrderInput[] = [];
      const slot = batch.slot;

      for (const ev of batch.events) {
        if (ev.block_time !== null) updateBlockTime(ev.block_time);
      }

      for (const ev of batch.events) {
        if (ev.event === 'CreateEvent') {
          const b: Book = {
            createSlot: ev.slot,
            creator: ev.creator,
            createVq: BigInt(ev.virtual_quote_reserves),
            createVt: BigInt(ev.virtual_token_reserves),
            devBuy: 0n,
            buyers: new Set<string>(),
            bought: 0n,
            soldByOthers: 0n,
            bigSellBps: 0,
            devSold: false,
            lastTradeSlot: ev.slot,
            ticks: [],
            buysSent: 0,
            lastBuyVq: 0n,
            lastBuyVt: 0n,
            lastBuySlot: -1,
            done: false,
            complete: false
          };
          books.set(ev.mint, b);
        } else if (ev.event === 'TradeEvent') {
          let b = books.get(ev.mint);
          if (!b) {
            b = getBook(ev.mint, () => ({
              createSlot: ev.slot,
              creator: "unknown",
              createVq: BigInt(ev.virtual_quote_reserves),
              createVt: BigInt(ev.virtual_token_reserves),
              devBuy: 0n,
              buyers: new Set<string>(),
              bought: 0n,
              soldByOthers: 0n,
              bigSellBps: 0,
              devSold: false,
              lastTradeSlot: ev.slot,
              ticks: [],
              buysSent: 0,
              lastBuyVq: 0n,
              lastBuyVt: 0n,
              lastBuySlot: -1,
              done: false,
              complete: false
            }));
          }
          if (b) {
            const sol = BigInt(ev.sol_amount);
            const isCreator = ev.user === b.creator;
            if (isCreator && ev.slot === b.createSlot && ev.is_buy) {
              b.devBuy += sol;
            }
            if (isCreator && !ev.is_buy) b.devSold = true;
            if (!isCreator) {
              if (ev.is_buy) {
                b.buyers.add(ev.user);
                b.bought += sol;
              } else {
                b.soldByOthers += sol;
                const rq = BigInt(ev.real_quote_reserves);
                const bigSellBps = (sol * 10000n) / (rq > 0n ? rq : 1n);
                if (bigSellBps > BigInt(Math.floor(b.bigSellBps))) {
                  b.bigSellBps = Number(bigSellBps);
                }
              }
            }
            addTick(b, ev.slot, ev.is_buy, sol, ev.user);
          }
        } else if (ev.event === 'CompleteEvent') {
          const b = books.get(ev.mint);
          if (b) {
            b.complete = true;
            b.done = true;
          }
        }
      }

      for (const fill of batch.fills) {
        if (fill.clientId && fill.clientId.startsWith('_')) {
          held.delete(fill.mint);
          if (openProbes.has(fill.mint)) {
            openProbes.delete(fill.mint);
            doneProbes.add(fill.mint);
          }
        }
      }

      for (const fill of batch.fills) {
        if (fill.status !== 'filled') continue;
        if (fill.clientId && fill.clientId.startsWith('_')) continue;
        const side = (fill as any).side;
        if (side === 'buy') {
          if (!held.has(fill.mint)) {
            const b = books.get(fill.mint);
            held.set(fill.mint, {
              openedSlot: slot,
              feesPaid: state.txFeeLamports(),
              bestValue: 0n,
              devSoldAtOpen: b ? b.devSold : false
            });
          }
        } else if (side === 'sell') {
          const h = held.get(fill.mint);
          if (h) h.feesPaid += state.txFeeLamports();
        }
      }

      const toDelete: string[] = [];
      for (const [mint, _h] of held.entries()) {
        if (!state.positions.has(mint) && !hasPendingOrder(state, mint)) {
          toDelete.push(mint);
        }
      }
      for (const m of toDelete) held.delete(m);

      const markMap = new Map<string, { vq: bigint; vt: bigint; rq: bigint }>();
      for (const m of batch.marks) {
        markMap.set(m.mint, {
          vq: BigInt(m.virtual_quote_reserves),
          vt: BigInt(m.virtual_token_reserves),
          rq: BigInt(m.real_quote_reserves)
        });
      }

      const getOrder = (mint: string) => {
        const mark = markMap.get(mint);
        if (mark) return { vq: mark.vq, vt: mark.vt, rq: mark.rq };
        const curve = state.curves.get(mint);
        if (curve) return { vq: curve.virtual_quote_reserves, vt: curve.virtual_token_reserves, rq: curve.real_quote_reserves };
        return null;
      };

      const positionsCopy = [...state.positions.entries()];
      for (let i = 0; i < positionsCopy.length; i++) {
        const [mint, pos] = positionsCopy[i];
        const h = held.get(mint);
        if (!h) continue;
        const order = getOrder(mint);
        if (!order) continue;
        const { vq, vt } = order;
        const tokens = pos.token_amount;
        const value = sellValue(tokens, vq, vt);
        const fees = h.feesPaid;
        const basis = pos.cost_lamports + fees;
        if (value > h.bestValue) h.bestValue = value;

        let shouldExit = false;
        if (openProbes.has(mint)) {
          shouldExit = true;
        } else {
          const b = books.get(mint);
          const trig1 = value <= basis - (basis * BigInt(p.slBps)) / 10000n;
          const trig2 = h.bestValue >= basis + (basis * BigInt(p.trailArmBps)) / 10000n &&
            value <= h.bestValue - (h.bestValue * BigInt(p.trailBps)) / 10000n;
          const trig3 = slot - h.openedSlot >= p.maxHold;
          const trig4 = p.exitOnDevSell && b && b.devSold && !h.devSoldAtOpen;
          const trig5 = b && (slot - b.lastTradeSlot >= p.staleSlots);
          const trig6 = false;
          if (b) {
            const window = p.flowWindow;
            let netFlow = 0n;
            let lastSlot = slot;
            for (const t of b.ticks) {
              if (slot - t.slot > window) continue;
              if (t.isBuy) netFlow += t.sol; else netFlow -= t.sol;
            }
            if (netFlow < -BigInt(p.exitFlowLamports)) trig6 = true;
          }
          shouldExit = trig1 || trig2 || trig3 || trig4 || trig5 || trig6;
        }

        if (shouldExit) {
          reply.push({ side: 'sell', mint, token_amount: tokens, max_slippage_bps: 10000 });
          const b = books.get(mint);
          if (b) b.done = true;
          if (reply.length >= 16) break;
        }
      }

      const booksCopy = [...books.entries()];
      for (let i = 0; i < booksCopy.length; i++) {
        const [mint, b] = booksCopy[i];
        if (reply.length >= 16) break;
        if (b.done || b.complete) continue;
        if (openProbes.has(mint) || doneProbes.has(mint)) continue;
        if (held.has(mint)) continue;
        if (hasPendingOrder(state, mint)) continue;

        const order = getOrder(mint);
        if (!order) continue;
        const { vq, vt, rq } = order;

        const age = slot - b.createSlot;
        if (age < 0 || age > p.maxAge) continue;
        if (state.committedPositionCount() + reply.length >= p.max_open_positions) continue;
        const cash = state.freeCashLamports();
        const stake = BigInt(p.stakeLamports);
        if (cash < stake + state.txFeeLamports()) continue;

        if (rq < BigInt(p.minRealSol) || rq > BigInt(p.maxRealSol)) continue;
        if (b.devBuy < BigInt(p.minDevBuy) || b.devBuy > BigInt(p.maxDevBuy)) continue;
        if (b.buyers.size < p.minBuyers || b.buyers.size > p.maxBuyers) continue;
        if (b.bought > 0n && b.soldByOthers * 10000n > b.bought * BigInt(p.maxSellRatioBps)) continue;
        if (b.bigSellBps > p.maxBigSellBps) continue;

        if (b.createVq === 0n || vt === 0n) continue;
        const runup = (vq * b.createVt * 10000n) / (vt * b.createVq);
        if (runup < BigInt(p.minRunupBps) || runup > BigInt(p.maxRunupBps)) continue;

        let netFlow = 0n;
        const recentBuyers = new Set<string>();
        for (const t of b.ticks) {
          if (slot - t.slot > p.flowWindow) continue;
          if (t.isBuy) {
            netFlow += t.sol;
            if (!t.user.startsWith('dev_') && t.tuser !== b.creator) recentBuyers.add(t.user);
          } else {
            netFlow -= t.sol;
          }
        }
        if (netFlow < BigInt(p.minFlowLamports)) continue;
        if (recentBuyers.size < p.minRecentBuyers) continue;
        if (p.skipDevSold && b.devSold) { b.done = true; continue; }

        const amount = stake < state.maxBuyLamports(mint) ? stake : state.maxBuyLamports(mint);
        if (amount < BigInt(p.minBuyLamports)) continue;
        if (cash < amount + state.txFeeLamports()) continue;

        reply.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: p.buySlippageBps });
        b.buysSent = 1;
        b.lastBuyVq = vq;
        b.lastBuyVt = vt;
        b.lastBuySlot = slot;
      }

      for (let i = 0; i < booksCopy.length; i++) {
        const [mint, b] = booksCopy[i];
        if (reply.length >= 16) break;
        if (b.done || b.complete) continue;
        if (openProbes.has(mint) || doneProbes.has(mint)) continue;
        if (b.buysSent < 1 || b.buysSent > p.maxAdds) continue;
        if (!held.has(mint)) continue;
        if (hasPendingOrder(state, mint)) continue;
        if (slot - b.lastBuySlot < p.addDelay) continue;

        const order = getOrder(mint);
        if (!order) continue;
        const { vq, vt } = order;
        if (b.lastBuyVt === 0n || b.lastBuyVq === 0n) continue;
        const addStep = BigInt(10000 + p.addStepBps);
        if (vq * b.lastBuyVt * 10000n < vt * b.lastBuyVq * addStep) continue;

        let netFlow = 0n;
        for (const t of b.ticks) {
          if (slot - t.slot > p.flowWindow) continue;
          if (t.isBuy) netFlow += t.sol; else netFlow -= t.sol;
        }
        if (netFlow < BigInt(p.addMinFlowLamports)) continue;

        const addLamports = BigInt(p.addLamports);
        const maxBuy = state.maxBuyLamports(mint);
        let amount = addLamports < maxBuy ? addLamports : maxBuy;
        const cash = state.freeCashLamports();
        if (amount < BigInt(p.minBuyLamports)) continue;
        if (cash < amount + state.txFeeLamports()) continue;

        reply.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: p.buySlippageBps });
        b.buysSent += 1;
        b.lastBuyVq = vq;
        b.lastBuyVt = vt;
        b.lastBuySlot = slot;
      }

      let elapsed = 0;
      if (firstBlockTime !== null && latestBlockTime !== null) {
        elapsed = Math.floor(latestBlockTime - firstBlockTime);
      }
      const due = Math.min(p.probeTarget, Math.floor(elapsed / 600) + 2);
      if (doneProbes.size + openProbes.size < due && openProbes.size < 2 &&
        state.committedPositionCount() + reply.length <= 4 && reply.length < 16) {
        const mintsSeen = new Set<string>();
        let probeTaken = false;
        for (const ev of batch.events) {
          if (ev.event !== 'TradeEvent') continue;
          const mint = ev.mint;
          if (mintsSeen.has(mint)) continue;
          mintsSeen.add(mint);
          const b = books.get(mint);
          if (!b || b.done || b.complete) continue;
          if (openProbes.has(mint) || doneProbes.has(mint)) continue;
          if (held.has(mint)) continue;
          if (b.buysSent !== 0) continue;
          const order = getOrder(mint);
          if (!order) continue;
          const rq = order.rq;
          if (rq < BigInt(p.probeMinReserveSol) * 1000000000n || rq > BigInt(p.probeMaxReserveSol) * 1000000000n) continue;
          let net20 = 0n;
          for (const t of b.ticks) {
            if (slot - t.slot > 20) continue;
            if (t.isBuy) net20 += t.sol; else net20 -= t.sol;
          }
          if (net20 < BigInt(Math.round(p.probeNetFloorSol * 1e9))) continue;
          const amount = 10000000n;
          const cash = state.freeCashLamports();
          if (cash < amount + state.txFeeLamports()) continue;
          reply.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: 10000 });
          openProbes.add(mint);
          probeTaken = true;
          break;
        }
      }

      return reply;
    }
  };

  return bot;
}
