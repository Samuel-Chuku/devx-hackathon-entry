//// sworn_option: mints option tokens (policy id == script hash) and guards
//// the Position UTxOs that collateralise them. Design §2.1–§2.3, §13.
////
//// A Position lives at (sworn_option, the writer's own stake credential), so
//// the collateral keeps its staking rewards and governance vote. Settings is
//// read only by Write; Exercise, Reclaim and Close never depend on it, so a
//// pause can never freeze anyone's funds.

use aiken/cbor
use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/interval
use cardano/address.{Script}
use cardano/assets.{
  AssetName, Assets, PolicyId, from_lovelace, lovelace_of, merge, tokens,
}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Spend, Transaction, find_input,
}
use sworn/core.{
  collateral, delivery, holds_exactly, inputs_at, is_ada, outputs_at,
  paid_tagged, read_settings, series_id, signed_by, valid_before, valid_from,
  valid_terms,
}
use sworn/fixtures as f
use sworn/types.{
  BurnOnClose, BurnOnExercise, Close, Exercise, OptionMintRedeemer,
  OptionSpendRedeemer, PositionDatum, Put, Reclaim, SeriesParams,
  SeriesParams as Series, Write,
}

validator sworn_option(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  mint(redeemer: OptionMintRedeemer, policy_id: PolicyId, tx: Transaction) {
    when redeemer is {
      // Mint n tokens of one series only alongside exactly one new Position
      // holding exactly n tokens' worth of collateral. No Position may be
      // spent in the same transaction, so every output here is a new one.
      Write -> {
        expect [Pair(token, n)] = dict.to_pairs(tokens(tx.mint, policy_id))
        let params = read_settings(tx, settings_policy, settings_token_name)
        expect [] = inputs_at(tx, policy_id)
        expect [out] = outputs_at(tx, policy_id)
        expect InlineDatum(raw) = out.datum
        expect pos: PositionDatum = raw
        let s = pos.series
        let (c_asset, c_per) = collateral(s)
        and {
          !params.paused,
          n > 0,
          token == series_id(s),
          pos.outstanding == n,
          valid_terms(s),
          list.has(params.quote_assets, s.quote),
          valid_before(tx, s.expiry),
          holds_exactly(out.value, c_asset, n * c_per),
          out.reference_script == None,
        }
      }
      // Burns ride along with exactly one Position spent by the matching
      // redeemer; that spend checks the exact amount and the collateral.
      BurnOnExercise -> burn_matches(tx, policy_id, True)
      BurnOnClose -> burn_matches(tx, policy_id, False)
    }
  }

  spend(
    datum: Option<PositionDatum>,
    redeemer: OptionSpendRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(pos) = datum
    expect Some(own) = find_input(tx.inputs, own_ref)
    expect Script(own_hash) = own.output.address.payment_credential
    let s = pos.series
    when redeemer is {
      // Holder burns `units` tokens before expiry, delivers the strike (call)
      // or the underlying (put) to the writer, and takes exactly
      // `units` tokens' worth of collateral.
      Exercise { units } -> {
        let (d_asset, d_per) = delivery(s)
        and {
          single_position(tx, own_hash),
          units > 0,
          units <= pos.outstanding,
          valid_before(tx, s.expiry),
          burns_exactly(tx, own_hash, s, units),
          continues(tx, own, own_hash, pos, pos.outstanding - units),
          paid_tagged(tx, pos.writer_payout, own_ref, d_asset, units * d_per, 0),
        }
      }
      // Writer burns `units` tokens they hold, any time, and takes exactly
      // `units` tokens' worth of collateral.
      Close { units } -> and {
          signed_by(tx, pos.writer),
          single_position(tx, own_hash),
          units > 0,
          units <= pos.outstanding,
          burns_exactly(tx, own_hash, s, units),
          continues(tx, own, own_hash, pos, pos.outstanding - units),
        }
      // After expiry (or immediately once nothing is outstanding) the writer
      // takes the remaining collateral to writer_payout.
      Reclaim -> {
        let (c_asset, c_per) = collateral(s)
        let locked = pos.outstanding * c_per
        and {
          signed_by(tx, pos.writer),
          or {
            pos.outstanding == 0,
            valid_from(tx, s.expiry),
          },
          dict.is_empty(tokens(tx.mint, own_hash)),
          or {
            locked == 0,
            paid_tagged(tx, pos.writer_payout, own_ref, c_asset, locked, 0),
          },
        }
      }
    }
  }

  else(_) {
    fail
  }
}

/// Exercise and Close handle one Position per transaction, so burns and
/// continuing outputs cannot be shared between Positions.
fn single_position(tx: Transaction, own_hash: ByteArray) -> Bool {
  when inputs_at(tx, own_hash) is {
    [_] -> True
    _ -> False
  }
}

fn burns_exactly(
  tx: Transaction,
  own_hash: ByteArray,
  s: SeriesParams,
  units: Int,
) -> Bool {
  dict.to_pairs(tokens(tx.mint, own_hash)) == [Pair(series_id(s), -units)]
}

/// The continuing Position after releasing collateral for some tokens: same
/// address (payment and stake), same datum except `outstanding`, exactly the
/// collateral for `remaining` tokens. An ADA-collateral Position with nothing
/// left closes (it would hold 0 lovelace); any other keeps a Position(0) the
/// writer can reclaim at once, with its min-ADA intact.
fn continues(
  tx: Transaction,
  own: Input,
  own_hash: ByteArray,
  pos: PositionDatum,
  remaining: Int,
) -> Bool {
  let (c_asset, c_per) = collateral(pos.series)
  let outs = outputs_at(tx, own_hash)
  if remaining == 0 && is_ada(c_asset) {
    outs == []
  } else {
    expect [out] = outs
    let next: Data = PositionDatum { ..pos, outstanding: remaining }
    and {
      out.address == own.output.address,
      out.datum == InlineDatum(next),
      out.reference_script == None,
      holds_exactly(out.value, c_asset, remaining * c_per),
      or {
        is_ada(c_asset),
        lovelace_of(out.value) >= lovelace_of(own.output.value),
      },
    }
  }
}

/// A burn is only valid next to exactly one Position spent with the matching
/// redeemer.
fn burn_matches(tx: Transaction, policy_id: PolicyId, exercise: Bool) -> Bool {
  expect [own] = inputs_at(tx, policy_id)
  expect Some(raw) = pairs.get_first(tx.redeemers, Spend(own.output_reference))
  expect r: OptionSpendRedeemer = raw
  when r is {
    Exercise { .. } -> exercise
    Close { .. } -> !exercise
    Reclaim -> False
  }
}

// ================================================================= TESTS ===
// One test per rule in design §14; each `fail` test breaks exactly one rule
// of an otherwise valid transaction built next to it.

fn run_mint(r: OptionMintRedeemer, t: Transaction) -> Bool {
  sworn_option.mint(f.settings_policy, f.settings_token, r, f.option_hash, t)
}

fn run_spend(
  d: PositionDatum,
  r: OptionSpendRedeemer,
  i: Int,
  t: Transaction,
) -> Bool {
  sworn_option.spend(
    f.settings_policy,
    f.settings_token,
    Some(d),
    r,
    f.ref(i),
    t,
  )
}

fn put() -> Series {
  f.series(Put)
}

fn usd(n: Int) -> Assets {
  f.of(f.tusd, n)
}

// ------------------------------------------------------------------ Write ---

fn write_tx(s: Series, n: Int, outs: List<Output>) -> Transaction {
  f.tx(
    [],
    [f.settings_input(False)],
    outs,
    f.options(s, n),
    0,
    f.before_expiry,
    [],
  )
}

fn good_write(s: Series, n: Int) -> Transaction {
  write_tx(s, n, [f.position_output(f.position(s, n))])
}

test write_call() {
  run_mint(Write, good_write(f.call(), 3))
}

test write_put() {
  run_mint(Write, good_write(put(), 3))
}

// Earn: Write + List in one transaction.
test write_and_list() {
  let s = f.call()
  run_mint(
    Write,
    write_tx(
      s,
      3,
      [
        f.position_output(f.position(s, 3)),
        f.listing_output(f.listing(s, f.ada, 1_000_000), 3),
      ],
    ),
  )
}

test write_fail_collateral_short() fail {
  let s = f.call()
  let out = Output {
    ..f.position_output(f.position(s, 3)),
    value: f.collateral_value(s, 2),
  }
  run_mint(Write, write_tx(s, 3, [out]))
}

test write_fail_put_collateral_short() fail {
  let s = put()
  let out = Output {
    ..f.position_output(f.position(s, 3)),
    value: f.collateral_value(s, 2),
  }
  run_mint(Write, write_tx(s, 3, [out]))
}

test write_fail_no_position() fail {
  run_mint(Write, write_tx(f.call(), 3, []))
}

test write_fail_outstanding_mismatch() fail {
  let s = f.call()
  // 3 minted and collateral for 3, but the datum claims 4 outstanding.
  let out = Output {
    ..f.position_output(f.position(s, 4)),
    value: f.collateral_value(s, 3),
  }
  run_mint(Write, write_tx(s, 3, [out]))
}

test write_fail_series_binding() fail {
  let s = f.call()
  let other = Series { ..s, strike_num: 3 }
  let t = f.tx(
    [],
    [f.settings_input(False)],
    [f.position_output(f.position(s, 3))],
    f.options(other, 3),
    0,
    f.before_expiry,
    [],
  )
  run_mint(Write, t)
}

test write_fail_strike_not_divisible() fail {
  // 10_000_000 * 1 / 3 is not whole.
  let s = Series { ..f.call(), strike_den: 3 }
  run_mint(Write, good_write(s, 3))
}

test write_fail_at_expiry() fail {
  let s = f.call()
  run_mint(
    Write,
    Transaction {
      ..good_write(s, 3),
      validity_range: interval.between(0, f.expiry),
    },
  )
}

test write_fail_unbounded() fail {
  let s = f.call()
  run_mint(
    Write,
    Transaction { ..good_write(s, 3), validity_range: interval.after(0) },
  )
}

test write_fail_quote_not_in_settings() fail {
  let s = Series { ..f.call(), quote: (f.other_policy, "USDX") }
  run_mint(Write, good_write(s, 3))
}

test write_fail_paused() fail {
  let s = f.call()
  run_mint(
    Write,
    Transaction {
      ..good_write(s, 3),
      reference_inputs: [f.settings_input(True)],
    },
  )
}

test write_fail_settings_wrong_policy() fail {
  let s = f.call()
  run_mint(
    Write,
    Transaction {
      ..good_write(s, 3),
      reference_inputs: [f.settings_input_under(f.other_policy, False)],
    },
  )
}

test write_fail_spends_a_position() fail {
  let s = f.call()
  run_mint(
    Write,
    Transaction {
      ..good_write(s, 3),
      inputs: [f.position_input(0, f.position(s, 1))],
    },
  )
}

// --------------------------------------------------------------- Exercise ---

/// What the holder delivers to the writer for `k` tokens.
fn delivery_value(s: Series, k: Int) -> Assets {
  when s.kind is {
    types.Call -> merge(usd(k * 5_000_000), from_lovelace(2_000_000))
    Put -> from_lovelace(k * 10_000_000)
  }
}

fn continuing(s: Series, n: Int, k: Int) -> List<Output> {
  if n - k == 0 && s.kind == types.Call {
    []
  } else {
    [f.position_output(f.position(s, n - k))]
  }
}

fn exercise_tx(
  s: Series,
  n: Int,
  k: Int,
  outs: List<Output>,
  burn: Int,
) -> Transaction {
  let r: Data = Exercise { units: k }
  Transaction {
    ..f.tx(
      [f.position_input(0, f.position(s, n))],
      [],
      outs,
      f.options(s, -burn),
      0,
      f.before_expiry,
      [],
    ),
    redeemers: [Pair(Spend(f.ref(0)), r)],
  }
}

fn good_exercise(s: Series, n: Int, k: Int) -> Transaction {
  exercise_tx(
    s,
    n,
    k,
    list.concat(
      continuing(s, n, k),
      [f.pay_tagged(f.writer_payout(), f.ref(0), delivery_value(s, k))],
    ),
    k,
  )
}

fn exercise_ok(s: Series, n: Int, k: Int, t: Transaction) -> Bool {
  run_spend(f.position(s, n), Exercise { units: k }, 0, t) && run_mint(
    BurnOnExercise,
    t,
  )
}

fn exercise(s: Series, n: Int, k: Int, t: Transaction) -> Bool {
  run_spend(f.position(s, n), Exercise { units: k }, 0, t)
}

test exercise_call_partial() {
  exercise_ok(f.call(), 3, 1, good_exercise(f.call(), 3, 1))
}

test exercise_put_partial() {
  exercise_ok(put(), 3, 2, good_exercise(put(), 3, 2))
}

test exercise_call_full_closes_position() {
  exercise_ok(f.call(), 3, 3, good_exercise(f.call(), 3, 3))
}

test exercise_put_full_leaves_position_zero() {
  exercise_ok(put(), 3, 3, good_exercise(put(), 3, 3))
}

test exercise_works_when_paused() {
  let t = Transaction {
    ..good_exercise(f.call(), 3, 1),
    reference_inputs: [f.settings_input(True)],
  }
  exercise_ok(f.call(), 3, 1, t)
}

test exercise_fail_at_expiry() fail {
  let t = Transaction {
    ..good_exercise(f.call(), 3, 1),
    validity_range: interval.between(0, f.expiry),
  }
  exercise(f.call(), 3, 1, t)
}

test exercise_fail_after_expiry() fail {
  let t = Transaction {
    ..good_exercise(f.call(), 3, 1),
    validity_range: interval.between(f.expiry + 1, f.expiry + 10),
  }
  exercise(f.call(), 3, 1, t)
}

test exercise_fail_unbounded_upper() fail {
  let t = Transaction {
    ..good_exercise(f.call(), 3, 1),
    validity_range: interval.after(0),
  }
  exercise(f.call(), 3, 1, t)
}

test exercise_fail_call_over_release() fail {
  let s = f.call()
  let short = Output {
    ..f.position_output(f.position(s, 2)),
    value: f.collateral_value(s, 1),
  }
  let t = exercise_tx(
    s,
    3,
    1,
    [short, f.pay_tagged(f.writer_payout(), f.ref(0), delivery_value(s, 1))],
    1,
  )
  exercise(s, 3, 1, t)
}

test exercise_fail_put_over_release() fail {
  let s = put()
  let short = Output {
    ..f.position_output(f.position(s, 2)),
    value: f.collateral_value(s, 1),
  }
  let t = exercise_tx(
    s,
    3,
    1,
    [short, f.pay_tagged(f.writer_payout(), f.ref(0), delivery_value(s, 1))],
    1,
  )
  exercise(s, 3, 1, t)
}

test exercise_fail_call_underpaid() fail {
  let s = f.call()
  let paid = merge(usd(5_000_000 - 1), from_lovelace(2_000_000))
  let t = exercise_tx(
    s,
    3,
    1,
    [
      f.position_output(f.position(s, 2)),
      f.pay_tagged(f.writer_payout(), f.ref(0), paid),
    ],
    1,
  )
  exercise(s, 3, 1, t)
}

test exercise_fail_put_underpaid() fail {
  let s = put()
  let t = exercise_tx(
    s,
    3,
    1,
    [
      f.position_output(f.position(s, 2)),
      f.pay_tagged(f.writer_payout(), f.ref(0), from_lovelace(10_000_000 - 1)),
    ],
    1,
  )
  exercise(s, 3, 1, t)
}

test exercise_fail_burns_k_minus_1() fail {
  let s = f.call()
  let ok = good_exercise(s, 3, 2)
  exercise(s, 3, 2, Transaction { ..ok, mint: f.options(s, -1) })
}

test exercise_fail_k_over_outstanding() fail {
  let s = f.call()
  exercise(s, 3, 4, good_exercise(s, 3, 4))
}

test exercise_fail_k_zero() fail {
  let s = f.call()
  exercise(s, 3, 0, good_exercise(s, 3, 0))
}

fn exercise_with_continuing(d: PositionDatum, addr_stake: ByteArray) -> Bool {
  let s = f.call()
  let cont = Output {
    ..f.position_output(d),
    address: f.script_at(f.option_hash, addr_stake),
  }
  let t = exercise_tx(
    s,
    3,
    1,
    [cont, f.pay_tagged(f.writer_payout(), f.ref(0), delivery_value(s, 1))],
    1,
  )
  exercise(s, 3, 1, t)
}

test exercise_continuing_unchanged() {
  exercise_with_continuing(f.position(f.call(), 2), f.writer_stake)
}

test exercise_fail_writer_changed() fail {
  exercise_with_continuing(
    PositionDatum { ..f.position(f.call(), 2), writer: f.holder },
    f.writer_stake,
  )
}

test exercise_fail_payout_changed() fail {
  exercise_with_continuing(
    PositionDatum {
      ..f.position(f.call(), 2),
      writer_payout: f.key_address(f.holder),
    },
    f.writer_stake,
  )
}

test exercise_fail_series_changed() fail {
  exercise_with_continuing(
    PositionDatum {
      ..f.position(f.call(), 2),
      series: Series { ..f.call(), expiry: f.expiry + 1 },
    },
    f.writer_stake,
  )
}

test exercise_fail_stake_changed() fail {
  exercise_with_continuing(f.position(f.call(), 2), f.other_stake)
}

test exercise_fail_payment_untagged() fail {
  let s = f.call()
  let t = exercise_tx(
    s,
    3,
    1,
    [
      f.position_output(f.position(s, 2)),
      f.pay(f.writer_payout(), delivery_value(s, 1)),
    ],
    1,
  )
  exercise(s, 3, 1, t)
}

// Two Positions of the same writer, one tagged payment covering only one.
test exercise_fail_double_satisfaction() fail {
  let s = f.call()
  let d = f.position(s, 3)
  let r: Data = Exercise { units: 1 }
  let t = Transaction {
    ..f.tx(
      [f.position_input(0, d), f.position_input(1, d)],
      [],
      [
        f.position_output(f.position(s, 2)),
        f.position_output(f.position(s, 2)),
        f.pay_tagged(f.writer_payout(), f.ref(0), delivery_value(s, 1)),
      ],
      f.options(s, -2),
      0,
      f.before_expiry,
      [],
    ),
    redeemers: [Pair(Spend(f.ref(0)), r), Pair(Spend(f.ref(1)), r)],
  }
  run_spend(d, Exercise { units: 1 }, 1, t)
}

// Two 1-token ADA call Positions exercised together, each writer paid and
// tagged, but only ONE token burned: each spend alone sees "burn of 1".
// Only the one-Position-per-transaction rule stops 2x collateral for 1 token.
test exercise_fail_shared_burn() fail {
  let s = f.call()
  let d = f.position(s, 1)
  let r: Data = Exercise { units: 1 }
  let t = Transaction {
    ..f.tx(
      [f.position_input(0, d), f.position_input(1, d)],
      [],
      [
        f.pay_tagged(f.writer_payout(), f.ref(0), delivery_value(s, 1)),
        f.pay_tagged(f.writer_payout(), f.ref(1), delivery_value(s, 1)),
      ],
      f.options(s, -1),
      0,
      f.before_expiry,
      [],
    ),
    redeemers: [Pair(Spend(f.ref(0)), r), Pair(Spend(f.ref(1)), r)],
  }
  run_spend(d, Exercise { units: 1 }, 0, t) || run_spend(
    d,
    Exercise { units: 1 },
    1,
    t,
  )
}

// ------------------------------------------------------------------- Burn ---

test burn_fail_without_position() fail {
  let s = f.call()
  run_mint(
    BurnOnExercise,
    f.tx([], [], [], f.options(s, -1), 0, f.before_expiry, []),
  )
}

test burn_fail_redeemer_mismatch() fail {
  run_mint(BurnOnClose, good_exercise(f.call(), 3, 1))
}

// ------------------------------------------------------------------ Close ---

fn close_tx(
  s: Series,
  n: Int,
  k: Int,
  burn: Int,
  signers: List<ByteArray>,
) -> Transaction {
  let r: Data = Close { units: k }
  Transaction {
    ..f.tx(
      [f.position_input(0, f.position(s, n))],
      [],
      continuing(s, n, k),
      f.options(s, -burn),
      0,
      f.before_expiry,
      signers,
    ),
    redeemers: [Pair(Spend(f.ref(0)), r)],
  }
}

test close() {
  let s = f.call()
  let t = close_tx(s, 3, 1, 1, [f.writer])
  run_spend(f.position(s, 3), Close { units: 1 }, 0, t) && run_mint(
    BurnOnClose,
    t,
  )
}

test close_put_all() {
  let s = put()
  let t = close_tx(s, 3, 3, 3, [f.writer])
  run_spend(f.position(s, 3), Close { units: 3 }, 0, t) && run_mint(
    BurnOnClose,
    t,
  )
}

test close_works_when_paused() {
  let s = f.call()
  let t = Transaction {
    ..close_tx(s, 3, 1, 1, [f.writer]),
    reference_inputs: [f.settings_input(True)],
  }
  run_spend(f.position(s, 3), Close { units: 1 }, 0, t)
}

test close_fail_burns_fewer_than_claimed() fail {
  let s = f.call()
  run_spend(
    f.position(s, 3),
    Close { units: 2 },
    0,
    close_tx(s, 3, 2, 1, [f.writer]),
  )
}

test close_fail_without_writer_signature() fail {
  let s = f.call()
  run_spend(
    f.position(s, 3),
    Close { units: 1 },
    0,
    close_tx(s, 3, 1, 1, [f.holder]),
  )
}

// ---------------------------------------------------------------- Reclaim ---

fn reclaim_tx(
  s: Series,
  n: Int,
  lo: Int,
  hi: Int,
  signers: List<ByteArray>,
) -> Transaction {
  f.tx(
    [f.position_input(0, f.position(s, n))],
    [],
    [f.pay_tagged(f.writer_payout(), f.ref(0), f.collateral_value(s, n))],
    f.no_mint,
    lo,
    hi,
    signers,
  )
}

fn reclaim(s: Series, n: Int, t: Transaction) -> Bool {
  run_spend(f.position(s, n), Reclaim, 0, t)
}

test reclaim_after_expiry() {
  reclaim(
    f.call(),
    3,
    reclaim_tx(f.call(), 3, f.expiry, f.expiry + 1000, [f.writer]),
  )
}

test reclaim_put_after_expiry() {
  reclaim(put(), 3, reclaim_tx(put(), 3, f.expiry, f.expiry + 1000, [f.writer]))
}

test reclaim_works_when_paused() {
  let t = Transaction {
    ..reclaim_tx(f.call(), 3, f.expiry, f.expiry + 1000, [f.writer]),
    reference_inputs: [f.settings_input(True)],
  }
  reclaim(f.call(), 3, t)
}

test reclaim_position_zero_before_expiry() {
  reclaim(put(), 0, reclaim_tx(put(), 0, 0, f.before_expiry, [f.writer]))
}

test reclaim_fail_without_writer_signature() fail {
  reclaim(
    f.call(),
    3,
    reclaim_tx(f.call(), 3, f.expiry, f.expiry + 1000, [f.holder]),
  )
}

test reclaim_fail_before_expiry_with_outstanding() fail {
  reclaim(
    f.call(),
    3,
    reclaim_tx(f.call(), 3, f.expiry - 1, f.expiry + 1000, [f.writer]),
  )
}

test reclaim_fail_collateral_not_to_payout() fail {
  let t = Transaction {
    ..reclaim_tx(f.call(), 3, f.expiry, f.expiry + 1000, [f.writer]),
    outputs: [
      f.pay_tagged(
        f.key_address(f.holder),
        f.ref(0),
        f.collateral_value(f.call(), 3),
      ),
    ],
  }
  reclaim(f.call(), 3, t)
}

test reclaim_fail_with_burn() fail {
  let t = Transaction {
    ..reclaim_tx(f.call(), 3, f.expiry, f.expiry + 1000, [f.writer]),
    mint: f.options(f.call(), -1),
  }
  reclaim(f.call(), 3, t)
}

// ------------------------------------------------------------------ misc ---

test strike_pay_exact() {
  core.strike_pay(f.call()) == 5_000_000
}

// ------------------------------------------------------ golden vectors ---
// Shared with off-chain/src/sworn.test.ts: the off-chain series id must equal
// the on-chain one byte for byte, or Write can never mint.

test series_id_golden_call() {
  let s = f.call()
  and {
    cbor.serialise(s) == #"d8799fd879809f4040ff9f581ccccccccccccccccccccccccccccccccccccccccccccccccccccccccc4474555344ff01021a009896801a000f4240ff",
    series_id(s) == #"670376ea56def49a51393c4cb64bec01853afddeeabc6f490506c286",
  }
}

test series_id_golden_put() {
  series_id(put()) == #"d43697f0d490d453eac9dbcc514a15e7fc9b0ba2a2356404ad403058"
}
