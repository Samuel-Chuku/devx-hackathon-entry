//// sworn_listing: fixed-price sale of option tokens with partial fills.
//// Design §2.4 (fee model (b): the fee comes out of the seller's proceeds).
////
//// Fill reads Settings (pause, fee rate, fee address); Cancel never does,
//// so a pause cannot trap a seller's tokens.

use aiken/collection/list
use cardano/address.{Script}
use cardano/assets.{
  AssetName, Assets, PolicyId, flatten, from_lovelace, lovelace_of, merge,
  without_lovelace,
}
use cardano/transaction.{
  InlineDatum, Output, OutputReference, Transaction, find_input,
}
use sworn/core.{
  inputs_at, is_ada, outputs_at, paid_tagged, qty, read_settings, signed_by,
}
use sworn/fixtures as f
use sworn/types.{Cancel, Fill, ListingDatum, ListingRedeemer}

validator sworn_listing(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  spend(
    datum: Option<ListingDatum>,
    redeemer: ListingRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(l) = datum
    when redeemer is {
      Fill { units } -> {
        expect Some(own) = find_input(tx.inputs, own_ref)
        expect Script(own_hash) = own.output.address.payment_credential
        let params = read_settings(tx, settings_policy, settings_token_name)
        let held = qty(own.output.value, l.option)
        let remaining = held - units
        let price = units * l.price_per_unit
        let fee = price * params.fee_bps / 10_000
        let in_lovelace = lovelace_of(own.output.value)
        // When the listing closes, its min-ADA goes back to the seller too.
        let closing_ada = if remaining == 0 {
          in_lovelace
        } else {
          0
        }
        let (seller_qty, seller_lovelace) = if is_ada(l.price_asset) {
          (0, price - fee + closing_ada)
        } else {
          (price - fee, closing_ada)
        }
        and {
          !params.paused,
          // One listing per Fill: the continuing output carries no tag, so
          // two identical listings could otherwise share it.
          when inputs_at(tx, own_hash) is {
            [_] -> True
            _ -> False
          },
          units > 0,
          remaining >= 0,
          or {
            fee == 0,
            paid_tagged(tx, params.fee_address, own_ref, l.price_asset, fee, 0),
          },
          paid_tagged(
            tx,
            l.seller_payout,
            own_ref,
            l.price_asset,
            seller_qty,
            seller_lovelace,
          ),
          if remaining == 0 {
            outputs_at(tx, own_hash) == []
          } else {
            expect [out] = outputs_at(tx, own_hash)
            let same: Data = l
            and {
              out.address == own.output.address,
              out.datum == InlineDatum(same),
              out.reference_script == None,
              flatten(without_lovelace(out.value)) == [
                (l.option.1st, l.option.2nd, remaining),
              ],
              lovelace_of(out.value) >= in_lovelace,
            }
          },
        }
      }
      Cancel -> signed_by(tx, l.seller)
    }
  }

  else(_) {
    fail
  }
}

// ================================================================= TESTS ===
// One test per rule in design §14 (listing rows and pause). The fee is 10%
// (fixtures: fee_bps = 1000) and comes out of the seller's proceeds.

fn run(d: ListingDatum, r: ListingRedeemer, i: Int, t: Transaction) -> Bool {
  sworn_listing.spend(
    f.settings_policy,
    f.settings_token,
    Some(d),
    r,
    f.ref(i),
    t,
  )
}

fn ada_listing() -> ListingDatum {
  f.listing(f.call(), f.ada, 1_000_000)
}

fn usd_listing() -> ListingDatum {
  f.listing(f.call(), f.tusd, 1_000_000)
}

fn amount(d: ListingDatum, n: Int) -> Assets {
  if is_ada(d.price_asset) {
    from_lovelace(n)
  } else {
    merge(f.of(d.price_asset, n), from_lovelace(2_000_000))
  }
}

/// Fill `units` of a 5-token listing priced 1 (ADA or tUSD) each.
/// seller_gets / fee_gets are what the tagged outputs carry.
fn fill_tx(
  d: ListingDatum,
  _units: Int,
  seller_gets: Assets,
  fee_out: List<Output>,
  rest: List<Output>,
) -> Transaction {
  f.tx(
    [f.listing_input(0, d, 5)],
    [f.settings_input(False)],
    list.concat(
      list.concat(rest, fee_out),
      [f.pay_tagged(f.seller_payout(), f.ref(0), seller_gets)],
    ),
    f.no_mint,
    0,
    f.before_expiry,
    [],
  )
}

fn fee_tagged(d: ListingDatum, n: Int) -> List<Output> {
  [f.pay_tagged(f.fee_address(), f.ref(0), amount(d, n))]
}

/// 2 of 5 sold for 2.0: fee 0.2, seller 1.8, 3 tokens continue.
fn good_partial(d: ListingDatum) -> Transaction {
  fill_tx(
    d,
    2,
    amount(d, 1_800_000),
    fee_tagged(d, 200_000),
    [f.listing_output(d, 3)],
  )
}

test fill_partial_ada() {
  run(ada_listing(), Fill { units: 2 }, 0, good_partial(ada_listing()))
}

test fill_partial_usd() {
  run(usd_listing(), Fill { units: 2 }, 0, good_partial(usd_listing()))
}

// All 5 sold for 5.0: fee 0.5; seller gets 4.5 plus the listing's 2 ADA.
test fill_all_closes_listing() {
  let d = ada_listing()
  run(
    d,
    Fill { units: 5 },
    0,
    fill_tx(d, 5, from_lovelace(6_500_000), fee_tagged(d, 500_000), []),
  )
}

test fill_all_usd_returns_min_ada() {
  let d = usd_listing()
  run(
    d,
    Fill { units: 5 },
    0,
    fill_tx(d, 5, amount(d, 4_500_000), fee_tagged(d, 500_000), []),
  )
}

test fill_fail_seller_underpaid() fail {
  let d = ada_listing()
  run(
    d,
    Fill { units: 2 },
    0,
    fill_tx(
      d,
      2,
      amount(d, 1_799_999),
      fee_tagged(d, 200_000),
      [f.listing_output(d, 3)],
    ),
  )
}

test fill_fail_usd_seller_underpaid() fail {
  let d = usd_listing()
  run(
    d,
    Fill { units: 2 },
    0,
    fill_tx(
      d,
      2,
      amount(d, 1_799_999),
      fee_tagged(d, 200_000),
      [f.listing_output(d, 3)],
    ),
  )
}

test fill_fail_fee_short() fail {
  let d = usd_listing()
  run(
    d,
    Fill { units: 2 },
    0,
    fill_tx(
      d,
      2,
      amount(d, 1_800_000),
      fee_tagged(d, 199_999),
      [f.listing_output(d, 3)],
    ),
  )
}

test fill_fail_fee_missing() fail {
  let d = usd_listing()
  run(
    d,
    Fill { units: 2 },
    0,
    fill_tx(d, 2, amount(d, 1_800_000), [], [f.listing_output(d, 3)]),
  )
}

test fill_fail_fee_untagged() fail {
  let d = usd_listing()
  run(
    d,
    Fill { units: 2 },
    0,
    fill_tx(
      d,
      2,
      amount(d, 1_800_000),
      [f.pay(f.fee_address(), amount(d, 200_000))],
      [f.listing_output(d, 3)],
    ),
  )
}

test fill_fail_closing_keeps_min_ada() fail {
  // Seller gets 4.5 ADA but not the listing's 2 ADA back.
  let d = ada_listing()
  run(
    d,
    Fill { units: 5 },
    0,
    fill_tx(d, 5, from_lovelace(4_500_000), fee_tagged(d, 500_000), []),
  )
}

test fill_fail_continuing_datum_changed() fail {
  let d = ada_listing()
  let cheaper = ListingDatum { ..d, price_per_unit: 1 }
  run(
    d,
    Fill { units: 2 },
    0,
    fill_tx(
      d,
      2,
      amount(d, 1_800_000),
      fee_tagged(d, 200_000),
      [f.listing_output(cheaper, 3)],
    ),
  )
}

test fill_fail_continuing_short_tokens() fail {
  let d = ada_listing()
  run(
    d,
    Fill { units: 2 },
    0,
    fill_tx(
      d,
      2,
      amount(d, 1_800_000),
      fee_tagged(d, 200_000),
      [f.listing_output(d, 2)],
    ),
  )
}

test fill_fail_units_zero() fail {
  let d = ada_listing()
  run(
    d,
    Fill { units: 0 },
    0,
    fill_tx(d, 0, amount(d, 0), [], [f.listing_output(d, 5)]),
  )
}

test fill_fail_units_over_held() fail {
  let d = ada_listing()
  run(
    d,
    Fill { units: 6 },
    0,
    fill_tx(d, 6, amount(d, 5_400_000 + 2_000_000), fee_tagged(d, 600_000), []),
  )
}

test fill_fail_paused() fail {
  let d = ada_listing()
  run(
    d,
    Fill { units: 2 },
    0,
    Transaction {
      ..good_partial(d),
      reference_inputs: [f.settings_input(True)],
    },
  )
}

test fill_fail_settings_wrong_policy() fail {
  let d = ada_listing()
  run(
    d,
    Fill { units: 2 },
    0,
    Transaction {
      ..good_partial(d),
      reference_inputs: [f.settings_input_under(f.other_policy, False)],
    },
  )
}

test fill_fail_two_listings_one_tx() fail {
  let d = ada_listing()
  let t = good_partial(d)
  run(
    d,
    Fill { units: 2 },
    0,
    Transaction {
      ..t,
      inputs: [f.listing_input(0, d, 5), f.listing_input(1, d, 5)],
    },
  )
}

test cancel() {
  let d = ada_listing()
  run(
    d,
    Cancel,
    0,
    f.tx([f.listing_input(0, d, 5)], [], [], f.no_mint, 0, 10, [f.seller]),
  )
}

test cancel_works_when_paused() {
  let d = ada_listing()
  run(
    d,
    Cancel,
    0,
    f.tx(
      [f.listing_input(0, d, 5)],
      [f.settings_input(True)],
      [],
      f.no_mint,
      0,
      10,
      [f.seller],
    ),
  )
}

test cancel_fail_without_seller_signature() fail {
  let d = ada_listing()
  run(
    d,
    Cancel,
    0,
    f.tx([f.listing_input(0, d, 5)], [], [], f.no_mint, 0, 10, [f.holder]),
  )
}
