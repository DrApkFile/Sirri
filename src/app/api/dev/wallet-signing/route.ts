// Dev only (404 in production builds): builds one wallet signing test transaction for
// /dev/wallet-signing on a real devnet blockhash. For the shapes where another key signs
// before the wallet, that key is the dealer (funded on devnet), so wallets can simulate
// the transaction. The server composes the memo itself from { version, role, wallet }:
// the dealer never signs bytes that came from the browser. Nothing is sent here.
// "payer-first" is built unsigned and kept (by id) for ./cosign and ./send.
import { z } from "zod";
import { address, getBase64EncodedWireTransaction, type Blockhash } from "@solana/kit";
import { buildSigningTest } from "@/lib/solana/walletSigningCheck";
import { dealerKeys, devOnly, devRpc, putPayerFirst } from "@/lib/solana/walletSigningServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({
  version: z.union([z.literal(0), z.literal(1)]),
  role: z.enum(["payer", "cosigner", "payer-cosigned", "payer-first"]),
  wallet: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
});

const LatestBlockhash = z.object({ value: z.object({ blockhash: z.string(), lastValidBlockHeight: z.number() }) });

export async function POST(req: Request): Promise<Response> {
  const dev = devOnly();
  if (!dev.ok) return dev.res;
  const env = dev.env;

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return Response.json({ error: "body must be JSON" }, { status: 400 });
  }
  const body = Body.safeParse(json);
  if (!body.success) return Response.json({ error: "expected { version: 0|1, role, wallet }" }, { status: 400 });
  const { version, role } = body.data;
  if (role === "payer-first" && version !== 0) return Response.json({ error: "payer-first is v0 only" }, { status: 400 });
  const wallet = address(body.data.wallet);

  let otherKeys: CryptoKeyPair | undefined;
  let otherSigner: string | null = null;
  if (role !== "payer") {
    const dealer = await dealerKeys(env);
    if (!dealer.ok) return dealer.res;
    if (dealer.address === wallet) return Response.json({ error: "connect a wallet other than the dealer" }, { status: 400 });
    otherKeys = dealer.keys;
    otherSigner = dealer.address;
  }

  // Same commitment as club creation (browserConnection → getLatestBlockhash("confirmed")).
  const lh = LatestBlockhash.safeParse(await devRpc(env, "getLatestBlockhash", [{ commitment: "confirmed" }]));
  if (!lh.success) return Response.json({ error: "getLatestBlockhash failed" }, { status: 502 });
  const lifetime = { blockhash: lh.data.value.blockhash as Blockhash, lastValidBlockHeight: BigInt(lh.data.value.lastValidBlockHeight) };

  const tx = await buildSigningTest(version, role, wallet, lifetime, otherKeys);
  const id = role === "payer-first" ? putPayerFirst({ built: tx, wallet, lastValidBlockHeight: lifetime.lastValidBlockHeight }) : null;
  return Response.json({ transaction: getBase64EncodedWireTransaction(tx), lastValidBlockHeight: lh.data.value.lastValidBlockHeight, otherSigner, id });
}
