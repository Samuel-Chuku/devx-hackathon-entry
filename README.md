# Sworn

**Options on Cardano that cannot default, need no oracle and never liquidate.**

**Try it live on preprod: [sworn-jade.vercel.app](https://sworn-jade.vercel.app/)** · **Pitch deck:** [docs/pitch/sworn-pitch.pdf](docs/pitch/sworn-pitch.pdf) · [How to test in 5 minutes](#how-to-test-in-5-minutes)

## The problem

Most ADA sits staking and does nothing else. A holder who wants more from it today has to move it into a lending pool or a liquidity pool and take on price or liquidation risk there. A holder who wants to insure against a fall has no simple way to buy that protection on Cardano.

Options answer both: sell the upside you don't need for a premium today, or pay a known fee to cap your downside. But the options people know depend on price oracles, margin calls and liquidation bots, and on a seller who can fail to pay.

## The solution

Sworn lets anyone sell or buy fully collateralised options on Cardano. A writer locks the whole collateral up front (ADA for a call, dollars for a put) and is paid a premium today. A buyer gets a right that is paid out from collateral already locked on-chain, so it can never fail to pay. No price feed, no margin calls, no liquidations, no keeper bots.

- **Sworn Earn**: "Get paid today to promise you'll sell your ADA at a higher price, and keep staking." Write covered calls and list them for sale in one transaction. The locked ADA stays delegated to the writer's own stake key, so staking rewards and the governance vote never leave them: idle staked ADA earns a premium on top.
- **Sworn Protect**: "Insure your ADA below a price until a date, for a fee you know upfront." Buy puts that dollar holders have written, or write one yourself and get paid for it.

Built for the Cardano DevX Hackathon by **Samuel Chuku / Hirving Labs**. Live on **preprod**; every address, policy id and transaction is listed [below](#preprod-deployment).

## Team

Samuel Chuku, Hirving Labs (solo builder). GitHub @Samuel-Chuku · X @0xpixy.

## How to test in 5 minutes

Everything runs on Cardano **preprod** with test money: test ADA from the Cardano faucet, and test dollars. Options settle in **tUSDM**, [Moneta](https://moneta.global)'s official preprod USDM, by default, or in **tUSD**, Sworn's own open-faucet test dollar. Neither has value.

### On the site

1. **Wallet.** Install [Eternl](https://eternl.io) or [Lace](https://www.lace.io) and switch it to the **Preprod** network. Writing needs an address with a stake key, which both give you by default.
2. **Test ADA.** Get some from the [Cardano testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet) (choose Preprod, paste your address). 100 tADA is plenty.
3. **Open Sworn** at [sworn-jade.vercel.app](https://sworn-jade.vercel.app/). A short tour points at each button and says what it does (replay it from **Take the tour** in the sidebar). Connect your wallet.
4. **Test dollars.** **Get tUSDM** in the sidebar opens [Moneta's tUSDM page](https://tusdm.moneta.global/) (scan with your wallet or paste your address). **Get test dollars** mints 1,000 tUSD in one transaction.
5. **Try the three flows.** Each one shows its full cost before you sign, then a progress bar until it confirms (usually 20–40 s).
   - **Earn**: write a covered call (say 40 ADA, strike from the chips, 1 day) and press **Lock & list**. Open the transaction on Cardanoscan: the locked ADA sits at an address carrying **your own stake key**, so it keeps staking.
   - **Market** or **Protect**: buy an option someone else listed (there are listings from our test wallets; a wallet can't buy its own).
   - **Portfolio**: **Exercise** what you bought, or **Close early** / **Cancel listing** on what you wrote.
6. **Activity** lists every transaction in plain words, with a link to each.

### From the command line

The same flows from the MeshJS library's CLI, against the live preprod deployment. Needs [just](https://just.systems), Node.js ≥ 22, a [Demeter](https://demeter.run) API key (Blockfrost-compatible preprod port) and a throwaway preprod wallet's mnemonic with some test ADA.

```bash
cp off-chain/.env.example off-chain/.env        # fill in DEMETER_API_KEY and MNEMONIC
just -f off-chain/Justfile status               # wallet, deployment and Settings
just -f off-chain/Justfile mint-tusd 1000       # 1,000 test dollars
just -f off-chain/Justfile earn call 0.8 10 +1d 2 5   # 2 calls of 10 ADA at 0.8 tUSD/ADA, listed at 5 ADA each
just -f off-chain/Justfile listings             # every listing, with its <txHash#index>
just -f off-chain/Justfile fill <listing> 1     # buy 1 option from someone else's listing
just -f off-chain/Justfile positions            # the Position behind each series
just -f off-chain/Justfile exercise <position> 1
```

`just -f off-chain/Justfile --list` shows every command (close, reclaim, cancel, holdings, …).

### The tests

```bash
just build && just test   # Aiken validators, off-chain, web, then a devnet end-to-end run (~2 min)
```

Needs [Aiken](https://aiken-lang.org) v1.1.24 too, and [Yaci DevKit](https://devkit.yaci.xyz) for the end-to-end part (without it that part skips). What each test proves is in [`docs/test-report.md`](docs/test-report.md).

## How it works

An option is a fungible token. Its name is the hash of its terms, so everyone who writes the same terms mints the same token, and the tokens trade freely.

```mermaid
flowchart LR
  W[Writer] -- "Write: lock collateral,<br/>mint n options" --> P[(Position<br/>at the writer's<br/>stake key)]
  W -- "List (same tx)" --> L[(Listing)]
  B[Buyer] -- "Fill: pay premium<br/>(10% protocol fee)" --> L
  L -- options --> B
  B -- "Exercise before expiry:<br/>burn k, pay strike" --> P
  P -- "k × collateral" --> B
  P -- "strike, tagged" --> W
  W -- "Close: burn own options,<br/>any time" --> P
  W -- "Reclaim: after expiry" --> P
```

| | Call (Earn) | Put (Protect) |
|---|---|---|
| Writer locks | `unit_size` ADA per option | `unit_size × strike` dollars (tUSDM or tUSD) per option |
| Holder may, before expiry | pay the strike in dollars, take the ADA | deliver the ADA, take the dollars |
| After expiry | writer reclaims what is left | writer reclaims what is left |

**Why it cannot default.** The mint rule only creates `n` options next to a new Position holding exactly `n` options' worth of collateral, and options are only burned as that collateral is released. Token supply never exceeds what is locked. Exercise reads no price: the holder decides whether it is worth it.

**Two validators, one parameter source** (Aiken, Plutus V3):

- `sworn_option`: minting policy and Position spend under one script hash. Write, Exercise, Close, Reclaim.
- `sworn_listing`: fixed-price sales with partial fills. Fill, Cancel.
- Both read a [contracts-library](https://github.com/input-output-hk/contracts-library) **Settings** UTxO for `{ paused, fee_bps, fee_address, quote_assets }`. Only Write and Fill read it: **a pause can never freeze anyone's funds**; Exercise, Close, Reclaim and Cancel always work.
- Every payment a validator relies on carries the spent UTxO's output reference as its datum (double-satisfaction guard), and Exercise, Close and Fill handle one script UTxO per transaction.
- Fees: 10% of the premium, taken from the seller's side, paid to `fee_address` and swept into a contracts-library **2-of-3 smart wallet** treasury.

The full rules are in [`spec/sworn.md`](spec/sworn.md); the design and every decision behind it are in [`docs/design/2026-12-11-sworn-options.md`](docs/design/2026-12-11-sworn-options.md).

## The app

![The Sworn Market page on preprod: listings grouped by series, and the Payoff ticket for the chosen option](docs/pitch/img/market.png)

Four pages on preprod, run locally with `just web`:

- **Earn**: write covered calls and list them in one transaction. Your ADA keeps staking to your own pool.
- **Protect**: buy a put, or write a cash-secured put backed by test dollars.
- **Market**: every live option for sale, grouped by series, cheapest first.
- **Portfolio**: what you wrote, what you hold and what you listed, with Exercise, Close early, Reclaim and Cancel; plus what was exercised, closed and reclaimed, read from your history.

Every trade happens on a **Payoff ticket**: the promise as one sentence, the premium, a payoff chart with the most you can lose hatched, and the breakeven. Before you sign, the app builds the transaction and shows its **full cost** to your wallet (premium, fee split, deposits and network fee); the result appears in the same place, never as a pop-up. Orange marks only what is sworn on-chain right now. Every colour, size and radius comes from one tokens file, [`web/src/styles/tokens.css`](web/src/styles/tokens.css).

## Architecture

```mermaid
flowchart TB
  subgraph chain[Cardano preprod]
    O[sworn_option<br/>mint + Position]
    LS[sworn_listing]
    S[(Settings<br/>contracts-library)]
    T[(Treasury<br/>2-of-3 smart wallet)]
    F[tusd_faucet<br/>test dollars]
  end
  A[on-chain/<br/>Aiken] -- "blueprint/plutus.json<br/>(CIP-57)" --> OC[off-chain/<br/>MeshJS library + CLI]
  OC --> WEB[web/<br/>React + CIP-30 wallet]
  OC -- "Demeter (Blockfrost-compatible)" --> chain
  WEB -- "Demeter" --> chain
  OC -. "devnet tests" .-> Y[devnet/<br/>Yaci DevKit]
  O -. reads .-> S
  LS -. reads .-> S
```

| Component | Tool | What it holds |
|---|---|---|
| `on-chain/` | Aiken v1.1.24 | `sworn_option`, `sworn_listing`, `tusd_faucet`; one test per rule. Builds the CIP-57 blueprint. |
| `off-chain/` | MeshJS 2, TypeScript | Transaction builders (write, list, Earn, fill, exercise, close, reclaim, cancel), queries, Settings and treasury bindings, a CLI, the scripted demo. Importable as a library. |
| `web/` | React, MeshJS CIP-30 | Earn, Protect, Market, Portfolio, built from one design system (plain CSS on tokens, hand-drawn SVG charts, no UI kit). Shows the full cost of every transaction, deposits and fees included, before you sign. |
| `devnet/` | Yaci DevKit | A throwaway local chain for the end-to-end test. |
| `spec/`, `docs/` | Markdown | The rule-level spec and the design document. |

The components meet only through `blueprint/plutus.json` and `.env` (the [cardano-init](https://github.com/input-output-hk/cardano-init) interface contract). The series token name is a hash of the terms; a golden vector pins the off-chain encoding to the on-chain one in both test suites.

## Tested

| Suite | What it covers |
|---|---|
| Aiken (82 checks) | One test per rule in design §14, each written next to a valid transaction that it breaks in exactly one way. Every rule was **mutation-checked**: deleting it in a scratch copy turns its own test red. |
| Off-chain unit (33) | Datum encodings, the series-id golden vector, strike and fee arithmetic, stake-key handling, Settings, the tUSD faucet. |
| Devnet end-to-end | The full call and put lifecycle on a real local chain: Earn → Fill → Exercise → Cancel → Close → Reclaim after expiry, with **every token balance asserted exactly**. |
| Web (74) | The full cost before signing; the payoff and breakeven of every ticket (a buyer never loses more than the premium); the minimum order; Portfolio's history (premium earned, exercises, closes, reclaims; protocol fees never counted as premium); the Activity page's reading of each transaction and its filter; transaction results outliving the row that started them; listing order; number formats. **Mutation-checked** as well: 12 deliberate breaks, each caught. |
| Preprod | The scripted demo: 17 transactions on real wallets, [listed below](#scripted-demo-on-preprod). |

`just test` runs all of it, the devnet included, in about two minutes. The rule-by-rule results, the mutation check and what is not covered by automated tests are in [`docs/test-report.md`](docs/test-report.md).

## Run it

Prerequisites: [just](https://just.systems), [Aiken](https://aiken-lang.org) v1.1.24, Node.js ≥ 22, and for the end-to-end test [Yaci DevKit](https://devkit.yaci.xyz) (`npm install -g @bloxbean/yaci-devkit`; without it the devnet test skips).

```bash
just build    # blueprint, off-chain library, web app
just test     # Aiken, off-chain, web, then the devnet end-to-end test
```

**The web app on preprod.** You need a [Demeter](https://demeter.run) API key with the Blockfrost-compatible preprod port, and a CIP-30 wallet (Eternl or Lace) set to preprod with some test ADA from the Cardano testnet faucet.

```bash
echo "DEMETER_API_KEY=<your key>" > web/.env
just web      # http://localhost:5173
```

Connect your wallet, press **Get test dollars** in the sidebar, then buy protection or write a put on **Protect**, buy options on **Market**, or write covered calls on **Earn**. **Portfolio** is where you exercise, close, reclaim and cancel.

**The CLI** (`off-chain/`, needs `MNEMONIC` and `DEMETER_API_KEY` in `off-chain/.env`; see `off-chain/.env.example`). With a local devnet running (`just -f devnet/Justfile dev`) the same commands go to the devnet instead.

```bash
just -f off-chain/Justfile mint-tusd 1000                   # get test dollars (open faucet)
just -f off-chain/Justfile earn call 0.8 10 +7d 5 5          # write 5 calls (10 ADA at 0.8 tUSD/ADA), list at 5 ADA
just -f off-chain/Justfile listings
just -f off-chain/Justfile fill <txHash#index> 4
just -f off-chain/Justfile positions --mine
just -f off-chain/Justfile --list                            # every command
```

**Two test dollars.** Options settle in either; each series records its own, and Settings' `quote_assets` lists those allowed. Premiums can be priced in ADA, tUSDM or tUSD, so buyers can pay in USDM too.

- **tUSDM** is Moneta's official preprod USDM: CIP-68 fungible token `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9` + `0014df10745553444d`, 6 decimals, from [tusdm.moneta.global](https://tusdm.moneta.global/). It is the app's default. `just -f off-chain/Justfile add-quote` adds it to Settings (deployer only; propose, then apply).
- **tUSD** is Sworn's own unbacked test dollar from an open faucet policy (`tusd_faucet`): anyone can mint up to 1,000 per transaction. It is never deployed to mainnet.

## Preprod deployment

Deployed 2026-12-12 to Cardano **preprod** (`off-chain/deployment.preprod.json` holds the same data). Explorer: [preprod.cardanoscan.io](https://preprod.cardanoscan.io).

| What | Value |
|---|---|
| `sworn_option` script hash = option token policy id | `15076f5777a5115e96e92a7db0f220066a330a8136afb3e1d9669a3b` |
| Position addresses | (`sworn_option`, each writer's own stake key): payment credential `script1z5rk74mh55g4a9hf9f7mpu3qqe4rxz5px6hm8cwev6drk3npatu` |
| `sworn_listing` script hash | `96183b1c782b6cb5cd7e29a0b90657ca1267cd55c50db0bed14bfbde` |
| Listing address (the whole market) | `addr_test1wztpswcu0q4kedwd0c56pwgx2l9pye7d2hzsmv97699lhhssylf30` |
| Settings NFT policy id | `dc7424dcf3e56ef096520b984588eac9b7a936e95592a1e7da2352a9` |
| Settings address | `addr_test1wrw8gfxu70jkauyk2g9es3vgatym02fka92e9g08mg3492gm03jny` |
| Settings value | `{ paused: false, fee_bps: 1000 (10%), fee_address: deployer, quote_assets: [tUSD, tUSDM] }` |
| tUSDM added to `quote_assets` (13 Dec) | propose [`ee160248…`](https://preprod.cardanoscan.io/transaction/ee160248568b22f6f7d4ebe0a8151abecb8d3b923fa0d2bbcf65aee0c0f59a0b), apply [`73a5c481…`](https://preprod.cardanoscan.io/transaction/73a5c481ba056abd4a1e8179530db8f7e03cc30eb070394d9b386844e27d2ad8) |
| tUSDM (Moneta's official preprod USDM) | `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9` + `0014df10745553444d` (CIP-68 333, 6 decimals) |
| tUSD policy id (`tusd_faucet`) | `0db30015a6ae2e0e98e7e972d820ae1332ac83a431f4299307489599` (token name `tUSD`) |
| Reference script `sworn_option` | `9f9f7e398209ff3ba7bb20b1ad54a5241a52e8b35cf91aef340994eb6234a8b8#0` |
| Reference script `sworn_listing` | `9f9f7e398209ff3ba7bb20b1ad54a5241a52e8b35cf91aef340994eb6234a8b8#1` |
| Reference scripts address (spendable by no one) | `addr_test1wpfdc02rkmfyvh5kzzwwwk4kr2l9a8qa3g7feehl3ga022qez7f2d` |
| Treasury (2-of-3 smart wallet) | `addr_test1wzqnd2d924fksaknp9gthvask7wg0d4qryvufqj2qnhkeuqnqw3wq` |
| Treasury NFT | `8136a9a555536876d30950bbb3b0b79c87b6a01919c4824a04ef6cf0` + `treasury` |
| Treasury M-of-N config (Settings) | `addr_test1wryumzy9ma3hjkr9h30j9ch7k9mfsjwndr53tzynzclmpgsdf2d5w` |
| Fee address / deployer | `addr_test1qreuatuv24uarzs25lcj5zqg8ts576ql8jthag6jhfh3rf74lculhss5hxz07a77ja4gvh5n550zkgtpmtvl0ktdtnlsr9kv8k` |

Deploy transactions:

| Step | Transaction |
|---|---|
| Launch Settings | [`93da99f5…`](https://preprod.cardanoscan.io/transaction/93da99f54d3c98712718fa7afbb5f8b5984ab6c1db448f622b446993db28a257) |
| Publish reference scripts | [`9f9f7e39…`](https://preprod.cardanoscan.io/transaction/9f9f7e398209ff3ba7bb20b1ad54a5241a52e8b35cf91aef340994eb6234a8b8) |
| Treasury M-of-N config | [`1e22cae2…`](https://preprod.cardanoscan.io/transaction/1e22cae24a890cb6590d87429453aeb5767599060e39e9916c91e0daef18a89d) |
| Treasury wallet | [`d1d76467…`](https://preprod.cardanoscan.io/transaction/d1d76467a038a612bb9eda0a0aa3b0056a0ddeccfb61070828c318712f8ceb8f) |

To redeploy on a fresh network: `just -f off-chain/Justfile deploy`, then `publish-scripts`, then `treasury-init`.

### Scripted demo on preprod

`just -f off-chain/Justfile demo` runs the whole lifecycle on real wallets and records every transaction in `off-chain/demo.preprod.json`.

Run 2026-12-12 06:40 UTC: 17 transactions. A writer earns premium on a call (priced in ADA) and a put (priced in tUSD), a buyer fills and exercises, the writer cancels and closes, then reclaims both positions in one transaction after expiry. The fees are swept into the treasury, and 1 tUSD is paid out with 2 of 3 member signatures.

| # | Step | Transaction |
|---|---|---|
| 1 | fund writer (150 ADA) | [`f8d43aac…`](https://preprod.cardanoscan.io/transaction/f8d43aac2f912ddb4fc7ddabe6000a31051d5499c42bf10b864e36742208db59) |
| 2 | fund buyer (150 ADA) | [`6411da27…`](https://preprod.cardanoscan.io/transaction/6411da2751336e7bfa641b300cad015067fb518d2c16cabc09cd5fb3f4457248) |
| 3 | writer: get 1,000 test dollars | [`3b9be61d…`](https://preprod.cardanoscan.io/transaction/3b9be61d874837e9e67f04fb34c8f7a2a3227b0ebc3d93b9b94f2bc94a589f6a) |
| 4 | buyer: get 1,000 test dollars | [`72e70c2a…`](https://preprod.cardanoscan.io/transaction/72e70c2a9630cb4acf0b5e7512fa077d5505c185c521e139495b2a830e743fa9) |
| 5 | call: earn (write 3, list at 10 ADA each) | [`0a957d45…`](https://preprod.cardanoscan.io/transaction/0a957d45a72060d4b1cf4282b11cc25f19151d643257199fe7d315eaf9c1640f) |
| 6 | call: fill 2 (10% fee to the fee address) | [`d6f34095…`](https://preprod.cardanoscan.io/transaction/d6f340958b596b4ab6f2f226fd2bf697ed7ec47dab6a5e923adbcfb7c737ca27) |
| 7 | call: exercise 1 | [`de720e87…`](https://preprod.cardanoscan.io/transaction/de720e87f66001cfdb7c59a10cc648992ce4c0b3a0105039ece8d02f8e293026) |
| 8 | call: cancel the rest of the listing | [`7295bc17…`](https://preprod.cardanoscan.io/transaction/7295bc17bacdb81e990eaed578ca509faa15d706c7ee8ed40d3f1ca324c6e4da) |
| 9 | call: close 1 | [`61ab3374…`](https://preprod.cardanoscan.io/transaction/61ab3374f790725bb068742fcc74afaf6e28e39a41cd1acf45d3233e449242e8) |
| 10 | put: earn (write 3, list at 5 tUSD each) | [`69504d66…`](https://preprod.cardanoscan.io/transaction/69504d66b23339ca57b6cace39819d6ad6e5b65152be76af5d85112934750df6) |
| 11 | put: fill 2 (10% fee to the fee address) | [`3b21fce4…`](https://preprod.cardanoscan.io/transaction/3b21fce49d12132a7ac658ea5e7ddc3da97f6f8569d19b3cbc3ccc81f2c7c1d3) |
| 12 | put: exercise 1 | [`7a3b2dc5…`](https://preprod.cardanoscan.io/transaction/7a3b2dc5cfc3bb08d1f6f8539e55cbed0047414d30b17d0aeee2c1c943097b77) |
| 13 | put: cancel the rest of the listing | [`8bd1a035…`](https://preprod.cardanoscan.io/transaction/8bd1a0354eaabfb9a4c423516c2016e3ba44c6c5bb375e8ce96706605c9135ed) |
| 14 | put: close 1 | [`99f914c7…`](https://preprod.cardanoscan.io/transaction/99f914c7bbb7936e5469d5b187c5d0b663e2089d0a8fc9d9aba1f764dd2b547b) |
| 15 | reclaim both positions after expiry (one tx) | [`b469a2b5…`](https://preprod.cardanoscan.io/transaction/b469a2b58aa1f0c2b70267b5c93c6cfe460806d613e9dc48cd766109275c9f24) |
| 16 | treasury: sweep the fees in (2 ADA + 1 tUSD) | [`f33e03f3…`](https://preprod.cardanoscan.io/transaction/f33e03f3b9f0c772675abed11e68b93f5189591d3fe4648ba94f69c2e0f2f0c1) |
| 17 | treasury: pay 1 tUSD out, signed by 2 of 3 members | [`ed1c748a…`](https://preprod.cardanoscan.io/transaction/ed1c748a668bd66c80dbfa02c2dab8573d895f2d4f3177a8a92023d92310f2f6) |

## Security model and known limits

This is a hackathon prototype: **not audited**. What protects funds is the test suite above and these properties:

- **Full collateral, always.** Minting requires a matching new Position; burning requires the matching release.
- **Exits never pause.** The admin can pause Write and Fill; Exercise, Close, Reclaim and Cancel never read Settings.
- **Stake stays with the writer.** A continuing Position must keep its exact address, stake key included.
- **Immutable terms.** Series, writer, payout address and every listing field are fixed for the UTxO's life.
- **No double satisfaction.** Payments are tagged with the spent UTxO's output reference; Exercise, Close and Fill take one script UTxO per transaction.

Known limits: one listing per Fill and one Position per Exercise or Close transaction; ADA-collateral calls need `unit_size` above the output's min-ADA (about 2 ADA); every payment output needs its own min-ADA, so tUSD-priced purchases add about 2.7 ADA of output deposits (the app shows it before signing). Rollback is "pause, redeploy, users exit the old version", since exits never pause. Details: [`spec/sworn.md`](spec/sworn.md), design §13–§15.

## What comes next

1. **A security audit** of both validators (`sworn_option`, `sworn_listing`) and the contracts-library integration, by an independent Cardano auditor. Findings get fixed and published before any real funds are involved.
2. **Mainnet deployment**, once the audit is clear: the same contracts, the 2-of-3 treasury, and conservative limits at launch.
3. **Every major Cardano stablecoin.** Options can settle in, and premiums can be paid in, any stablecoin Cardano holders already use:
   - **USDM** (Moneta), live on preprod today as tUSDM;
   - **DJED**, the over-collateralised stablecoin by COTI and IOG;
   - **iUSD**, Indigo's synthetic dollar;
   - **USDCx**, as it reaches Cardano.

   Adding one needs no new contract: each option records its own quote token, and Settings' `quote_assets` is a list, so a new stablecoin is one governance change (`just add-quote <unit>`, as tUSDM was added on 13 Dec). More stablecoins means more dollar holders who can write puts, and more ways for buyers to pay.
4. **In the app:** selling options you hold back to the market (the library already does), and a fee waiver below a minimum so small trades carry no fee output.
5. **More markets:** any Cardano native token can back a call, and market-maker tooling to write and quote series from the off-chain library.

## Repository layout

```
sworn/
├── on-chain/      Aiken validators and their tests (writes blueprint/plutus.json)
├── off-chain/     MeshJS library, CLI, scripted demo, preprod deployment record
├── web/           React app (Earn, Protect, Market, Portfolio)
├── devnet/        Yaci DevKit lifecycle for the end-to-end test
├── blueprint/     CIP-57 Plutus blueprint (build artifact)
├── spec/          Rule-level protocol specification
└── docs/design/   Design document and decision log
```

## Open-source credits

- [**contracts-library**](https://github.com/input-output-hk/contracts-library) by IOG (`contracts-library-aiken`, `@contracts-library/meshjs`): the Settings protocol that holds Sworn's parameters and pause switch, and the smart wallet behind the 2-of-3 treasury. Pre-release (v0.x) and not audited.
- [**cardano-init**](https://github.com/input-output-hk/cardano-init): generated the project scaffold and the interface contract its components compose through.
- [**Aiken**](https://aiken-lang.org), [**MeshJS**](https://meshjs.dev), [**Yaci DevKit**](https://devkit.yaci.xyz), and [**Demeter**](https://demeter.run) for the Blockfrost-compatible preprod API.
