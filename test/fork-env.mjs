// Shared anvil fork setup for every fork suite.
//   FORK_RPC_URL   upstream to fork from (default: the public Elysium RPC)
//   FORK_BLOCK     fork at this block number for reproducible runs (default: latest)
//   REQUIRE_FORK=1 fail instead of skipping when the upstream is unreachable (set in CI)
import * as L from '../lib.mjs';

export const FORK_SOURCE = process.env.FORK_RPC_URL || L.RPC_URL;
const FORK_BLOCK = process.env.FORK_BLOCK?.trim() || '';
if (FORK_BLOCK && !/^\d+$/.test(FORK_BLOCK)) throw new Error(`FORK_BLOCK must be a block number, got '${FORK_BLOCK}'`);

export function anvilForkArgs(port) {
  return [
    '--fork-url', FORK_SOURCE,
    ...(FORK_BLOCK ? ['--fork-block-number', FORK_BLOCK] : []),
    '--port', String(port), '--chain-id', String(L.CHAIN_ID), '--silent',
  ];
}

async function call(url, method, params = []) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

/**
 * Run once anvil answers, before any test transaction:
 * - Mine one block. Elysium is an Arbitrum-Orbit chain whose headers have no excessBlobGas, so anvil rejects calls on
 *   the forked block until it has a local one.
 * - Strip code from anvil's dev accounts. Their keys are public, and on Elysium mainnet they carry EIP-7702 delegations
 *   (0xef0100…) to sweeper contracts that forward any native HYPE they receive. Left in place, every native-HYPE
 *   balance check in the suites reads 0.
 */
export async function prepareFork(url) {
  await call(url, 'evm_mine');
  const cleared = [];
  for (const a of await call(url, 'eth_accounts')) {
    if ((await call(url, 'eth_getCode', [a, 'latest'])) !== '0x') {
      await call(url, 'anvil_setCode', [a, '0x']);
      cleared.push(a);
    }
  }
  if (cleared.length) console.log(`• fork: removed delegated code from ${cleared.length} anvil dev account(s)`);
}

/** The upstream RPC can't be reached: skip the fork part, or fail when REQUIRE_FORK=1. */
export function forkUnavailable(what = 'fork part') {
  const msg = `${FORK_SOURCE} unreachable or wrong chain id`;
  if (process.env.REQUIRE_FORK === '1') throw new Error(`REQUIRE_FORK=1 but ${msg}`);
  console.log(`SKIP ${what}: ${msg}`);
}
