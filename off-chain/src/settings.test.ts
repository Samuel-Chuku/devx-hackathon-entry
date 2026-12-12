import { mConStr0, serializeData } from "@meshsdk/core";
import { settingsDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  decodeSettings,
  protocolSettingsData,
  type SettingsDeployment,
  settingsRefFor,
  type SwornParams,
} from "./settings.js";

// Offline: Settings script derivation and datum encoding are pure.
const DEPLOYMENT: SettingsDeployment = {
  seedUtxo: {
    txHash: "0000000000000000000000000000000000000000000000000000000000000000",
    outputIndex: 0,
  },
  authKeyHash: "00000000000000000000000000000000000000000000000000000000",
  applyDelay: 0,
};

const FEE_ADDRESS =
  "addr_test1qreuatuv24uarzs25lcj5zqg8ts576ql8jthag6jhfh3rf74lculhss5hxz07a77ja4gvh5n550zkgtpmtvl0ktdtnlsr9kv8k";
const PARAMS: SwornParams = {
  paused: false,
  feeBps: 1000n,
  feeAddress: FEE_ADDRESS,
  quoteAssets: ["cc".repeat(28) + "74555344"],
};

const datumCbor = (current: unknown, next: unknown = null, nextApply: number | null = null) =>
  serializeData(
    settingsDatumToData({ current: current as never, next: next as never, nextApply }),
    "Mesh",
  );

describe("Sworn Settings off-chain", () => {
  it("derives the settings NFT and address from a deployment", () => {
    const ref = settingsRefFor(DEPLOYMENT, 0);
    expect(ref.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(ref.tokenName).toBe("73657474696e6773"); // "settings"
    expect(ref.address.startsWith("addr_test")).toBe(true);
  });

  it("binds the instance to its seed UTxO", () => {
    const other = { ...DEPLOYMENT, seedUtxo: { ...DEPLOYMENT.seedUtxo, outputIndex: 1 } };
    expect(settingsRefFor(other, 0).policyId).not.toBe(settingsRefFor(DEPLOYMENT, 0).policyId);
  });

  it("round-trips SwornParams through the datum, with a pending proposal", () => {
    const next = { ...PARAMS, paused: true, feeBps: 50n, quoteAssets: [] };
    const cbor = datumCbor(protocolSettingsData(PARAMS), protocolSettingsData(next), 1_700_000_000_000);
    expect(decodeSettings(cbor, 0).state).toEqual({
      current: PARAMS,
      pending: { params: next, applyAfter: 1_700_000_000_000 },
    });
  });

  it("decodes a datum with no pending proposal", () => {
    expect(decodeSettings(datumCbor(protocolSettingsData(PARAMS)), 0).state).toEqual({
      current: PARAMS,
      pending: null,
    });
  });

  it("has the single-field Constr(0, [_]) shape settings_typed requires", () => {
    const data = protocolSettingsData(PARAMS) as { alternative: number; fields: unknown[] };
    expect(data.alternative).toBe(0);
    expect(data.fields).toHaveLength(1);
  });

  it("rejects a value that is not a ProtocolSettings record", () => {
    expect(() => decodeSettings(datumCbor(mConStr0([5])), 0)).toThrow(
      /not a ProtocolSettings record/,
    );
  });
});
