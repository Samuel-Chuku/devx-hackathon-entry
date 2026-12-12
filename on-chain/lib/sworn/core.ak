//// Pure rules shared by sworn_option and sworn_listing.

use aiken/cbor
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash, blake2b_224}
use aiken/interval.{Finite}
use cardano/address.{Address, Script}
use cardano/assets.{
  AssetName, Assets, PolicyId, ada_policy_id, flatten, lovelace_of, quantity_of,
  without_lovelace,
}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use contracts_library/settings/utils.{get_settings_datum}
use sworn/types.{Asset, Call, ProtocolSettings, Put, SeriesParams, SwornParams}

// ---------------------------------------------------------------- series ---

/// The option token name of a series.
pub fn series_id(series: SeriesParams) -> AssetName {
  blake2b_224(cbor.serialise(series))
}

/// Quote owed per option token on exercise of a call (and locked per token
/// for a put). Only meaningful when `valid_terms` holds (exact division).
pub fn strike_pay(s: SeriesParams) -> Int {
  s.unit_size * s.strike_num / s.strike_den
}

/// Write-time checks on the terms themselves (expiry and the Settings
/// quote list are checked by the caller).
pub fn valid_terms(s: SeriesParams) -> Bool {
  and {
    s.strike_num > 0,
    s.strike_den > 0,
    s.unit_size > 0,
    s.unit_size * s.strike_num % s.strike_den == 0,
    s.underlying != s.quote,
  }
}

/// What the position locks, and how much per option token.
/// Call: the underlying, `unit_size` each. Put: the quote, `strike_pay` each.
pub fn collateral(s: SeriesParams) -> (Asset, Int) {
  when s.kind is {
    Call -> (s.underlying, s.unit_size)
    Put -> (s.quote, strike_pay(s))
  }
}

/// What the exerciser delivers to the writer, and how much per token.
/// Call: the quote, `strike_pay` each. Put: the underlying, `unit_size` each.
pub fn delivery(s: SeriesParams) -> (Asset, Int) {
  when s.kind is {
    Call -> (s.quote, strike_pay(s))
    Put -> (s.underlying, s.unit_size)
  }
}

// ------------------------------------------------------------------ value ---

pub fn is_ada(a: Asset) -> Bool {
  a.1st == ada_policy_id
}

pub fn qty(v: Assets, a: Asset) -> Int {
  quantity_of(v, a.1st, a.2nd)
}

/// `v` holds exactly `n` of `a` and nothing but ADA besides. When `a` is ADA
/// the lovelace must equal `n` exactly.
pub fn holds_exactly(v: Assets, a: Asset, n: Int) -> Bool {
  let others = flatten(without_lovelace(v))
  if is_ada(a) {
    lovelace_of(v) == n && others == []
  } else if n == 0 {
    others == []
  } else {
    others == [(a.1st, a.2nd, n)]
  }
}

// ------------------------------------------------------------------- time ---

/// Both bounds finite and the upper bound strictly before `t`.
pub fn valid_before(tx: Transaction, t: Int) -> Bool {
  when
    (
      tx.validity_range.lower_bound.bound_type,
      tx.validity_range.upper_bound.bound_type,
    )
  is {
    (Finite(_), Finite(hi)) -> hi < t
    _ -> False
  }
}

/// Both bounds finite and the lower bound at or after `t`.
pub fn valid_from(tx: Transaction, t: Int) -> Bool {
  when
    (
      tx.validity_range.lower_bound.bound_type,
      tx.validity_range.upper_bound.bound_type,
    )
  is {
    (Finite(lo), Finite(_)) -> lo >= t
    _ -> False
  }
}

// ------------------------------------------------------------- tx shape ---

pub fn signed_by(tx: Transaction, key: VerificationKeyHash) -> Bool {
  list.has(tx.extra_signatories, key)
}

pub fn inputs_at(tx: Transaction, hash: ByteArray) -> List<Input> {
  list.filter(
    tx.inputs,
    fn(i) { i.output.address.payment_credential == Script(hash) },
  )
}

pub fn outputs_at(tx: Transaction, hash: ByteArray) -> List<Output> {
  list.filter(
    tx.outputs,
    fn(o) { o.address.payment_credential == Script(hash) },
  )
}

/// Double-satisfaction guard: some output to `to`, tagged with `tag` as its
/// inline datum, carries at least `n` of `a` and at least `min_lovelace`.
pub fn paid_tagged(
  tx: Transaction,
  to: Address,
  tag: OutputReference,
  a: Asset,
  n: Int,
  min_lovelace: Int,
) -> Bool {
  let tag_data: Data = tag
  list.any(
    tx.outputs,
    fn(o) {
      and {
        o.address == to,
        o.datum == InlineDatum(tag_data),
        qty(o.value, a) >= n,
        lovelace_of(o.value) >= min_lovelace,
      }
    },
  )
}

// --------------------------------------------------------------- settings ---

/// The Sworn parameters from the Settings reference input identified by the
/// validator parameters. Fails when it is missing or malformed.
pub fn read_settings(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> SwornParams {
  let d = get_settings_datum(tx, settings_policy, settings_token_name)
  expect s: ProtocolSettings = d.current
  s.params
}
