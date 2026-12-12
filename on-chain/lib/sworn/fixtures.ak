//// Test fixtures for the sworn validators. Not used by any validator, so
//// none of this reaches the blueprint.

use aiken/interval
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{Assets, add, from_asset, from_lovelace, zero}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/settings/types.{SettingsDatum} as lib_settings
use sworn/core.{collateral, series_id}
use sworn/types.{
  Asset, Call, ListingDatum, OptionKind, PositionDatum, ProtocolSettings,
  SeriesParams, SwornParams,
}

// ------------------------------------------------------------- identities ---

pub const settings_policy =
  #"11111111111111111111111111111111111111111111111111111111"

pub const settings_token = "settings"

pub const other_policy =
  #"12121212121212121212121212121212121212121212121212121212"

pub const option_hash =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

pub const listing_hash =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

pub const tusd_policy =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

pub const tusd: Asset = (tusd_policy, "tUSD")

pub const ada: Asset = ("", "")

pub const writer = #"01010101010101010101010101010101010101010101010101010101"

pub const writer_stake =
  #"02020202020202020202020202020202020202020202020202020202"

pub const other_stake =
  #"03030303030303030303030303030303030303030303030303030303"

pub const holder = #"04040404040404040404040404040404040404040404040404040404"

pub const seller = #"05050505050505050505050505050505050505050505050505050505"

pub const fee_key = #"06060606060606060606060606060606060606060606060606060606"

pub const expiry = 1_000_000

pub fn key_address(key: ByteArray) -> Address {
  Address { payment_credential: VerificationKey(key), stake_credential: None }
}

pub fn writer_payout() -> Address {
  key_address(writer)
}

pub fn seller_payout() -> Address {
  key_address(seller)
}

pub fn fee_address() -> Address {
  key_address(fee_key)
}

pub fn script_at(hash: ByteArray, stake: ByteArray) -> Address {
  Address {
    payment_credential: Script(hash),
    stake_credential: Some(Inline(VerificationKey(stake))),
  }
}

pub fn ref(i: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: i,
  }
}

// --------------------------------------------------------------- settings ---

pub fn params(paused: Bool) -> SwornParams {
  SwornParams {
    paused,
    fee_bps: 1000,
    fee_address: fee_address(),
    quote_assets: [tusd],
  }
}

/// The Settings UTxO under `policy`, as a reference input.
pub fn settings_input_under(policy: ByteArray, paused: Bool) -> Input {
  let current: Data = ProtocolSettings { params: params(paused) }
  Input {
    output_reference: ref(99),
    output: Output {
      address: Address {
        payment_credential: Script(policy),
        stake_credential: None,
      },
      value: from_lovelace(3_000_000) |> add(policy, settings_token, 1),
      datum: InlineDatum(
        SettingsDatum { current, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  }
}

pub fn settings_input(paused: Bool) -> Input {
  settings_input_under(settings_policy, paused)
}

// ----------------------------------------------------------------- series ---

/// ADA/tUSD at $0.50 (both 6 decimals: strike 1/2), 10 ADA per token, so
/// strike_pay = 5 tUSD per token.
pub fn series(kind: OptionKind) -> SeriesParams {
  SeriesParams {
    kind,
    underlying: ada,
    quote: tusd,
    strike_num: 1,
    strike_den: 2,
    unit_size: 10_000_000,
    expiry,
  }
}

pub fn call() -> SeriesParams {
  series(Call)
}

pub fn token(s: SeriesParams) -> ByteArray {
  series_id(s)
}

pub fn option_asset(s: SeriesParams) -> Asset {
  (option_hash, series_id(s))
}

pub fn options(s: SeriesParams, n: Int) -> Assets {
  from_asset(option_hash, series_id(s), n)
}

pub fn of(a: Asset, n: Int) -> Assets {
  if a.1st == "" {
    from_lovelace(n)
  } else {
    from_asset(a.1st, a.2nd, n)
  }
}

// --------------------------------------------------------------- position ---

pub fn position(s: SeriesParams, outstanding: Int) -> PositionDatum {
  PositionDatum {
    series: s,
    writer,
    writer_payout: writer_payout(),
    outstanding,
  }
}

/// Exactly the collateral for `n` tokens (plus 2 ADA min-ADA when the
/// collateral is not ADA).
pub fn collateral_value(s: SeriesParams, n: Int) -> Assets {
  let (a, per) = collateral(s)
  if a.1st == "" {
    from_lovelace(n * per)
  } else {
    from_lovelace(2_000_000) |> add(a.1st, a.2nd, n * per)
  }
}

pub fn position_output(d: PositionDatum) -> Output {
  Output {
    address: script_at(option_hash, writer_stake),
    value: collateral_value(d.series, d.outstanding),
    datum: InlineDatum(d),
    reference_script: None,
  }
}

pub fn position_input(i: Int, d: PositionDatum) -> Input {
  Input { output_reference: ref(i), output: position_output(d) }
}

// ---------------------------------------------------------------- listing ---

pub fn listing(s: SeriesParams, price_asset: Asset, ppu: Int) -> ListingDatum {
  ListingDatum {
    seller,
    seller_payout: seller_payout(),
    option: option_asset(s),
    price_asset,
    price_per_unit: ppu,
  }
}

pub fn listing_output(d: ListingDatum, units: Int) -> Output {
  Output {
    address: script_at(listing_hash, seller),
    value: from_lovelace(2_000_000) |> add(d.option.1st, d.option.2nd, units),
    datum: InlineDatum(d),
    reference_script: None,
  }
}

pub fn listing_input(i: Int, d: ListingDatum, units: Int) -> Input {
  Input { output_reference: ref(i), output: listing_output(d, units) }
}

// ---------------------------------------------------------------- outputs ---

pub fn pay(to: Address, value: Assets) -> Output {
  Output { address: to, value, datum: NoDatum, reference_script: None }
}

/// A payment tagged with the consumed UTxO's reference (double-satisfaction
/// guard).
pub fn pay_tagged(to: Address, tag: OutputReference, value: Assets) -> Output {
  let t: Data = tag
  Output { address: to, value, datum: InlineDatum(t), reference_script: None }
}

// --------------------------------------------------------------------- tx ---

/// Valid strictly inside [lo, hi].
pub fn tx(
  inputs: List<Input>,
  refs: List<Input>,
  outputs: List<Output>,
  mint: Assets,
  lo: Int,
  hi: Int,
  signers: List<ByteArray>,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs,
    reference_inputs: refs,
    outputs,
    mint,
    validity_range: interval.between(lo, hi),
    extra_signatories: signers,
  }
}

pub const before_expiry = 500_000

pub const no_mint = zero
