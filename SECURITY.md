# Security policy

This tool builds and asks you to sign transactions that move your funds. Bugs in it can cost money, so please report
them privately.

## Reporting a vulnerability

Use GitHub's private reporting: **Security → Report a vulnerability** on this repository. Please don't open a public
issue for anything that could put user funds at risk.

Useful details:

- what an attacker or a bug could make the tool do, such as sending tokens to the wrong address, overpaying the fee,
  approving too much, or signing a transaction other than the one in the preview;
- the steps or the input to reproduce it, and the commit you tested;
- whether it needs a malicious RPC, browser extension, or website, or happens on its own.

You should get an answer within a few days. Fixes go out as a new commit and release, and the reporter is credited
unless they ask not to be.

## In scope

- `lib.mjs`: math, encoding, transaction builders, fee split
- `app.js` and `index.html`: what is shown versus what is signed, wallet handling
- `serve.mjs`: the static server and the read-only RPC proxy
- `vendor/viem.mjs`: if it differs from a clean `npm run build:vendor`

Uniswap v4, Permit2, the tokens, MetaMask, and the Elysium chain are third-party systems. Report issues in them to their
own maintainers.
