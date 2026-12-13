# Sworn test report

Date: 2026-12-13. Clean clone of commit `b932bbd`, the submitted commit. The previous run (2026-12-12, commit `673d7a1`) is summarised where numbers changed.

## Summary

- **`just build` and `just test` pass from a clean clone**, devnet end-to-end test included. The repo was cloned into an empty folder with no `.env` secrets and no `node_modules`: `just build` took 61 s, `just test` 2 min 20 s. Earlier clean clones: `673d7a1` took 2 min 8 s and 2 min 16 s; `ace57a0`, before the web redesign, 44 s and 2 min 4 s.
- **190 automated checks pass, none fail**: 82 Aiken checks, 33 off-chain unit tests, 1 devnet end-to-end test, 74 web unit tests (the off-chain count of 34 includes the end-to-end test, which is skipped when no devnet is up and runs inside `just test-integration`).
- **Every rule in design §14 has a test that fails when the rule is broken.** Each rule was mutation-checked: deleted in a scratch copy, then `aiken check` run, which turned that rule's own test red. One rule (`k > 0` on Exercise and Close) is redundant: its test stays red without it, because another rule already rejects the same transaction (see below).
- **The web app's money logic is mutation-checked too**: 12 deliberate breaks (history read wrong, payoff signs flipped, minimum order rounded down, money rounded, expired listings shown, …), each caught by a web test.
- **On preprod**, the scripted demo ran 17 transactions on real wallets. The redesigned web app (https://sworn-jade.vercel.app) was then run end to end with two Eternl wallets, recorded for the demo video: wallet A wrote and listed 40 ADA of calls settled in tUSDM; wallet B bought 2 options paying tUSDM and exercised them, paying 6.80 tUSDM for 40 ADA from the locked collateral; both wallets' Activity showed the right amounts.
- **Staking keeps working while ADA is locked.** The writer's Position output carries the writer's own stake credential. During the run the writer's stake key stayed delegated to its pool, and Cardanoscan's stake page counted the locked ADA in the stake (20,022 ADA at the time).
- **tUSDM (Moneta's preprod USDM) is a live settlement asset.** It was added to Settings `quote_assets` through the contracts-library propose and apply steps (preprod transactions `ee160248…` and `73a5c481…`), and tUSDM-settled and tUSDM-paid options were written, bought and exercised in the run above.

## How the on-chain tests are built

Each `fail` test starts from a valid transaction built next to it and breaks exactly one rule. A test that only fails for an unrelated reason would prove nothing, so the mutation check confirms the link: remove the rule from the validator, and the test that names it must stop failing for the right reason (it goes red).

## Rule by rule (design §14)

| Rule | Tests that fail when the rule is broken | Mutation check |
|---|---|---|
| Write mints only with matching collateral | `write_fail_collateral_short`, `write_fail_put_collateral_short`, `write_fail_no_position`, `write_fail_outstanding_mismatch`, `write_fail_spends_a_position` | caught |
| Series binding (token name = hash of the terms) | `write_fail_series_binding`; golden vectors `series_id_golden_call`, `series_id_golden_put` (also asserted off-chain) | caught |
| Strike divisibility | `write_fail_strike_not_divisible` | caught |
| Quote asset must be listed in Settings | `write_fail_quote_not_in_settings` | caught |
| Write before expiry, bounded validity | `write_fail_at_expiry`, `write_fail_unbounded` | caught |
| Exercise before expiry only | `exercise_fail_at_expiry`, `exercise_fail_after_expiry`, `exercise_fail_unbounded_upper` | caught |
| Exercise conservation (call and put) | `exercise_fail_call_over_release`, `exercise_fail_put_over_release`, `exercise_fail_call_underpaid`, `exercise_fail_put_underpaid` | caught |
| Exercise burns exactly k | `exercise_fail_burns_k_minus_1`, `exercise_fail_k_over_outstanding`, `exercise_fail_k_zero` | caught, except `k > 0` (redundant, below) |
| Datum immutability | `exercise_fail_writer_changed`, `exercise_fail_payout_changed`, `exercise_fail_series_changed` | caught |
| Stake credential preserved | `exercise_fail_stake_changed` | caught |
| Double satisfaction | `exercise_fail_double_satisfaction`, `exercise_fail_payment_untagged`, `exercise_fail_shared_burn`, `fill_fail_fee_untagged`, `fill_fail_two_listings_one_tx` | caught |
| Burns only with a matching Position spend | `burn_fail_without_position`, `burn_fail_redeemer_mismatch` | caught |
| Reclaim access | `reclaim_fail_without_writer_signature`, `reclaim_fail_before_expiry_with_outstanding`, `reclaim_fail_collateral_not_to_payout`, `reclaim_fail_with_burn` | caught |
| Close | `close_fail_burns_fewer_than_claimed`, `close_fail_without_writer_signature` | caught |
| Listing fill (fee model (b), 10%) | `fill_fail_seller_underpaid`, `fill_fail_usd_seller_underpaid`, `fill_fail_fee_short`, `fill_fail_fee_missing`, `fill_fail_fee_untagged`, `fill_fail_continuing_datum_changed`, `fill_fail_continuing_short_tokens`, `fill_fail_units_zero`, `fill_fail_units_over_held` | caught |
| Listing cancel | `cancel_fail_without_seller_signature` | caught |
| Listing close returns min-ADA | `fill_fail_closing_keeps_min_ada` | caught |
| Pause: Write and Fill fail | `write_fail_paused`, `fill_fail_paused` | caught |
| Pause: exits still work | `exercise_works_when_paused`, `close_works_when_paused`, `reclaim_works_when_paused`, `cancel_works_when_paused` | (these pass by design: Exercise, Close, Reclaim and Cancel never read Settings) |
| Settings source (validator parameters) | `write_fail_settings_wrong_policy`, `fill_fail_settings_wrong_policy` | caught |
| tUSD faucet | `faucet_fail_above_cap`, `faucet_fail_other_name`, `faucet_fail_second_name` | caught (each of the 3 rules turns its own test red) |
| Devnet e2e | the call and put lifecycle, below | n/a |

Valid-path tests that must pass: `write_call`, `write_put`, `write_and_list`, `exercise_call_partial`, `exercise_put_partial`, `exercise_call_full_closes_position`, `exercise_put_full_leaves_position_zero`, `exercise_continuing_unchanged`, `close`, `close_put_all`, `reclaim_after_expiry`, `reclaim_put_after_expiry`, `reclaim_position_zero_before_expiry`, `fill_partial_ada`, `fill_partial_usd`, `fill_all_closes_listing`, `fill_all_usd_returns_min_ada`, `cancel`, `faucet_mints_the_cap`, `faucet_mints_less`, `faucet_burns_any_amount`, `strike_pay_exact`.

**The one redundant rule.** Exercise and Close require `k > 0`. Deleting that check leaves `exercise_fail_k_zero` red, because the burn rule (`burns exactly k`) already rejects it: the ledger never holds a mint entry with quantity 0, so a "burn 0" transaction has no burn to match. The check stays as a second guard.

## Off-chain and end-to-end

- **Unit tests (33)**: datum encodings and round trips, the series-id golden vector (byte for byte against Aiken's `cbor.serialise`), strike and fee arithmetic, collateral values (including a put closed to zero), reading the stake key from a base address (the S0 spike mistake that stranded 5 tADA), Settings encoding and decoding, script derivation, the tUSD faucet's policy id and amount guard.
- **Devnet end-to-end (`just test`)**: on a fresh Yaci devnet, for one call and one put: get test dollars, Earn (write 3 and list), Fill 2 (seller and fee payments checked, tagged), Exercise 1 (writer's payment checked, tagged), Cancel, Close 1, then after expiry Reclaim both Positions in one transaction. Every token balance is asserted exactly at the end, along with each Position's outstanding count and collateral after every step.
- **Web (74)**, all logic that decides money or what the user is shown, tested without rendering (46 from the earlier run are listed below, then the 28 added since):
  - *Full cost before signing (4)*: the wallet's change from a built transaction, fee, deposits and top-ups included.
  - *Payoff (18)*: for writing a call or a put and buying either, paid in ADA or tUSD: each breakeven is where the profit/loss line really crosses zero; a buyer can never lose more than the premium and a writer never make more than it; the preprod demo listing (10 ADA at $0.80 for 5 ADA) breaks even at $1.60. The minimum order: the fewest options reaching 20 ADA / 20 tUSD, capped at the whole listing, which is always allowed.
  - *History (11)*: built from Blockfrost-shaped transactions with the real datum encoders. Premium earned counts only datum-tagged Fill payments, subtracts the deposit a sold-out listing hands back, keeps tUSD apart, and ignores change, reference inputs and transactions without a listing. Exercised / closed / reclaimed: a holder exercising your options, you exercising someone else's, closing part or all of a Position early (a close, not a reclaim), reclaiming after expiry; reference and collateral inputs, newly written Positions and listing datums are not events.
  - *Market (5)*: only live listings with known terms; soonest expiry first, then strike; within a series ADA prices before tUSD, cheapest first; kind filter and search.
  - *Formats (8)*: grouped amounts with their unit, every significant decimal kept, strikes exact, a breakeven never displayed equal to its strike, minute countdowns, series labels.

  - *Added since (28)*: dollars: tUSDM's unit (Moneta's CIP-68 token) and its place first, only the dollars Settings allow offered, amounts per dollar never added together, the minimum order counting tUSDM like any dollar. History: Activity's filter (calls/puts, kinds, both together) and 12-row pages, newest first; collateral-return outputs ignored, so a purchase no longer showed thousands of ADA received (a bug found by hand in the run-through). Market: "pay with" shows only listings priced in that asset; one listing per option per buyer. Terms: option counts that split the size evenly, never below the minimum deposit, at most 100. Transaction results: a result stays in the card that started it across reloads and remounts.

**Web mutation check.** Each of these was applied to the source in turn and the web tests run; every one turned a test red: own close counted as a holder's exercise; a sold-out listing's deposit counted as premium; reference inputs counted; change counted as premium; a reclaim before expiry; the put breakeven sign; the minimum order rounded down; the whole listing refused below the minimum; the call writer's upside sign; ADA-before-tUSD ordering; expired listings shown; money rounded to two decimals. (The reclaim-before-expiry break was missed at first; the "closing all of it early" test was added for it.)

## Not covered by automated tests, and why

| What | Why | How it was checked instead |
|---|---|---|
| CIP-30 signing in the browser | Needs a real wallet extension and a person to approve | By hand on preprod with Eternl: first on the original app (test dollars, buying puts and calls, exercising, writing), then on the redesigned app with two wallets (write and list, buy with tUSDM, exercise), recorded for the demo video |
| Rendering of the web pages | The logic behind them is unit-tested above; no component or visual tests in the hackathon scope | Headless Chrome screenshots of every page at 1440×900 and 1920×1080, light and dark, sidebar expanded and collapsed, compared against the design system. Portfolio and Market were also checked against live preprod data through a read-only stand-in wallet (public demo addresses, cannot sign), and a real purchase was built in-browser and its review checked: 5.00 ADA premium (4.50 to the seller, 0.50 fee) + 0.68 ADA deposit top-up + 0.27 ADA network fee = 5.95 ADA |
| The web app's one-transaction-at-a-time lock | Added after a double-spend refusal found by hand; needs two wallet signatures in a row to exercise | Reproduced by hand before the fix; no double-spend refusal in the Eternl run-through on the redesigned app |
| Treasury 2-of-3 rule | The treasury is outside design §14 and the devnet e2e | On a devnet: a 1-of-3 payout was rejected by the script, 2-of-3 built; on preprod the demo paid out with 2 of 3 signatures |
| Reference scripts | The e2e attaches scripts inline | Every preprod demo transaction and the devnet rehearsal used the published reference scripts |
| Market-wide Position lookup (`script1…` credential) | Yaci Store (devnet) does not support it | Checked against Demeter on preprod: the web Market and the demo both use it |
| Pause through propose and apply on a live instance | Kept out of the e2e to keep `just test` near 2 minutes | The pause rules are Aiken tests; the e2e launches a second Settings already paused and checks Write is refused (by the off-chain builder, before submitting) |
| End-to-end refusals | The e2e's two refusals (paused Write, early Reclaim) are caught by off-chain checks before submission | The matching on-chain rules have their own Aiken tests above |

Not audited. The contracts-library dependency is pre-release (v0.x) and not audited either.
