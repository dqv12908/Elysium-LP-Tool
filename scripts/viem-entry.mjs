// Entry for the vendored browser bundle (vendor/viem.mjs). List only what app.js and lib.mjs import from 'viem'.
// test/unit/vendor.test.mjs fails if either file imports a name that is missing here.
export {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  fallback,
  encodeAbiParameters,
  encodePacked,
  keccak256,
  parseAbi,
  parseAbiItem,
  decodeEventLog,
  formatUnits,
  parseUnits,
  getAddress,
  toHex,
  hexToBigInt,
  defineChain,
  encodeFunctionData,
  decodeErrorResult,
} from 'viem';
