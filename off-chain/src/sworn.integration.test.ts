import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { type BuiltTx, MeshWallet, type UTxO, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { SwornContract } from "./contract.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { chainTime, launchSettings, ProtocolSettings, type SwornParams } from "./settings.js";
import { hasBundledBlueprint, type Series, seriesId, stakeKeyHashOf } from "./sworn.js";
import { mintTestDollars, tusdUnit } from "./testToken.js";

// Devnet end-to-end (design §14, last row): for one call and one put series,
// Earn (write + list) → Fill 2 → Exercise 1 → Cancel → Close 1 → Reclaim after
// expiry, with every token balance asserted. Kept lean on purpose: no Settings
// propose/apply waits (pause is checked with a second Settings instance
// launched paused), and a short expiry. Runs only when a devnet is up
// (INDEXER_URL) and the blueprint is bundled; skips otherwise.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("Sworn on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error("Devnet is live but no bundled blueprint: build the on-chain component first.");
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (m: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}`);

/** How long the series live: enough for the ten lifecycle transactions. */
const EXPIRY_MS = 50_000;
const ADA = 1_000_000n;
const TUSD = 1_000_000n; // 6 decimals

(canRun ? describe : describe.skip)("Sworn on a Yaci devnet", () => {
  it("runs the full call and put lifecycle", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);

    const newWallet = async () => {
      const brewed = MeshWallet.brew();
      const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
      const wallet = new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words },
      });
      await wallet.init();
      const address = await wallet.getChangeAddress();
      await provider.addressTopup(address, "10"); // collateral
      await provider.addressTopup(address, "5000");
      return { wallet, address };
    };
    // One at a time: the faucet spends from a single wallet.
    const admin = await newWallet();
    const writer = await newWallet();
    const buyer = await newWallet();
    for (const w of [admin, writer, buyer]) {
      for (let i = 0; (await provider.fetchAddressUTxOs(w.address)).length < 2; i++) {
        if (i > 60) throw new Error("faucet timeout");
        await wait(1000);
      }
    }
    const network = await resolveNetwork(
      {
        network: "preprod",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: [],
      },
      provider,
    );

    const submit = async (built: BuiltTx, watch?: string) => {
      await built.sign();
      await built.submit();
      await waitForTx(provider, built.txHash, watch);
      return built.txHash;
    };
    const balance = async (address: string, unit: string) =>
      (await provider.fetchAddressUTxOs(address))
        .flatMap((u) => u.output.amount)
        .filter((a) => a.unit === unit)
        .reduce((n, a) => n + BigInt(a.quantity), 0n);
    /** The output of `tx` paid to `address` carrying `tag` as inline datum. */
    const tagged = async (tx: string, address: string, tag: UTxO) => {
      const outs = (await provider.fetchUTxOs(tx)).filter((u) => u.output.address === address);
      const want = `d8799f5820${tag.input.txHash}${tag.input.outputIndex.toString(16).padStart(2, "0")}ff`;
      const out = outs.find((u) => u.output.plutusData === want);
      expect(out, `tagged output to ${address.slice(0, 24)}… in ${tx}`).toBeDefined();
      return (unit: string) =>
        out!.output.amount.filter((a) => a.unit === unit).reduce((n, a) => n + BigInt(a.quantity), 0n);
    };

    // "Get test dollars": the writer (put collateral) and the buyer (call
    // strikes) each mint the faucet's cap, 1,000 tUSD, for themselves.
    const quote = tusdUnit();
    for (const who of [writer, buyer]) {
      const got = await mintTestDollars({ provider, network, wallet: who.wallet, amount: 1000n * TUSD });
      expect(got.unit).toBe(quote);
      await submit(got.built, who.address);
      expect(await balance(who.address, quote)).toBe(1000n * TUSD);
    }
    await expect(
      mintTestDollars({ provider, network, wallet: buyer.wallet, amount: 1000n * TUSD + 1n }),
    ).rejects.toThrow(/per transaction/);
    log(`tUSD ${quote}`);

    // Settings: one live instance, one launched paused for the pause rule.
    const params: SwornParams = { paused: false, feeBps: 1000n, feeAddress: admin.address, quoteAssets: [quote] };
    const live = await launchSettings({ provider, network, wallet: admin.wallet, params });
    await submit(live.built, admin.address);
    const paused = await launchSettings({ provider, network, wallet: admin.wallet, params: { ...params, paused: true } });
    await submit(paused.built, admin.address);
    const settings = new ProtocolSettings({ provider, network, wallet: admin.wallet, deployment: live.deployment });
    expect((await settings.read()).current).toEqual(params);
    const pausedRef = new ProtocolSettings({ provider, network, wallet: admin.wallet, deployment: paused.deployment }).ref;
    log("Settings launched (live + paused)");

    const w = new SwornContract({ provider, network, wallet: writer.wallet, settings: settings.ref });
    const b = new SwornContract({ provider, network, wallet: buyer.wallet, settings: settings.ref });
    const wPaused = new SwornContract({ provider, network, wallet: writer.wallet, settings: pausedRef });

    // Yaci Store cannot list UTxOs by script credential, so the test finds
    // Positions by the writer's full Position address (see positions()).
    const mine = { stakeKeyHash: stakeKeyHashOf(writer.address) };
    const expiry = BigInt((await chainTime(provider)) + EXPIRY_MS);
    const terms = { underlying: "lovelace", quote, strikeNum: 1n, strikeDen: 2n, unitSize: 10n * ADA, expiry };
    const call: Series = { kind: "call", ...terms };
    const put: Series = { kind: "put", ...terms };
    const strike = 5n * TUSD; // per token: 10 ADA × 0.5

    // Pause: Write is refused while Settings.paused.
    await expect(wPaused.write(call, 1n)).rejects.toThrow(/paused/);

    const start = {
      writerTusd: await balance(writer.address, quote),
      buyerTusd: await balance(buyer.address, quote),
      adminTusd: await balance(admin.address, quote),
    };

    for (const [s, priceAsset, pricePer] of [
      [call, "lovelace", 2n * ADA],
      [put, quote, 1n * TUSD],
    ] as const) {
      const unit = w.optionUnit(s);
      const c = s.kind === "call" ? { unit: "lovelace", per: 10n * ADA } : { unit: quote, per: strike };

      // Earn: write 3 and list all 3 in one transaction.
      const earnTx = await submit(await w.writeAndList(s, 3n, priceAsset, pricePer));
      let pos = await w.positionFor(s, 3n, mine);
      expect(pos?.position.outstanding).toBe(3n);
      expect(BigInt(pos!.utxo.output.amount.find((a) => a.unit === c.unit)!.quantity)).toBe(3n * c.per);
      expect(pos!.utxo.input.txHash).toBe(earnTx);
      let listing = (await b.listings()).find((l) => l.listing.option === unit);
      expect(listing?.units).toBe(3n);
      expect(await balance(writer.address, unit)).toBe(0n);
      log(`${s.kind}: earn 3 ok (series ${seriesId(s).slice(0, 12)}…)`);

      // Fill 2: the seller gets price − 10%, the fee address 10%, both tagged.
      const fillTx = await submit(await b.fill(listing!, 2n), buyer.address);
      const price = 2n * pricePer;
      expect((await tagged(fillTx, writer.address, listing!.utxo))(priceAsset)).toBeGreaterThanOrEqual(price - price / 10n);
      expect((await tagged(fillTx, admin.address, listing!.utxo))(priceAsset)).toBeGreaterThanOrEqual(price / 10n);
      expect(await balance(buyer.address, unit)).toBe(2n);
      listing = (await b.listings()).find((l) => l.listing.option === unit);
      expect(listing?.units).toBe(1n);
      log(`${s.kind}: fill 2 ok`);

      // Exercise 1: the writer gets the delivery, tagged; 2 remain outstanding.
      const exTx = await submit(await b.exercise(pos!, 1n), buyer.address);
      const d = s.kind === "call" ? { unit: quote, n: strike } : { unit: "lovelace", n: 10n * ADA };
      expect((await tagged(exTx, writer.address, pos!.utxo))(d.unit)).toBeGreaterThanOrEqual(d.n);
      expect(await balance(buyer.address, unit)).toBe(1n);
      pos = await w.positionFor(s, 1n, mine);
      expect(pos?.position.outstanding).toBe(2n);
      expect(BigInt(pos!.utxo.output.amount.find((a) => a.unit === c.unit)!.quantity)).toBe(2n * c.per);
      log(`${s.kind}: exercise 1 ok`);

      // Cancel the rest of the listing, then Close 1 with the returned token.
      await submit(await w.cancel(listing!), writer.address);
      expect(await balance(writer.address, unit)).toBe(1n);
      await submit(await w.close(pos!, 1n), writer.address);
      expect(await balance(writer.address, unit)).toBe(0n);
      pos = await w.positionFor(s, 1n, mine);
      expect(pos?.position.outstanding).toBe(1n);
      expect(BigInt(pos!.utxo.output.amount.find((a) => a.unit === c.unit)!.quantity)).toBe(c.per);
      log(`${s.kind}: cancel + close 1 ok`);
    }

    // The buyer still holds 1 call and 1 put; both Positions keep 1 outstanding.
    // After expiry the writer reclaims both in one transaction.
    const ours = (await w.myPositions()).filter((p) => p.position.series.expiry === expiry);
    expect(ours).toHaveLength(2);
    await expect(w.reclaim(ours)).rejects.toThrow(/outstanding expires/);
    log(`waiting for expiry (${Math.max(0, Number(expiry) - (await chainTime(provider))) / 1000}s)`);
    await waitUntil(provider, Number(expiry));
    const reclaimTx = await submit(await w.reclaim(ours), writer.address);
    const callPos = ours.find((p) => p.position.series.kind === "call")!;
    const putPos = ours.find((p) => p.position.series.kind === "put")!;
    expect((await tagged(reclaimTx, writer.address, callPos.utxo))("lovelace")).toBeGreaterThanOrEqual(10n * ADA);
    expect((await tagged(reclaimTx, writer.address, putPos.utxo))(quote)).toBe(strike);
    expect((await w.myPositions()).filter((p) => p.position.series.expiry === expiry)).toHaveLength(0);
    log("reclaim (batched) ok");

    // Token balances, exactly. Put collateral 15 tUSD: 5 to the exerciser, 5
    // back on close, 5 back on reclaim. Writer +5 from the call exercise,
    // +1.8 put premium; buyer −5 strike −2 premium +5 put exercise; fee +0.2.
    expect((await balance(writer.address, quote)) - start.writerTusd).toBe(-5n * TUSD + 5n * TUSD + 1_800_000n);
    expect((await balance(buyer.address, quote)) - start.buyerTusd).toBe(-5n * TUSD - 2n * TUSD + 5n * TUSD);
    expect((await balance(admin.address, quote)) - start.adminTusd).toBe(200_000n);
    expect(await balance(buyer.address, w.optionUnit(call))).toBe(1n);
    expect(await balance(buyer.address, w.optionUnit(put))).toBe(1n);
    log("all balances asserted");
  }, 600_000);
});
