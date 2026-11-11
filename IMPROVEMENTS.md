# Further suggestions

Follow-ups not done in the PR that added this file. That PR vendored viem, added a CSP and a `Host` check, added
offline unit tests and CI, fixed the fork tests (EIP-7702 sweeper on anvil's dev accounts), and added `FORK_BLOCK`,
`FORK_RPC_URL` and `REQUIRE_FORK`. Ordered by priority.

## Security

- **Reduce `innerHTML`.** `app.js` builds much of its DOM with template-literal `innerHTML` (about 40 places). The
  values look safe today (numbers or `esc()`-ed strings), but one missed `esc()` on chain-, RPC- or
  `localStorage`-derived text becomes XSS on a wallet-connected page. A tiny `h(tag, attrs, ...children)` helper that
  only uses `textContent`, or the `no-unsanitized` ESLint plugin, would stop regressions. The CSP added in this PR
  already blocks injected scripts, so this is defence in depth.
- **Self-host the fonts.** Google Fonts is the last third-party request. Self-hosting lets the CSP be `'self'` only and
  removes a request that reveals the user's IP.
- **Pin GitHub Actions by commit SHA** instead of `@v4` / `@v1` tags, and add Dependabot for `github-actions` and npm.
- **Releases.** Tag releases and publish checksums, so users can confirm they run a reviewed version.
- **Audit.** The README says the tool is unaudited. An external review of the `lib.mjs` builders and the fee path would
  help before promoting it widely.

## Tests

- **Pick a pinned `FORK_BLOCK` for CI.** The fork suites read live state. For example, the KNTQ/USDC pool is currently
  empty, and that alone fails a `verify-encoding` check. Pinning a block where both pools have liquidity, using an
  archive-capable RPC in `ELYSIUM_RPC_URL`, would make the weekly run deterministic.
- **`verify-swap`: "after swaps … max ≈ 0".** This check allows only 1e12 wei above the gas buffer, but the buffer comes
  from the base fee, which drifts between blocks. In recent runs, about 0.0012 HYPE stayed spendable and the check
  failed, both before and after this PR. Either read the context in the same block as the last swap, or allow one
  base-fee step of slack.
- **Commit the Uniswap source constants.** `verify-encoding.test.mjs` downloads `Actions.sol` and v4-periphery sources
  at test time and silently skips the comparison if that fails. Commit the expected values, together with the upstream
  commit they came from.
- **Move fork suites to `node:test`.** Each suite has its own `check()` / `summary()` and anvil startup. Moving them to
  `node:test`, with `fork-env.mjs` for setup, gives one runner and TAP output.

## Code structure

- **Split the large files.** `app.js` (~1,600 lines) and `lib.mjs` (~2,000 lines) could be split by area, such as
  `lib/math`, `lib/encoding`, `lib/builders`, `lib/swap`, `app/positions` and `app/migration`. Native ES modules need no
  build step, and `serve.mjs` would serve the folders from its allowlist. `verify-migrate.test.mjs` extracts functions
  from `app.js` by text search, so it would have to change at the same time.
- **Type checking without a build.** Add `// @ts-check` with JSDoc types, and run `tsc --noEmit --allowJs --checkJs`
  in CI. Mixing bigint and number is the most likely bug class here.
- **Lint and format.** Add ESLint and Prettier (or Biome) and run them in CI.
- **Storage keys.** `localStorage` keys still use the old `lp-helper:v1:*` prefix. That's fine, but if they're ever
  renamed, migrate the old values so users keep their saved tokenIds and migration progress.

## UX

- **RPC status.** Show whether reads go through the local proxy or the public fallback, and back off on repeated
  failures (HTTP 429). Mark data as stale instead of showing old numbers that look fresh.
- **Wallets.** Discovery already uses EIP-6963. Letting users pick any announced wallet, with MetaMask as the default,
  would help Rabby users and others.
- **Accessibility.** Add `aria-live` to the quote and status boxes that update asynchronously, and make sure the
  confirmation dialog traps focus and closes with Esc.
- **Screenshots.** Add a screenshot or a short GIF to the README.
