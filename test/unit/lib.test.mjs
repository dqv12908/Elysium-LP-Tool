// Fast offline checks of lib.mjs: no RPC, no anvil.  node --test test/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeAbiParameters, formatUnits, getAddress } from 'viem';
import * as L from '../../lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const USER = getAddress('0x1111111111111111111111111111111111111111');

// deterministic PRNG (mulberry32) so failures are reproducible
function prng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = prng(0x5eed);
const randBig = (bits) => {
  let x = 0n;
  for (let i = 0; i < bits; i += 32) x = (x << 32n) | BigInt(Math.floor(rand() * 2 ** 32));
  return x & ((1n << BigInt(bits)) - 1n);
};

function decodeUnlock(unlockData) {
  const [actionsHex, params] = decodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], unlockData);
  const actions = [...Buffer.from(actionsHex.slice(2), 'hex')];
  return actions.map((a, i) => ({ action: a, name: L.ACTION_NAMES[a], param: params[i] }));
}
const decodeModify = (p) => decodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint128' }, { type: 'uint128' }, { type: 'bytes' }], p);
const decodeTakePair = (p) => decodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'address' }], p);

test('pool ids recomputed from the frozen keys match the hard-coded ids', () => {
  assert.equal(L.POOL_ID_OK, true);
  assert.equal(L.LP_POOL_IDS_OK, true);
  assert.equal(L.SWAP_POOL_IDS_OK, true);
});

test('no tool fee: nothing fee-related is exported, and no shipped page file names the old fee recipient', () => {
  for (const name of ['TOOL_FEE_BPS', 'FEE_RECIPIENT', 'toolFeeSplit', 'encodeTake']) assert.equal(L[name], undefined, name);
  for (const f of ['lib.mjs', 'app.js', 'index.html']) {
    assert.doesNotMatch(readFileSync(join(ROOT, f), 'utf8'), /0xd977de5063b91abeae53bc19b56c08b0904b09c3/i, f);
  }
});

test('TickMath: anchors and exact inverse', () => {
  assert.equal(L.getSqrtPriceAtTick(0), L.Q96);
  assert.equal(L.getSqrtPriceAtTick(L.MIN_TICK), L.MIN_SQRT_PRICE);
  assert.equal(L.getSqrtPriceAtTick(L.MAX_TICK), L.MAX_SQRT_PRICE);
  assert.throws(() => L.getSqrtPriceAtTick(L.MAX_TICK + 1));
  assert.throws(() => L.getSqrtPriceAtTick(1.5));
  for (let i = 0; i < 300; i++) {
    const t = Math.floor(rand() * (L.MAX_TICK - L.MIN_TICK)) + L.MIN_TICK;
    const p = L.getSqrtPriceAtTick(t);
    assert.equal(L.getTickAtSqrtPrice(p), t);
    if (t < L.MAX_TICK - 1) assert.equal(L.getTickAtSqrtPrice(L.getSqrtPriceAtTick(t + 1) - 1n), t);
    if (t < L.MAX_TICK) assert.ok(L.getSqrtPriceAtTick(t + 1) > p, 'monotonic');
  }
});

test('amounts for liquidity: owed (round up) >= received (round down), by at most 1 wei', () => {
  for (let i = 0; i < 300; i++) {
    const lo = Math.floor(rand() * 400_000) - 200_000;
    const hi = lo + 1 + Math.floor(rand() * 100_000);
    const tick = lo - 50_000 + Math.floor(rand() * (hi - lo + 100_000));
    const state = { sqrtPriceX96: L.getSqrtPriceAtTick(tick), tick };
    const liq = randBig(100) + 1n;
    const up = L.getAmountsForLiquidity(state, lo, hi, liq, true);
    const down = L.getAmountsForLiquidity(state, lo, hi, liq, false);
    for (const k of ['amount0', 'amount1']) {
      assert.ok(up[k] >= down[k] && up[k] - down[k] <= 1n, `${k} lo=${lo} hi=${hi} tick=${tick}`);
    }
    if (tick < lo) assert.equal(up.amount1, 0n);
    if (tick >= hi) assert.equal(up.amount0, 0n);
  }
});

test('mulDiv rejects division by zero and overflow', () => {
  assert.throws(() => L.mulDiv(1n, 1n, 0n));
  assert.throws(() => L.mulDiv(1n << 255n, 4n, 1n));
  assert.equal(L.mulDivRoundingUp(10n, 1n, 3n), 4n);
});

test('deadlineFromNow uses the given clock', () => {
  assert.equal(L.deadlineFromNow(L.TX_DEADLINE_SEC, 1_000), BigInt(1_000 + L.TX_DEADLINE_SEC));
  assert.equal(typeof L.TX_DEADLINE_SEC, 'number');
});

for (const pool of ['USDC', 'HYPE']) {
  const P = L.lpPool(pool);

  /** Every payout pays the pool's two currencies to USER and nobody else; no TAKE is ever encoded. */
  const assertAllToUser = (steps) => {
    assert.ok(!steps.some((s) => s.name === 'TAKE'), 'no TAKE');
    const pairs = steps.filter((s) => s.name === 'TAKE_PAIR');
    assert.equal(pairs.length, 1);
    assert.equal(steps.at(-1).name, 'TAKE_PAIR');
    const [c0, c1, to] = decodeTakePair(pairs[0].param);
    assert.deepEqual([getAddress(c0), getAddress(c1), to], [getAddress(P.key.currency0), getAddress(P.key.currency1), USER]);
  };

  test(`[${pool}] buildCollect: DECREASE_LIQUIDITY(0) + TAKE_PAIR(user), all fees to the user`, () => {
    const req = L.buildCollect({ tokenId: 7n, recipient: USER, deadline: 1n, expectedFees: { amount0: 1_234_567n, amount1: 89n }, pool });
    const steps = decodeUnlock(req.args[0]);
    assert.deepEqual(steps.map((s) => s.name), ['DECREASE_LIQUIDITY', 'TAKE_PAIR']);
    const [tokenId, liquidity, min0, min1] = decodeModify(steps[0].param);
    assert.deepEqual([tokenId, liquidity, min0, min1], [7n, 0n, 0n, 0n]);
    assertAllToUser(steps);
    assert.equal(req.tx, undefined, 'no transaction value');
    assert.ok(req.preview.lines.some((l) => l.startsWith('You receive: ') && l.includes('all earned fees')));
  });

  test(`[${pool}] buildDecrease: DECREASE_LIQUIDITY(L, mins) [+ BURN_POSITION] + TAKE_PAIR(user)`, () => {
    for (const burn of [false, true]) {
      const req = L.buildDecrease({
        tokenId: 7n, liquidity: 10n ** 12n, amount0Min: 1n, amount1Min: 2n, recipient: USER, deadline: 1n, burn,
        expected: { amount0: 10n, amount1: 20n, fees: { amount0: 1000n, amount1: 2000n } }, pool,
      });
      const steps = decodeUnlock(req.args[0]);
      assert.deepEqual(steps.map((s) => s.name), burn ? ['DECREASE_LIQUIDITY', 'BURN_POSITION', 'TAKE_PAIR'] : ['DECREASE_LIQUIDITY', 'TAKE_PAIR']);
      const [tokenId, liquidity, min0, min1] = decodeModify(steps[0].param);
      assert.deepEqual([tokenId, liquidity, min0, min1], [7n, 10n ** 12n, 1n, 2n]);
      assertAllToUser(steps);
      assert.equal(req.tx, undefined, 'no transaction value');
      const receive = req.preview.lines.find((l) => l.startsWith('You receive: '));
      // principal + 100% of the fees: 10 + 1000 of token0, 20 + 2000 of KNTQ
      assert.ok(receive.includes(`${formatUnits(1010n, P.token0.decimals)} ${P.token0.symbol}`) && receive.includes(`${formatUnits(2020n, 18)} KNTQ`), receive);
    }
  });

  test(`[${pool}] payout calldata does not depend on the fee figures (they are display only)`, () => {
    const base = { tokenId: 9n, recipient: USER, deadline: 1n, pool };
    const collect0 = L.buildCollect(base).args[0];
    const dec0 = L.buildDecrease({ ...base, liquidity: 5n, amount0Min: 0n, amount1Min: 0n, burn: true }).args[0];
    for (let i = 0; i < 50; i++) {
      const fees = { amount0: randBig(100), amount1: randBig(100) };
      assert.equal(L.buildCollect({ ...base, expectedFees: fees }).args[0], collect0);
      assert.equal(L.buildDecrease({ ...base, liquidity: 5n, amount0Min: 0n, amount1Min: 0n, burn: true, expected: { amount0: 1n, amount1: 1n, fees } }).args[0], dec0);
    }
  });

  test(`[${pool}] buildBurnEmpty: BURN_POSITION + TAKE_PAIR(user)`, () => {
    const req = L.buildBurnEmpty({ tokenId: 7n, recipient: USER, deadline: 1n, pool });
    assert.deepEqual(decodeUnlock(req.args[0]).map((s) => s.name), ['BURN_POSITION', 'TAKE_PAIR']);
  });
}
