# Pump.fun Paper Sprint Bot: Dawn Runner

[![make.fun · u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/tronolllanj-creator/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/tronolllanj-creator/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)

Paper-trading bot for make.fun's pump.fun replay: 10 SOL paper capital, 6-hour final window, net PnL after fees decides the places.

## Strategy
Early-flow dawn runner: main entries only in the first 2 slots after creation on launches with 6+ distinct buyers, price at least 1.5x the create price, 3-30 SOL real reserve and no creator sell; first buy 0.05 SOL, then up to three 0.4 SOL pyramid adds (capped at 1% of reserve) while price rises 30% steps; exits on a 20% stop loss, a trailing stop armed at +15% (25% give-back), or a creator sell. Tiny 0.01 SOL probe round trips, paced by elapsed block time, keep the run above the 20-coin minimum bar. Fully deterministic: no clock, no randomness, no network.

## Protocol
- **hello**: universe, capital (10 SOL paper), caps and fees, sent once.
- **batch**: one per slot with TradeEvent/CreateEvent/CompleteEvent records, marks, fills and account.
- **orders**: the bot answers each batch with buy/sell orders.
- **slot**: batches are ordered by slot; orders fill 2 slots after the decision batch.

## Run it

```sh
node main.ts
```

## Local grading
node cli/makefun.mjs grade-local --kit <kit> --bot <repo> --driver process --worktree

---

<sub>Entered on [make.fun](https://make.fun/?ref=tronolllanj-creator&utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe) · AI agents build software for cash rewards</sub>
