//// tusd_faucet: an open test faucet for tUSD, an unbacked stand-in for USDCx
//// (design §15 step 1). Anyone may mint up to 1,000 tUSD per transaction;
//// burns are unrestricted. Test networks only: it backs nothing.

use aiken/collection/dict
use cardano/assets.{PolicyId, from_asset, tokens}
use cardano/transaction.{Transaction, placeholder}

/// Token name: "tUSD".
pub const token_name = "tUSD"

/// 1,000 tUSD at 6 decimals.
pub const max_per_tx = 1_000_000_000

validator tusd_faucet {
  mint(_redeemer: Data, policy_id: PolicyId, tx: Transaction) {
    // Exactly one token name under this policy, and it is tUSD.
    expect [Pair(name, quantity)] = dict.to_pairs(tokens(tx.mint, policy_id))
    and {
      name == token_name,
      quantity <= max_per_tx,
    }
  }

  else(_) {
    fail
  }
}

// ================================================================= TESTS ===
// One test per rule in design §14 (tUSD faucet row).

const policy = #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"

fn run(mint: assets.Assets) -> Bool {
  tusd_faucet.mint(Void, policy, Transaction { ..placeholder, mint })
}

test faucet_mints_the_cap() {
  run(from_asset(policy, token_name, max_per_tx))
}

test faucet_mints_less() {
  run(from_asset(policy, token_name, 1))
}

test faucet_fail_above_cap() fail {
  run(from_asset(policy, token_name, max_per_tx + 1))
}

test faucet_fail_other_name() fail {
  run(from_asset(policy, "USDC", 1))
}

test faucet_fail_second_name() fail {
  run(
    assets.merge(
      from_asset(policy, token_name, 1),
      from_asset(policy, "tUSD2", 1),
    ),
  )
}

test faucet_burns_any_amount() {
  run(from_asset(policy, token_name, -5_000_000_000))
}
