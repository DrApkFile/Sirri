// GET /api/status: which settings this server has, and whether the server-side SDKs load here.
// Names, yes/no and load errors only, never values.
import { readServerEnv } from "@/config/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const has = (name: string): boolean => {
  const v = process.env[name];
  return v !== undefined && v.trim() !== "";
};

/** The modules the trading, chat and community routes load at start. A failure here is why those routes answer 500. */
const MODULES = {
  "@heliuslabs/spr": () => import("@heliuslabs/spr"),
  "@sqds/multisig": () => import("@sqds/multisig"),
  "@gloamtrade/sdk/solana": () => import("@gloamtrade/sdk/solana"),
  "lib/community/chain": () => import("@/lib/community/chain"),
  "lib/chat/members": () => import("@/lib/chat/members"),
} as const;

const LOAD_ERROR_CHARS = 300;

async function loads(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [name, load] of Object.entries(MODULES)) {
    try {
      await load();
      out[name] = "ok";
    } catch (e) {
      out[name] = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, LOAD_ERROR_CHARS);
    }
  }
  return out;
}

export async function GET(): Promise<Response> {
  const env = readServerEnv();
  return Response.json({
    settingsValid: env.ok,
    problem: env.ok ? null : env.detail,
    network: process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK ?? null,
    ringsEnabled: process.env.NEXT_PUBLIC_SOLANA_RINGS_ENABLED === "1",
    node: process.version,
    set: Object.fromEntries(
      ["HELIUS_API_KEY", "GLOAM_SOLANA_RELAYER_SECRET", "COINGECKO_API_KEY", "COINGECKO_PLAN", "DEALER_SECRET", "DEALER_QUOTE_SECRET", "DATABASE_URL"].map((n) => [n, has(n)]),
    ),
    modules: await loads(),
  });
}
