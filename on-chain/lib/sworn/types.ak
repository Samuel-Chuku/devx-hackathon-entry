//// Sworn on-chain types. See docs/design/2026-12-11-sworn-options.md §2.

use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}

/// A native asset; ADA is `("", "")`.
pub type Asset =
  (PolicyId, AssetName)

pub type OptionKind {
  Call
  Put
}

/// The terms of a series. `blake2b_224(cbor(SeriesParams))` is the option
/// token name, so equal terms mint the same fungible token.
pub type SeriesParams {
  kind: OptionKind,
  underlying: Asset,
  quote: Asset,
  /// Quote base-units per underlying base-unit = strike_num / strike_den.
  strike_num: Int,
  strike_den: Int,
  /// Underlying base-units per option token.
  unit_size: Int,
  /// POSIX ms. American exercise strictly before expiry.
  expiry: Int,
}

/// The collateral UTxO at (sworn_option, writer's stake credential).
pub type PositionDatum {
  series: SeriesParams,
  writer: VerificationKeyHash,
  writer_payout: Address,
  outstanding: Int,
}

/// A fixed-price sale of option tokens at sworn_listing.
pub type ListingDatum {
  seller: VerificationKeyHash,
  seller_payout: Address,
  option: Asset,
  price_asset: Asset,
  price_per_unit: Int,
}

/// Protocol parameters held in the contracts-library Settings UTxO.
pub type SwornParams {
  paused: Bool,
  fee_bps: Int,
  fee_address: Address,
  quote_assets: List<Asset>,
}

/// Single-field record: the `Constr(0, [_])` shape `settings_typed` requires.
pub type ProtocolSettings {
  params: SwornParams,
}

pub type OptionMintRedeemer {
  Write
  BurnOnExercise
  BurnOnClose
}

pub type OptionSpendRedeemer {
  Exercise { units: Int }
  Reclaim
  Close { units: Int }
}

pub type ListingRedeemer {
  Fill { units: Int }
  Cancel
}
