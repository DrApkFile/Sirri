// Sirri's devnet copy of Gloam's Solana endpoints (MIT, github.com/gloamtrade/gloam,
// app/src/app/api/solana/*), served by plain Node instead of Next.js.
// The Gloam SDK talks to it with { network: "devnet", baseUrl: "http://localhost:8787" }.
//
// Needs (relay/.env or the shell):
//   NEXT_PUBLIC_SOLANA_RINGS_ENABLED=1
//   NEXT_PUBLIC_SOLANA_RINGS_NETWORK=devnet
//   HELIUS_API_KEY=...
//   GLOAM_SOLANA_RELAYER_SECRET=...   (devnet fee-payer key, see README)
//   GLOAM_SOLANA_REBROADCAST_RPC=https://api.devnet.solana.com
import "dotenv/config";
import { readFileSync, existsSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

// Defaults for a local devnet relay. Gloam's config reads these at import time,
// so they are set before the routes are loaded (dynamic imports below).
process.env.NEXT_PUBLIC_SOLANA_RINGS_ENABLED ||= "1";
process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK ||= "devnet";
const keyFile = process.env.GLOAM_SOLANA_RELAYER_FILE || "relay/relayer.json";
if (!process.env.GLOAM_SOLANA_RELAYER_SECRET && existsSync(keyFile)) {
  process.env.GLOAM_SOLANA_RELAYER_SECRET = readFileSync(keyFile, "utf8").trim();
}
if (!process.env.GLOAM_SOLANA_RELAYER_SECRET) {
  console.error(`No relayer key: run \`npm run relay:key\` first (writes ${keyFile}).`);
  process.exit(1);
}
const rpc = await import("./routes/rpc");
const relay = await import("./routes/relay");
const spr = await import("./routes/spr");

const PORT = Number(process.env.RELAY_PORT || 8787);

async function toRequest(req: IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  return new Request(`http://localhost:${PORT}${req.url}`, {
    method: req.method, headers, ...(body && req.method !== "GET" && req.method !== "HEAD" ? { body } : {}),
  });
}

async function send(res: ServerResponse, out: Response): Promise<void> {
  res.statusCode = out.status;
  out.headers.forEach((v, k) => res.setHeader(k, v));
  res.end(Buffer.from(await out.arrayBuffer()));
}

type Handler = (req: Request, ctx?: unknown) => Promise<Response> | Response;
const route = (h: Record<string, unknown>, method: string): Handler | undefined => h[method] as Handler | undefined;

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
    const method = req.method ?? "GET";
    const request = await toRequest(req);
    let handler: Handler | undefined;
    let ctx: unknown;
    if (url.pathname === "/api/solana/rpc") handler = route(rpc, method);
    else if (url.pathname === "/api/solana/relay") handler = route(relay, method);
    else if (url.pathname.startsWith("/api/solana/spr/")) {
      handler = route(spr, method);
      ctx = { params: Promise.resolve({ path: url.pathname.slice("/api/solana/spr/".length).split("/").filter(Boolean) }) };
    }
    if (!handler) return send(res, Response.json({ error: "not_found" }, { status: 404 }));
    const out = ctx === undefined ? await (handler as (r: Request) => Promise<Response>)(request) : await handler(request, ctx);
    console.log(`${method} ${url.pathname} -> ${out.status}`);
    await send(res, out);
  } catch (e) {
    console.error(e);
    await send(res, Response.json({ error: "server_error", message: (e as Error).message }, { status: 500 }));
  }
}).listen(PORT, async () => {
  console.log(`Sirri devnet Gloam relay on http://localhost:${PORT}  (network: ${process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK})`);
  const status = await (await relay.GET()).json();
  console.log("relay status:", JSON.stringify(status));
  if (!status.on) console.log("  -> not on: check HELIUS_API_KEY in .env");
  else if (!status.funded) console.log(`  -> not funded: send devnet SOL to ${status.relayer} (faucet.solana.com, Devnet)`);
});
