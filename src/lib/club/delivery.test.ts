import { beforeEach, describe, expect, it, vi } from "vitest";

// The decrypt and the registry scan are the SDK's; here only the order and the fail-closed
// rule around them are under test. The real path is checked on chain by `npm run check:delivery`.
const sdk = vi.hoisted(() => ({
  decrypt: vi.fn(),
  backfill: vi.fn(),
  balance: { value: 0n },
}));

vi.mock("@heliuslabs/spr/transaction", () => ({
  decryptTransactions: sdk.decrypt,
  serializeWallet: () => "wallet",
  deserializeWallet: () => ({}),
}));
vi.mock("@heliuslabs/spr/wallet", () => ({ backfillAssetRegistry: sdk.backfill }));
vi.mock("@/lib/rings/transactDecode", () => ({ decodeTransact: () => ({}) }));
vi.mock("@/lib/dealer/preview", () => ({ previewOf: () => ({}) }));
vi.mock("@/lib/rings/vault", () => ({ balanceOf: () => sdk.balance.value }));

const { deliveredToVault } = await import("./delivery");

const MINT = "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a";
const view = { wallet: {}, keys: {} } as never;
const client = { solanaRpc: {}, commitment: "confirmed" } as never;
const delivery = { data: new Uint8Array([16]), accounts: [] };
const report = (unknown: bigint[]) => ({ unknownAssetIds: unknown, unknownAssetFields: [] });

beforeEach(() => {
  sdk.decrypt.mockReset();
  sdk.backfill.mockReset();
  sdk.balance.value = 0n;
});

describe("deliveredToVault", () => {
  it("A11: a club's first-ever token fills the registry from chain, then reads the delivery", async () => {
    sdk.decrypt.mockResolvedValueOnce(report([790n])).mockImplementationOnce(async () => {
      sdk.balance.value = 1_000n;
      return report([]);
    });
    sdk.backfill.mockResolvedValue(1);
    const r = await deliveredToVault(view, client, delivery, MINT);
    expect(r).toEqual({ ok: true, value: { units: 1_000n, registryBackfilled: true } });
    expect(sdk.backfill).toHaveBeenCalledTimes(1);
    expect(sdk.decrypt).toHaveBeenCalledTimes(2);
  });

  it("A11: a known token reads without a registry scan", async () => {
    sdk.decrypt.mockImplementationOnce(async () => {
      sdk.balance.value = 2_775n;
      return report([]);
    });
    const r = await deliveredToVault(view, client, delivery, MINT);
    expect(r).toEqual({ ok: true, value: { units: 2_775n, registryBackfilled: false } });
    expect(sdk.backfill).not.toHaveBeenCalled();
  });

  it("A11: refuses when the token is still unknown after the scan, instead of reading 0", async () => {
    sdk.decrypt.mockResolvedValue(report([790n]));
    sdk.backfill.mockResolvedValue(0);
    const r = await deliveredToVault(view, client, delivery, MINT);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("SETTLEMENT_TX_MISMATCH");
      expect(r.detail).toContain("790");
    }
  });
});
