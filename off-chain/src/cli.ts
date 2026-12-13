import type { BuiltTx, UTxO } from "@meshsdk/core";

import { outputOf } from "@meshsdk/core";

import { type ListingUtxo, type PositionUtxo, publishScripts, type SwornContract } from "./contract.js";
import { runDemo } from "./demo.js";
import {
  createSwornFromEnv,
  createWalletFromEnv,
  deploymentFile,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  saveDeployment,
  type SwornEnv,
  topupOnDevnet,
  waitForTx,
  waitUntil,
  walletFromEnvVar,
} from "./node.js";
import { launchTreasury, Treasury } from "./treasury.js";
import { launchSettings, type SwornParams } from "./settings.js";
import {
  ADA,
  decodeListing,
  decodePosition,
  getBundledValidators,
  hasBundledBlueprint,
  type OptionKind,
  type Series,
  seriesId,
  paymentKeyHashOf,
  strikePay,
  type Unit,
} from "./sworn.js";
import { mintTestDollars, TUSD_NAME, tusdUnit } from "./testToken.js";

// Sworn command line. Submits to the local devnet when ../.env has INDEXER_URL,
// else to preprod through Demeter (DEMETER_API_KEY in .env). Amounts on the
// command line are whole ADA / tUSD (6 decimals both); UTxOs are <txHash>#<index>.
//
//   status                                       blueprint, env, deployment, Settings
//   deploy [feeBps]                              launch Settings (default 1000 = 10%), quote tUSD
//   mint-tusd <amount> [toAddress]               get test dollars: up to 1,000 tUSD per tx, anyone
//   write <call|put> <strike> <unitAda> <expiry> <units>
//   earn  <call|put> <strike> <unitAda> <expiry> <units> <price> [ada|tusd|tusdm]
//   list  <seriesId> <units> <price> [ada|tusd|tusdm]
//   fill <listingUtxo> <units>
//   exercise <positionUtxo> <units>
//   close <positionUtxo> <units>
//   reclaim [positionUtxo …]                     default: every reclaimable one of yours
//   cancel <listingUtxo>
//   positions [--mine] | listings | holdings
//   pause | unpause                              propose + apply Settings.paused
//   add-quote [tusdm|<unit>]                     propose + apply: allow another quote asset
//   publish-scripts                              publish both validators as reference scripts
//   treasury-init                                launch the 2-of-3 treasury smart wallet
//   treasury | treasury-sweep <ada> [tusd]       treasury balance | deposit fees into it
//   treasury-pay <toAddress> <tusd>              pay out, signed by members 1 and 2 of 3
//   demo                                         scripted demo; tx hashes to demo.<network>.json
//
// <strike> is tUSD per ADA (e.g. 0.45). <expiry> is ISO 8601 or +30m / +2h / +7d.

const BASE = 1_000_000n; // ADA and tUSD both have 6 decimals

function requireEnv(): SwornEnv {
  if (!hasBundledBlueprint()) {
    throw new Error("No blueprint bundled. Build on-chain first: just -f ../on-chain/Justfile build");
  }
  const env = loadEnv();
  if (!env.ok) {
    throw new Error(`Missing required configuration: ${env.missing.join(", ")}. See .env.example.`);
  }
  return env.env;
}

async function connect() {
  const env = requireEnv();
  const file = deploymentFile(env);
  const deployment = loadDeployment(file);
  if (deployment === null) throw new Error(`No deployment (${file} missing). Run \`deploy\` first.`);
  const sworn = await createSwornFromEnv({ env, deployment });
  return { ...sworn, deployment, env, address: await sworn.wallet.getChangeAddress() };
}

/** A decimal string as base units (6 decimals). */
function units6(s: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(s);
  if (!m) throw new Error(`not an amount: ${s}`);
  return BigInt(m[1]!) * BASE + BigInt((m[2] ?? "").padEnd(6, "0") || "0");
}

function show(n: bigint): string {
  const frac = (n % BASE).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${n / BASE}.${frac}` : `${n / BASE}`;
}

/** Strike as a reduced fraction of quote base units per underlying base unit. */
function strike(s: string): { strikeNum: bigint; strikeDen: bigint } {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new Error(`not a strike: ${s}`);
  const den = 10n ** BigInt((m[2] ?? "").length);
  const num = BigInt(m[1]! + (m[2] ?? ""));
  const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
  const g = gcd(num, den) || 1n;
  return { strikeNum: num / g, strikeDen: den / g };
}

function expiryOf(s: string): bigint {
  const rel = /^\+(\d+)([mhd])$/.exec(s);
  if (rel) {
    const ms = { m: 60_000, h: 3_600_000, d: 86_400_000 }[rel[2] as "m" | "h" | "d"];
    return BigInt(Date.now() + Number(rel[1]) * ms);
  }
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error(`not an expiry: ${s} (ISO 8601 or +30m / +2h / +7d)`);
  return BigInt(t);
}

function kindOf(s: string): OptionKind {
  if (s !== "call" && s !== "put") throw new Error(`not call|put: ${s}`);
  return s;
}

/** Moneta's official preprod tUSDM: CIP-68 333 fungible token "tUSDM", 6 decimals. */
const TUSDM = "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9" + "0014df10745553444d";

function priceAssetOf(s: string | undefined, quote: Unit): Unit {
  if (s === undefined || s === "ada") return ADA;
  if (s === "tusd") return quote;
  if (s === "tusdm") return TUSDM;
  throw new Error(`price asset must be ada, tusd or tusdm, got ${s}`);
}

function describeSeries(s: Series): string {
  const expiry = new Date(Number(s.expiry)).toISOString();
  const k = Number(s.strikeNum) / Number(s.strikeDen);
  return `${s.kind} ${show(s.unitSize)} ADA @ ${k} ${TUSD_NAME}/ADA (pay ${show(strikePay(s))}), expires ${expiry}`;
}

async function utxoAt(contract: SwornContract, ref: string): Promise<UTxO> {
  const [txHash, ix] = ref.split("#");
  if (!txHash || ix === undefined) throw new Error(`not a UTxO reference: ${ref} (use <txHash>#<index>)`);
  const utxo = (await contract.provider.fetchUTxOs(txHash, Number(ix)))[0];
  if (!utxo?.output.plutusData) throw new Error(`${ref} not found or has no inline datum`);
  return utxo;
}

async function positionAt(contract: SwornContract, ref: string): Promise<PositionUtxo> {
  const utxo = await utxoAt(contract, ref);
  return { utxo, position: decodePosition(utxo.output.plutusData!, contract.networkId) };
}

async function listingAt(contract: SwornContract, ref: string): Promise<ListingUtxo> {
  const utxo = await utxoAt(contract, ref);
  const listing = decodeListing(utxo.output.plutusData!, contract.networkId);
  const units = utxo.output.amount
    .filter((a) => a.unit === listing.option)
    .reduce((n, a) => n + BigInt(a.quantity), 0n);
  return { utxo, listing, units };
}

async function send(
  ctx: { provider: Parameters<typeof waitForTx>[0]; address: string },
  what: string,
  built: BuiltTx,
): Promise<string> {
  await built.sign();
  await built.submit();
  await waitForTx(ctx.provider, built.txHash, ctx.address);
  console.log(`${what}\n  tx: ${built.txHash}`);
  return built.txHash;
}

// ------------------------------------------------------------- commands ---

async function status(): Promise<void> {
  if (!hasBundledBlueprint()) {
    console.log("No blueprint bundled. Build on-chain first: just -f ../on-chain/Justfile build");
    return;
  }
  const v = getBundledValidators();
  console.log(`Blueprint: sworn_option ${v.option.length / 2} B, sworn_listing ${v.listing.length / 2} B`);
  const env = loadEnv();
  if (!env.ok) {
    console.log("To submit transactions, set (see .env.example):");
    for (const key of env.missing) console.log(`  - ${key}`);
    return;
  }
  const file = deploymentFile(env.env);
  const deployment = loadDeployment(file);
  const { wallet } = await createWalletFromEnv(env.env);
  console.log(`Wallet: ${await wallet.getChangeAddress()}`);
  if (deployment === null) {
    console.log(`No deployment yet (${file}). Run: just deploy`);
    return;
  }
  const { contract, settings } = await createSwornFromEnv({ env: env.env, deployment });
  console.log(`Option policy:   ${contract.policyId}`);
  console.log(`Listing address: ${contract.listingAddress()}`);
  console.log(`Quote (tUSD):    ${deployment.quote}`);
  const { current, pending } = await settings.read();
  console.log(
    `Settings: paused=${current.paused} fee=${Number(current.feeBps) / 100}% → ${current.feeAddress}`,
  );
  if (pending) {
    console.log(`  pending: paused=${pending.params.paused}, after ${new Date(pending.applyAfter).toISOString()}`);
  }
}

async function deploy(feeBps: bigint): Promise<void> {
  const env = requireEnv();
  const file = deploymentFile(env);
  if (loadDeployment(file) !== null) throw new Error(`${file} exists; remove it to deploy afresh`);
  const { wallet, provider } = await createWalletFromEnv(env);
  const network = await resolveNetwork(env, provider);
  const address = await wallet.getChangeAddress();
  if (await topupOnDevnet(provider, address, "10000")) console.log("Funded from the devnet faucet.");
  const ctx = { provider, address };

  // tUSD needs no deploy: its faucet policy is the same on every network.
  const quote = tusdUnit();
  const params: SwornParams = { paused: false, feeBps, feeAddress: address, quoteAssets: [quote] };
  const { built, deployment } = await launchSettings({ provider, network, wallet, params });
  await send(ctx, `Settings launched: fee ${Number(feeBps) / 100}% to ${address}.`, built);
  saveDeployment({ settings: deployment, quote }, file);
  console.log(`Saved ${file}.`);
}

async function mintTusd(amount: string, to?: string): Promise<void> {
  const env = requireEnv();
  const { wallet, provider } = await createWalletFromEnv(env);
  const network = await resolveNetwork(env, provider);
  const { built, unit } = await mintTestDollars({ provider, network, wallet, amount: units6(amount), to });
  await send({ provider, address: await wallet.getChangeAddress() }, `Minted ${amount} ${TUSD_NAME} (${unit}).`, built);
}

function seriesFrom(args: string[], quote: Unit): Series {
  const [kind, k, unitAda, expiry] = args;
  if (!kind || !k || !unitAda || !expiry) throw new Error("need <call|put> <strike> <unitAda> <expiry>");
  return {
    kind: kindOf(kind),
    underlying: ADA,
    quote,
    ...strike(k),
    unitSize: units6(unitAda),
    expiry: expiryOf(expiry),
  };
}

async function write(args: string[], earn: boolean): Promise<void> {
  const ctx = await connect();
  const series = seriesFrom(args, ctx.deployment.quote);
  const n = BigInt(args[4] ?? "0");
  const built = earn
    ? await ctx.contract.writeAndList(series, n, priceAssetOf(args[6], ctx.deployment.quote), units6(args[5] ?? ""))
    : await ctx.contract.write(series, n);
  await send(ctx, `${earn ? "Wrote and listed" : "Wrote"} ${n} × ${describeSeries(series)}`, built);
  console.log(`  series id: ${seriesId(series)}`);
}

async function list(args: string[]): Promise<void> {
  const ctx = await connect();
  const [id, n, price, asset] = args;
  if (!id || !n || !price) throw new Error("usage: list <seriesId> <units> <price> [ada|tusd]");
  const built = await ctx.contract.list(
    ctx.contract.policyId + id,
    BigInt(n),
    priceAssetOf(asset, ctx.deployment.quote),
    units6(price),
  );
  await send(ctx, `Listed ${n} of ${id}.`, built);
}

async function positions(mine: boolean): Promise<void> {
  const { contract } = await connect();
  const all = mine ? await contract.myPositions() : await contract.positions();
  if (all.length === 0) console.log(mine ? "No positions of yours." : "No positions.");
  for (const { utxo, position } of all) {
    console.log(`${utxo.input.txHash}#${utxo.input.outputIndex}  ${position.outstanding} outstanding`);
    console.log(`  ${describeSeries(position.series)}  [${seriesId(position.series)}]`);
  }
}

async function listings(): Promise<void> {
  const { contract, deployment } = await connect();
  const all = await contract.listings();
  if (all.length === 0) console.log("No listings.");
  for (const { utxo, listing, units } of all) {
    const asset = listing.priceAsset === ADA ? "ADA" : listing.priceAsset === deployment.quote ? TUSD_NAME : listing.priceAsset;
    console.log(
      `${utxo.input.txHash}#${utxo.input.outputIndex}  ${units} × ${listing.option.slice(56)} at ${show(listing.pricePerUnit)} ${asset}`,
    );
  }
}

async function holdings(): Promise<void> {
  const { contract } = await connect();
  const held = await contract.optionsHeld();
  if (held.size === 0) console.log("No Sworn options in this wallet.");
  for (const [id, n] of held) console.log(`${id}  ${n}`);
}

async function reclaim(refs: string[]): Promise<void> {
  const ctx = await connect();
  const now = Date.now();
  const targets = refs.length
    ? await Promise.all(refs.map((r) => positionAt(ctx.contract, r)))
    : (await ctx.contract.myPositions()).filter(
        (p) => p.position.outstanding === 0n || Number(p.position.series.expiry) <= now,
      );
  if (targets.length === 0) throw new Error("Nothing to reclaim yet.");
  await send(ctx, `Reclaimed ${targets.length} position(s).`, await ctx.contract.reclaim(targets));
}

async function setPaused(paused: boolean): Promise<void> {
  const { settings, provider, address } = await connect();
  const state = await settings.read();
  if (state.current.paused === paused && state.pending === null) {
    console.log(`Already paused=${paused}; nothing to do.`);
    return;
  }
  let applyAfter: number;
  if (state.pending?.params.paused === paused) {
    applyAfter = state.pending.applyAfter;
  } else {
    const proposal = await settings.propose({ ...state.current, paused });
    await send({ provider, address }, `Proposed paused=${paused}.`, proposal.built);
    applyAfter = proposal.applyAfter;
  }
  console.log(`Waiting until ${new Date(applyAfter).toISOString()} to apply…`);
  await waitUntil(provider, applyAfter);
  await send({ provider, address }, `Applied paused=${paused}.`, await settings.apply());
}

/** Allow another quote asset (default: tUSDM) in Settings: propose, then apply. Deployer only. */
async function addQuote(arg: string | undefined): Promise<void> {
  const unit = arg === undefined || arg === "tusdm" ? TUSDM : arg;
  if (!/^[0-9a-f]{56}[0-9a-f]{0,64}$/.test(unit)) throw new Error(`not an asset unit (policy id + hex name): ${unit}`);
  const { settings, provider, address } = await connect();
  const state = await settings.read();
  if (state.current.quoteAssets.includes(unit) && state.pending === null) {
    console.log("Already an allowed quote asset; nothing to do.");
    return;
  }
  let applyAfter: number;
  if (state.pending?.params.quoteAssets.includes(unit)) {
    applyAfter = state.pending.applyAfter;
  } else {
    const params = { ...state.current, quoteAssets: [...state.current.quoteAssets, unit] };
    const proposal = await settings.propose(params);
    await send({ provider, address }, `Proposed quote assets: ${params.quoteAssets.length}.`, proposal.built);
    applyAfter = proposal.applyAfter;
  }
  console.log(`Waiting until ${new Date(applyAfter).toISOString()} to apply…`);
  await waitUntil(provider, applyAfter);
  await send({ provider, address }, "Applied: the new quote asset is allowed.", await settings.apply());
}

async function publish(): Promise<void> {
  const ctx = await connect();
  if (ctx.deployment.refScripts) throw new Error("Reference scripts already published.");
  const built = await publishScripts({
    provider: ctx.provider,
    network: ctx.network,
    wallet: ctx.wallet,
    settings: ctx.contract.settings,
  });
  const tx = await send(ctx, "Published sworn_option and sworn_listing as reference scripts.", built);
  const at = (label: string) => ({ txHash: tx, outputIndex: outputOf(built, label).outputIndex });
  const file = deploymentFile(ctx.env);
  saveDeployment({ ...ctx.deployment, refScripts: { option: at("option"), listing: at("listing") } }, file);
  console.log(`Saved ${file}.`);
}

async function treasuryInit(): Promise<void> {
  const ctx = await connect();
  if (ctx.deployment.treasury) throw new Error("Treasury already launched.");
  const members = [ctx.address];
  for (const name of ["TREASURY_MEMBER_2_MNEMONIC", "TREASURY_MEMBER_3_MNEMONIC"]) {
    members.push(await (await walletFromEnvVar(ctx.provider, ctx.env, name)).getChangeAddress());
  }
  const { deployment, txs } = await launchTreasury({
    provider: ctx.provider,
    network: ctx.network,
    wallet: ctx.wallet,
    members: members.map(paymentKeyHashOf),
    threshold: 2,
    submit: (built) => send(ctx, "Treasury transaction submitted.", built),
  });
  const file = deploymentFile(ctx.env);
  saveDeployment({ ...ctx.deployment, treasury: deployment }, file);
  console.log(`Treasury launched (2 of 3), txs ${txs.join(", ")}. Saved ${file}.`);
}

async function treasuryCtx() {
  const ctx = await connect();
  if (!ctx.deployment.treasury) throw new Error("No treasury yet. Run treasury-init.");
  const treasury = new Treasury({
    provider: ctx.provider,
    network: ctx.network,
    wallet: ctx.wallet,
    deployment: ctx.deployment.treasury,
  });
  return { ...ctx, treasury };
}

async function treasuryShow(): Promise<void> {
  const { treasury, deployment } = await treasuryCtx();
  console.log(`Treasury: ${treasury.scripts.walletAddress} (${deployment.treasury!.threshold} of ${deployment.treasury!.members.length})`);
  for (const [unit, n] of Object.entries(await treasury.balance())) {
    console.log(`  ${unit === "lovelace" ? "ADA" : unit === deployment.quote ? TUSD_NAME : unit}: ${show(n)}`);
  }
}

async function treasurySweep(ada: string, tusd?: string): Promise<void> {
  const ctx = await treasuryCtx();
  const assets = [{ unit: "lovelace", quantity: units6(ada).toString() }];
  if (tusd) assets.push({ unit: ctx.deployment.quote, quantity: units6(tusd).toString() });
  await send(ctx, `Swept ${ada} ADA${tusd ? ` + ${tusd} ${TUSD_NAME}` : ""} into the treasury.`, await ctx.treasury.sweep(assets));
}

async function treasuryPay(to: string, tusd: string): Promise<void> {
  const ctx = await treasuryCtx();
  const member2 = await walletFromEnvVar(ctx.provider, ctx.env, "TREASURY_MEMBER_2_MNEMONIC");
  const [m1, m2] = ctx.deployment.treasury!.members;
  const built = await ctx.treasury.pay(to, [{ unit: ctx.deployment.quote, quantity: units6(tusd).toString() }], [m1!, m2!]);
  await built.sign({ signers: [ctx.wallet, member2] });
  await built.submit();
  await waitForTx(ctx.provider, built.txHash);
  console.log(`Paid ${tusd} ${TUSD_NAME} to ${to}, signed by 2 of 3.\n  tx: ${built.txHash}`);
}

async function demo(): Promise<void> {
  const env = requireEnv();
  const deployment = loadDeployment(deploymentFile(env));
  if (deployment === null) throw new Error("No deployment. Run deploy first.");
  const net = env.provider.kind === "yaci" ? "devnet" : env.network;
  await runDemo(env, deployment, `demo.${net}.json`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const need = (n: number, usage: string) => {
    if (args.length < n) throw new Error(`usage: ${usage}`);
  };
  switch (command) {
    case undefined:
    case "status":
      return status();
    case "deploy":
      return deploy(BigInt(args[0] ?? "1000"));
    case "mint-tusd":
      need(1, "mint-tusd <amount> [toAddress]");
      return mintTusd(args[0]!, args[1]);
    case "write":
      need(5, "write <call|put> <strike> <unitAda> <expiry> <units>");
      return write(args, false);
    case "earn":
      need(6, "earn <call|put> <strike> <unitAda> <expiry> <units> <price> [ada|tusd]");
      return write(args, true);
    case "list":
      return list(args);
    case "fill": {
      need(2, "fill <listingUtxo> <units>");
      const ctx = await connect();
      await send(ctx, `Bought ${args[1]}.`, await ctx.contract.fill(await listingAt(ctx.contract, args[0]!), BigInt(args[1]!)));
      return;
    }
    case "exercise": {
      need(2, "exercise <positionUtxo> <units>");
      const ctx = await connect();
      await send(ctx, `Exercised ${args[1]}.`, await ctx.contract.exercise(await positionAt(ctx.contract, args[0]!), BigInt(args[1]!)));
      return;
    }
    case "close": {
      need(2, "close <positionUtxo> <units>");
      const ctx = await connect();
      await send(ctx, `Closed ${args[1]}.`, await ctx.contract.close(await positionAt(ctx.contract, args[0]!), BigInt(args[1]!)));
      return;
    }
    case "reclaim":
      return reclaim(args);
    case "cancel": {
      need(1, "cancel <listingUtxo>");
      const ctx = await connect();
      await send(ctx, "Listing cancelled.", await ctx.contract.cancel(await listingAt(ctx.contract, args[0]!)));
      return;
    }
    case "positions":
      return positions(args.includes("--mine"));
    case "listings":
      return listings();
    case "holdings":
      return holdings();
    case "publish-scripts":
      return publish();
    case "treasury-init":
      return treasuryInit();
    case "treasury":
      return treasuryShow();
    case "treasury-sweep":
      need(1, "treasury-sweep <ada> [tusd]");
      return treasurySweep(args[0]!, args[1]);
    case "treasury-pay":
      need(2, "treasury-pay <toAddress> <tusd>");
      return treasuryPay(args[0]!, args[1]!);
    case "demo":
      return demo();
    case "add-quote":
      return addQuote(args[0]);
    case "pause":
      return setPaused(true);
    case "unpause":
      return setPaused(false);
    default:
      throw new Error(
        `Unknown command "${command}". Use: status | deploy | add-quote | mint-tusd | write | earn | list | ` +
          "fill | exercise | close | reclaim | cancel | positions | listings | holdings | pause | unpause | " +
          "publish-scripts | treasury-init | treasury | treasury-sweep | treasury-pay | demo",
      );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  if (process.env.SWORN_DEBUG) console.error(JSON.stringify(err, (_k, v) => (typeof v === "bigint" ? String(v) : v), 2)?.slice(0, 3000), err?.cause);
  process.exit(1);
});
