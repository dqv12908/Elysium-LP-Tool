// Fast offline checks of lib.mjs: no RPC, no anvil.  node --test test/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeAbiParameters, getAddress } from 'viem';
import * as L from '../../lib.mjs';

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
const decodeTake = (p) => decodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint256' }], p);
const decodeTakePair = (p) => decodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'address' }], p);

test('pool ids recomputed from the frozen keys match the hard-coded ids', () => {
  assert.equal(L.POOL_ID_OK, true);
  assert.equal(L.LP_POOL_IDS_OK, true);
  assert.equal(L.SWAP_POOL_IDS_OK, true);
});

test('fee constants are what the README discloses', () => {
  assert.equal(L.TOOL_FEE_BPS, 1000n);
  assert.equal(L.FEE_RECIPIENT, '0xd977de5063b91AbEAe53Bc19B56c08b0904b09c3');
});

test('toolFeeSplit: 10% floored, user keeps the rest, never negative', () => {
  assert.deepEqual(L.toolFeeSplit({ amount0: 5_000_000n, amount1: 20n * 10n ** 18n }), {
    fee0: 500_000n, fee1: 2n * 10n ** 18n, user0: 4_500_000n, user1: 18n * 10n ** 18n,
  });
  assert.deepEqual(L.toolFeeSplit({ amount0: 9n, amount1: 0n }), { fee0: 0n, fee1: 0n, user0: 9n, user1: 0n });
  assert.deepEqual(L.toolFeeSplit(undefined), { fee0: 0n, fee1: 0n, user0: 0n, user1: 0n });
  assert.throws(() => L.toolFeeSplit({ amount0: -1n, amount1: 0n }));
  for (let i = 0; i < 500; i++) {
    const a0 = randBig(128);
    const a1 = randBig(96);
    const s = L.toolFeeSplit({ amount0: a0, amount1: a1 });
    assert.equal(s.fee0 + s.user0, a0);
    assert.equal(s.fee1 + s.user1, a1);
    assert.ok(s.fee0 * 10000n <= a0 * L.TOOL_FEE_BPS && a0 * L.TOOL_FEE_BPS < (s.fee0 + 1n) * 10000n);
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

  test(`[${pool}] buildCollect: 10% TAKE to the fee recipient, rest to the user, no zero-amount TAKE`, () => {
    const fees = { amount0: 1_234_567n, amount1: 0n };
    const req = L.buildCollect({ tokenId: 7n, recipient: USER, deadline: 1n, expectedFees: fees, pool });
    const steps = decodeUnlock(req.args[0]);
    assert.deepEqual(steps.map((s) => s.name), ['DECREASE_LIQUIDITY', 'TAKE', 'TAKE_PAIR']);
    const [cur, to, amount] = decodeTake(steps[1].param);
    assert.equal(getAddress(cur), getAddress(P.key.currency0));
    assert.equal(to, L.FEE_RECIPIENT);
    assert.equal(amount, 123_456n);
    assert.equal(decodeTakePair(steps[2].param)[2], USER);
  });

  test(`[${pool}] buildCollect with zero fees encodes no TAKE`, () => {
    const req = L.buildCollect({ tokenId: 7n, recipient: USER, deadline: 1n, expectedFees: { amount0: 0n, amount1: 0n }, pool });
    assert.deepEqual(decodeUnlock(req.args[0]).map((s) => s.name), ['DECREASE_LIQUIDITY', 'TAKE_PAIR']);
  });

  test(`[${pool}] buildDecrease: fees are settled in their own segment before the principal`, () => {
    const req = L.buildDecrease({
      tokenId: 7n, liquidity: 10n ** 12n, amount0Min: 1n, amount1Min: 2n, recipient: USER, deadline: 1n, burn: true,
      expected: { amount0: 10n, amount1: 20n, fees: { amount0: 1000n, amount1: 2000n } }, pool,
    });
    const steps = decodeUnlock(req.args[0]);
    assert.deepEqual(steps.map((s) => s.name), ['DECREASE_LIQUIDITY', 'TAKE', 'TAKE', 'TAKE_PAIR', 'DECREASE_LIQUIDITY', 'BURN_POSITION', 'TAKE_PAIR']);
    const takes = steps.filter((s) => s.name === 'TAKE').map((s) => decodeTake(s.param));
    assert.deepEqual(takes.map(([, to, a]) => [to, a]), [[L.FEE_RECIPIENT, 100n], [L.FEE_RECIPIENT, 200n]]);
    for (const s of steps.filter((x) => x.name === 'TAKE_PAIR')) assert.equal(decodeTakePair(s.param)[2], USER);
  });

  test(`[${pool}] buildBurnEmpty takes no fee`, () => {
    const req = L.buildBurnEmpty({ tokenId: 7n, recipient: USER, deadline: 1n, pool });
    assert.deepEqual(decodeUnlock(req.args[0]).map((s) => s.name), ['BURN_POSITION', 'TAKE_PAIR']);
  });
}
