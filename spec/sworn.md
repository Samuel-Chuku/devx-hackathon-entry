# Sworn: specification

Fully collateralised, oracle-free American options on Cardano, sold through a
fixed-price listing market. This is the rule-level statement the validators are
reviewed against. Rationale, trade-offs and the build plan are in
[`docs/design/2026-12-11-sworn-options.md`](../docs/design/2026-12-11-sworn-options.md).

Code: [`on-chain/validators/sworn_option.ak`](../on-chain/validators/sworn_option.ak),
[`on-chain/validators/sworn_listing.ak`](../on-chain/validators/sworn_listing.ak),
shared rules in [`on-chain/lib/sworn/core.ak`](../on-chain/lib/sworn/core.ak).

## Actors

| Actor | Does |
|---|---|
| Writer | Locks collateral and mints option tokens (Write); closes early (Close); takes back what was not exercised (Reclaim) |
| Holder | Anyone holding option tokens; exercises before expiry (Exercise) |
| Seller | Lists option tokens at a fixed price (List, a plain output); withdraws them (Cancel) |
| Buyer | Buys from a listing (Fill) |
| Admin | Holds the contracts-library Settings key; changes `SwornParams` via propose → delay → apply |

## Assets

- **Option token**: policy = `sworn_option` script hash; token name =
  `series_id = blake2b_224(cbor(SeriesParams))`. Fungible per series.
- **Underlying / quote**: any native asset; ADA is `("", "")`. The quote must be
  listed in `Settings.quote_assets` (preprod: `tUSD`, a stand-in for USDCx).
- **tUSD**: an unbacked test stand-in for USDCx, 6 decimals. Policy =
  `tusd_faucet` script hash (unparameterised: the same on every network);
  token name `tUSD`. An open faucet: anyone may mint up to 1,000 tUSD per
  transaction.
- **Settings NFT**: contracts-library `settings_typed`, holding
  `ProtocolSettings { params: SwornParams }`.

## Data

```
SeriesParams   { kind: Call | Put, underlying: Asset, quote: Asset,
                 strike_num: Int, strike_den: Int, unit_size: Int, expiry: POSIXTime }
PositionDatum  { series, writer: VerificationKeyHash, writer_payout: Address, outstanding: Int }
ListingDatum   { seller: VerificationKeyHash, seller_payout: Address, option: Asset,
                 price_asset: Asset, price_per_unit: Int }
SwornParams    { paused: Bool, fee_bps: Int, fee_address: Address, quote_assets: List<Asset> }
```

Derived per series:

| | Call | Put |
|---|---|---|
| `strike_pay` | `unit_size * strike_num / strike_den` (must divide exactly) | same |
| Collateral per token | `unit_size` of underlying | `strike_pay` of quote |
| Exerciser delivers per token | `strike_pay` of quote | `unit_size` of underlying |

## Validators

Both validators take `(settings_policy, settings_token_name)` as **parameters**;
Settings is never located through a datum or redeemer.

### `sworn_option` (mint + spend, one script hash)

A Position lives at `(payment: sworn_option, stake: the writer's own stake
credential)`, so the collateral keeps earning staking rewards and keeps its
governance vote.

**Mint `Write`**: mints `n` of exactly one token name.
- Settings reference input present and `!paused`.
- No Position is spent in the transaction, and there is exactly one output at
  `sworn_option`: the new Position.
- Its inline datum: `series_id(series) == token`, `outstanding == n`.
- Terms: `strike_num > 0`, `strike_den > 0`, `unit_size > 0`,
  `unit_size * strike_num % strike_den == 0`, `underlying != quote`,
  `quote ∈ quote_assets`.
- Validity range has both bounds finite and upper bound `< expiry`.
- Value: exactly `n × collateral-per-token` of the collateral asset and no other
  token. ADA collateral: lovelace equals that exactly. Other collateral: any
  lovelace (the writer's min-ADA). No reference script.

**Mint `BurnOnExercise` / `BurnOnClose`**: only with exactly one Position spent,
whose spend redeemer is `Exercise` / `Close` respectively. The spend checks the
exact amount.

**Spend `Exercise { units }`**: open to anyone.
- Exactly one Position spent in the transaction.
- `0 < units ≤ outstanding`; both bounds finite and upper bound `< expiry`.
- The policy's mint is exactly `[(series_id, -units)]`.
- Continuing Position (see below) with `outstanding - units`.
- `writer_payout` receives `≥ units × delivery-per-token` of the delivery asset
  in an output whose inline datum is this Position's `OutputReference`.

**Spend `Close { units }`**: writer signs. Same as Exercise minus time and payment.

**Spend `Reclaim`**: writer signs.
- `outstanding == 0`, or both bounds finite and lower bound `≥ expiry`.
- No token of the policy minted or burned.
- If `outstanding × collateral-per-token > 0`: `writer_payout` receives at least
  that much collateral, tagged with this Position's `OutputReference`.
- Several Positions may be reclaimed in one transaction (each payout is tagged).

**Continuing Position** after releasing collateral for some tokens:
- Exactly one output at `sworn_option` with the **same address** (payment and
  stake), the **same datum** except `outstanding`, no reference script.
- Exactly `remaining × collateral-per-token` of collateral and no other token;
  for non-ADA collateral, lovelace `≥` the input's (the writer's min-ADA stays).
- When `remaining == 0` and the collateral is ADA, there is no continuing
  output (it would hold 0 lovelace). Otherwise a `Position(0)` remains, which
  the writer can reclaim at once.

### `sworn_listing` (spend)

A listing is a plain output at `sworn_listing` holding option tokens and an
inline `ListingDatum`; creating one needs no script.

**`Fill { units }`**: open to anyone.
- Settings reference input present and `!paused`.
- Exactly one listing spent in the transaction.
- `units > 0`, `units ≤` tokens held.
- `price = units × price_per_unit`; `fee = price × fee_bps / 10_000` (rounds down).
- `fee_address` receives `≥ fee` of `price_asset`, tagged with the listing's
  `OutputReference` (skipped when `fee == 0`).
- `seller_payout` receives `≥ price - fee` of `price_asset`, tagged the same way.
  When the listing closes, the seller also gets back the listing's lovelace.
- Tokens left: exactly one output at the same address, identical datum, exactly
  the remaining tokens and no other token, lovelace `≥` the input's. None left:
  no output at `sworn_listing`.

**`Cancel`**: seller signs. Never reads Settings.

### `tusd_faucet` (mint, test token only)

- Mints only the token name `tUSD`, and nothing else under its policy in the
  same transaction.
- Mint: `0 < quantity ≤ 1_000_000_000` (1,000 tUSD) per transaction.
- Burn (negative quantity): always allowed.
- Never deployed to mainnet; it backs nothing.

## Transactions

| Transaction | Inputs | Mint | Outputs |
|---|---|---|---|
| Write | writer's wallet | `+n` series token (`Write`) | Position(n); tokens to the writer |
| Earn (Write + List) | writer's wallet | `+n` (`Write`) | Position(n); listing with the n tokens |
| Fill | listing; buyer's wallet | — | tagged seller payment; tagged fee; continuing listing; tokens to buyer |
| Exercise | Position; holder's tokens and payment | `-k` (`BurnOnExercise`) | tagged writer payment; continuing Position; collateral to holder |
| Close | Position; writer's tokens | `-k` (`BurnOnClose`) | continuing Position; released collateral |
| Reclaim | Position(s) | — | tagged collateral to `writer_payout` |
| Cancel | listing | — | anything (seller signs) |

Every transaction that reads Settings carries it as a **reference input**.

## Invariants

1. **Full collateral.** For every series, token supply ≤ Σ `outstanding` over
   its Positions, and every Position holds exactly `outstanding ×
   collateral-per-token`. Mint only with a matching new Position; burn only with
   a matching release.
2. **No default, no oracle, no liquidation.** Exercise needs only the tokens and
   the payment; nothing reads a price.
3. **Stake stays with the writer.** Continuing Positions keep the exact input
   address, so the stake credential never changes.
4. **Exits never pause.** `paused` blocks Write and Fill only. Exercise,
   Reclaim, Close and Cancel never read Settings.
5. **No double satisfaction.** Every payment a validator relies on is tagged
   with the consumed UTxO's `OutputReference`; Exercise, Close and Fill handle
   one script UTxO per transaction, so untagged continuing outputs and burns
   cannot be shared.
6. **Immutable terms.** `series`, `writer`, `writer_payout` and every listing
   field are fixed for the UTxO's life.

## Known limits (prototype)

- One Position per Exercise/Close transaction and one listing per Fill
  transaction (invariant 5). Buying across several listings takes several
  transactions.
- A Position or listing can be created at the script address with any datum.
  A malformed one can only lose its creator's own funds; the option token's
  value is backed by the mint rule, not by Position authenticity.
- ADA-collateral calls need `unit_size` above the script output's min-ADA
  (~2 ADA with this datum), or a partly exercised Position cannot exist. The
  off-chain Write builder refuses smaller ones.
- Tagged payments are outputs and need their min-UTxO (~1 ADA): a fee or
  small ADA price below it is padded by the buyer.
- Market-wide Position lookup needs an indexer that lists UTxOs by payment
  credential (Blockfrost/Demeter do; Yaci Store does not). A writer's own
  Positions are always found by their full address.
- Not audited.

## Off-chain conventions (not enforced on-chain)

- Positions sit at (sworn_option, the writer's stake key); listings sit at
  sworn_listing with no stake part, one address for the whole market.
- Transactions are valid for at most 3 minutes (and end before expiry for
  Write and Exercise), inside every network's time horizon.
- The web app enforces a minimum order of ~20 ADA premium and shows the full
  cost (premium, fee, padding, deposits) before signing.
