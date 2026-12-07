// T2 — Which tokens can a Sirri club hold privately? (read-only, no funds needed)
// Rings needs a per-mint "SPL interface" (asset registry + vault PDAs) before a
// token can enter the pool. New interfaces need the protocol authority unless
// `splInterfaceCreationIsPermissionless` is on (zolana docs/spec.md, create_spl_interface).
import { getSplAssetRegistryAddress, getProtocolConfigAddress } from "@heliuslabs/spr/addresses";
import { decodeProtocolConfig, decodeSplAssetRegistry } from "@heliuslabs/spr/interface";
import { ringsClient, Evidence, errText, type Network } from "./common.js";

// xStock mints come from the CoinGecko Builder Kit's rwa-analytics sample data.
const MINTS: Record<Network, Record<string, string>> = {
  mainnet: {
    USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    ZEC: "A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS", NVDAx: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    SPYx: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", TSLAx: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
    QQQx: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ",
    ...Object.fromEntries((process.env.EXTRA_MAINNET_MINTS ?? "").split(",").filter(Boolean).map((m) => [m, m])),
  },
  devnet: { USDC: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" },
};

const ev = new Evidence("t2-mint-support", "Which tokens have a Privacy Rings SPL interface, and can we add one ourselves?");
const result: Record<string, unknown> = {};
let anyStockSupported = false;
let anyError = false;

for (const network of ["mainnet", "devnet"] as Network[]) {
  try {
    const client = ringsClient(network);
    const configAddr = await getProtocolConfigAddress();
    const [config] = await client.getMultipleAccounts([configAddr]);
    const decoded = config ? decodeProtocolConfig(Uint8Array.from(config.data as Uint8Array)) : undefined;
    const permissionless = decoded?.splInterfaceCreationIsPermissionless;
    ev.step(`${network}: protocol config`, { address: configAddr, found: Boolean(config), splInterfaceCreationIsPermissionless: permissionless });
    const rows: Record<string, unknown> = {};
    for (const [symbol, mint] of Object.entries(MINTS[network])) {
      const registry = await getSplAssetRegistryAddress(mint as never);
      const [acc] = await client.getMultipleAccounts([registry]);
      let assetId: unknown = null;
      if (acc) { try { assetId = (decodeSplAssetRegistry(Uint8Array.from(acc.data as Uint8Array)) as { assetId?: unknown }).assetId ?? "decoded"; } catch { assetId = "present (undecoded)"; } }
      rows[symbol] = { mint, registry, supported: Boolean(acc), assetId };
      if (acc && /x$/.test(symbol)) anyStockSupported = true;
      ev.step(`${network}: ${symbol}`, { supported: Boolean(acc) });
    }
    result[network] = { protocolConfig: configAddr, splInterfaceCreationIsPermissionless: permissionless, mints: rows };
  } catch (e) { anyError = true; ev.step(`${network}: error`, { error: errText(e) }); result[network] = { error: errText(e) }; }
}

const mainnet = result.mainnet as { splInterfaceCreationIsPermissionless?: boolean } | undefined;
if (anyError && (result.mainnet as { error?: string } | undefined)?.error) ev.finish("BLOCKED", "Could not read chain state; check HELIUS_API_KEY and network.", { result });
if (anyStockSupported) ev.finish("PASS", "At least one tokenized stock already has a Rings SPL interface, so a club can hold it privately.", { result });
if (mainnet?.splInterfaceCreationIsPermissionless) ev.finish("PASS", "No tokenized stock is listed yet, but interface creation is permissionless, so we can add the club's tokens ourselves (one create_spl_interface each).", { result });
ev.finish("FAIL", "No tokenized stock has a Rings SPL interface and creation is gated by the protocol authority: private holdings limited to listed tokens (ask Helius to list xStocks).", { result });
