import { writeFileSync } from "node:fs";

import { type BuiltTx, type MeshWallet, output, TxBuilder } from "@meshsdk/core";

import { SwornContract } from "./contract.js";
import {
  createSwornFromEnv,
  explorerTx,
  type SwornDeployment,
  type SwornEnv,
  topupOnDevnet,
  waitForTx,
  waitUntil,
  walletFromEnvVar,
} from "./node.js";
import { chainTime } from "./settings.js";
import { type Series, seriesId, stakeKeyHashOf } from "./sworn.js";
import { mintTestDollars, tusdUnit } from "./testToken.js";
import { Treasury } from "./treasury.js";

// The scripted demo (BRIEF step C): the full Sworn lifecycle for one call and
// one put, then a fee sweep into the treasury and a 2-of-3 treasury payout,
// with every transaction recorded in demo.<network>.json. Same flow as the
// devnet e2e (src/sworn.integration.test.ts), on real wallets:
//   admin  = MNEMONIC (deployer, fee address, treasury member 1)
//   writer = DEMO_WRITER_MNEMONIC, buyer = DEMO_BUYER_MNEMONIC
//   treasury members 2, 3 = TREASURY_MEMBER_{2,3}_MNEMONIC

const ADA = 1_000_000n;
const TUSD = 1_000_000n;

type Step = { step: string; tx: string; link: string };

export async function runDemo(env: SwornEnv, deployment: SwornDeployment, file: string): Promise<void> {
  const { contract: adminC, wallet: admin, provider, network } = await createSwornFromEnv({ env, deployment });
  const devnet = env.provider.kind === "yaci";
  const t0 = Date.now();
  const log = (m: string) => console.log(`[${Math.round((Date.now() - t0) / 1000)}s] ${m}`);
  const steps: Step[] = [];
  const save = () =>
    writeFileSync(
      file,
      `${JSON.stringify({ network: devnet ? "devnet" : env.network, ranAt: new Date(t0).toISOString(), steps }, null, 2)}\n`,
    );

  const send = async (step: string, built: BuiltTx, signers?: MeshWallet[], watch?: string) => {
    if (signers) await built.sign({ signers });
    else await built.sign();
    await built.submit();
    await waitForTx(provider, built.txHash, watch);
    steps.push({ step, tx: built.txHash, link: explorerTx(env, built.txHash) });
    save();
    log(`${step}: ${explorerTx(env, built.txHash)}`);
    return built.txHash;
  };
  const balance = async (address: string, unit: string) =>
    (await provider.fetchAddressUTxOs(address))
      .flatMap((u) => u.output.amount)
      .filter((a) => a.unit === unit)
      .reduce((n, a) => n + BigInt(a.quantity), 0n);

  const writerW = await walletFromEnvVar(provider, env, "DEMO_WRITER_MNEMONIC");
  const buyerW = await walletFromEnvVar(provider, env, "DEMO_BUYER_MNEMONIC");
  const adminAddr = await admin.getChangeAddress();
  const writerAddr = await writerW.getChangeAddress();
  const buyerAddr = await buyerW.getChangeAddress();
  const quote = tusdUnit();

  // Fund the demo wallets: the faucet on a devnet, the deployer on preprod.
  for (const [who, addr] of [["writer", writerAddr], ["buyer", buyerAddr]] as const) {
    if ((await balance(addr, "lovelace")) >= 100n * ADA) continue;
    if (await topupOnDevnet(provider, addr, "1000")) {
      await waitFor(async () => (await balance(addr, "lovelace")) > 0n);
    } else {
      const b = new TxBuilder({ network, provider });
      await send(`fund ${who} (150 ADA)`, await b.build([output({ address: addr, value: { lovelace: 150n * ADA } })], { payer: admin }), undefined, addr);
    }
  }
  // Get test dollars: each mints from the open faucet when low.
  for (const [who, w, addr] of [["writer", writerW, writerAddr], ["buyer", buyerW, buyerAddr]] as const) {
    if ((await balance(addr, quote)) >= 100n * TUSD) continue;
    const got = await mintTestDollars({ provider, network, wallet: w, amount: 1000n * TUSD });
    await send(`${who}: get 1,000 test dollars`, got.built, undefined, addr);
  }

  const contractFor = (wallet: MeshWallet) =>
    new SwornContract({ provider, network, wallet, settings: adminC.settings, refScripts: deployment.refScripts });
  const w = contractFor(writerW);
  const b = contractFor(buyerW);
  const mine = { stakeKeyHash: stakeKeyHashOf(writerAddr) };

  // Expiry: long enough for eight lifecycle transactions on this chain.
  const expiry = BigInt((await chainTime(provider)) + (devnet ? 60_000 : 12 * 60_000));
  const terms = { underlying: "lovelace", quote, strikeNum: 1n, strikeDen: 2n, unitSize: 10n * ADA, expiry };
  log(`series expire at ${new Date(Number(expiry)).toISOString()}`);

  for (const [s, priceAsset, pricePer, label] of [
    [{ kind: "call", ...terms } as Series, "lovelace", 10n * ADA, "ADA"],
    [{ kind: "put", ...terms } as Series, quote, 5n * TUSD, "tUSD"],
  ] as const) {
    const k = s.kind;
    log(`${k}: series ${seriesId(s)}`);
    await send(`${k}: earn (write 3, list at ${pricePer / ADA} ${label} each)`, await w.writeAndList(s, 3n, priceAsset, pricePer), undefined, writerAddr);
    const listing = (await b.listings()).find((l) => l.listing.option === w.optionUnit(s));
    if (!listing) throw new Error("listing not found");
    await send(`${k}: fill 2 (10% fee to the fee address)`, await b.fill(listing, 2n), undefined, buyerAddr);
    const pos = await w.positionFor(s, 3n, mine);
    if (!pos) throw new Error("position not found");
    await send(`${k}: exercise 1`, await b.exercise(pos, 1n), undefined, buyerAddr);
    const rest = (await w.listings()).find((l) => l.listing.option === w.optionUnit(s));
    if (!rest) throw new Error("listing remainder not found");
    await send(`${k}: cancel the rest of the listing`, await w.cancel(rest), undefined, writerAddr);
    const pos2 = await w.positionFor(s, 2n, mine);
    if (!pos2) throw new Error("position not found");
    await send(`${k}: close 1`, await w.close(pos2, 1n), undefined, writerAddr);
  }

  const ours = (await w.myPositions()).filter((p) => p.position.series.expiry === expiry);
  log(`waiting for expiry (${Math.max(0, Math.round((Number(expiry) - (await chainTime(provider))) / 1000))}s); the buyer keeps 1 call and 1 put`);
  await waitUntil(provider, Number(expiry) + 1000);
  await send("reclaim both positions after expiry (one tx)", await w.reclaim(ours), undefined, writerAddr);

  // Treasury: sweep the demo's fees in (2 ADA from the call fill, 1 tUSD from
  // the put fill), then pay 1 tUSD out with 2-of-3 member signatures.
  if (deployment.treasury) {
    const treasury = new Treasury({ provider, network, wallet: admin, deployment: deployment.treasury });
    await send(
      "treasury: sweep the fees in (2 ADA + 1 tUSD)",
      await treasury.sweep([{ unit: "lovelace", quantity: (2n * ADA).toString() }, { unit: quote, quantity: TUSD.toString() }]),
      undefined,
      treasury.scripts.walletAddress,
    );
    const member2 = await walletFromEnvVar(provider, env, "TREASURY_MEMBER_2_MNEMONIC");
    const [m1, m2] = deployment.treasury.members;
    await send(
      "treasury: pay 1 tUSD out, signed by 2 of 3 members",
      await treasury.pay(adminAddr, [{ unit: quote, quantity: TUSD.toString() }], [m1!, m2!]),
      [admin, member2],
      treasury.scripts.walletAddress,
    );
  }
  log(`done: ${steps.length} transactions recorded in ${file}`);

  async function waitFor(ok: () => Promise<boolean>) {
    for (let i = 0; i < 60; i++) {
      if (await ok()) return;
      await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error("timed out");
  }
}
