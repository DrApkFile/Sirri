// Dev only (404 in production builds): builds one wallet signing test transaction for
// /dev/wallet-signing on a real devnet blockhash. For the shapes where another key signs
// before the wallet, that key is the dealer (funded on devnet), so wallets can simulate
// the transaction. The server composes the memo itself from { version, role, wallet }:
// the dealer never signs bytes that came from the browser. Nothing is sent.
import { z } from "zod";
import { address, createKeyPairSignerFromPrivateKeyBytes, getBase64EncodedWireTransaction, type Blockhash } from "@solana/kit";
import { readServerEnv } from "@/config/env";
import { parseDealerSeed } from "@/lib/dealer/server";
import { buildSigningTest } from "@/lib/solana/walletSigningCheck";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({
  version: z.union([z.literal(0), z.literal(1)]),
  role: z.enum(["payer", "cosigner", "payer-cosigned"]),
  wallet: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
});

const LatestBlockhash = z.object({ result: z.object({ value: z.object({ blockhash: z.string(), lastValidBlockHeight: z.number() }) }) });

export async function POST(req: Request): Promise<Response> {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const read = readServerEnv();
  if (!read.ok) return Response.json({ error: read.detail }, { status: 503 });
  const env = read.value;
  if (env.HELIUS_API_KEY === undefined) return Response.json({ error: "HELIUS_API_KEY is not set" }, { status: 503 });
  if (env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK !== "devnet") return Response.json({ error: "devnet only" }, { status: 403 });

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return Response.json({ error: "body must be JSON" }, { status: 400 });
  }
  const body = Body.safeParse(json);
  if (!body.success) return Response.json({ error: "expected { version: 0|1, role, wallet }" }, { status: 400 });
  const { version, role } = body.data;
  const wallet = address(body.data.wallet);

  let otherKeys: CryptoKeyPair | undefined;
  let otherSigner: string | null = null;
  if (role !== "payer") {
    if (env.DEALER_SECRET === undefined) return Response.json({ error: "DEALER_SECRET is not set (the dealer is the funded co-signer)" }, { status: 503 });
    const seed = parseDealerSeed(env.DEALER_SECRET);
    if (!seed.ok) return Response.json({ error: seed.detail }, { status: 503 });
    const signer = await createKeyPairSignerFromPrivateKeyBytes(seed.value.slice());
    if (signer.address === wallet) return Response.json({ error: "connect a wallet other than the dealer" }, { status: 400 });
    otherKeys = signer.keyPair;
    otherSigner = signer.address;
  }

  const rpc = await fetch(`https://devnet.helius-rpc.com/?api-key=${env.HELIUS_API_KEY}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestBlockhash", params: [{ commitment: "confirmed" }] }),
  });
  const lh = LatestBlockhash.safeParse(await rpc.json());
  if (!lh.success) return Response.json({ error: "getLatestBlockhash failed" }, { status: 502 });
  const lifetime = { blockhash: lh.data.result.value.blockhash as Blockhash, lastValidBlockHeight: BigInt(lh.data.result.value.lastValidBlockHeight) };

  const tx = await buildSigningTest(version, role, wallet, lifetime, otherKeys);
  return Response.json({ transaction: getBase64EncodedWireTransaction(tx), lastValidBlockHeight: lh.data.result.value.lastValidBlockHeight, otherSigner });
}
