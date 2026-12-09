// The chat sign-in bug (9 Dec): on Vercel every route that reads a Squads multisig (chat session,
// community listing, dealer) answered an empty 500, which the chat showed as "the server didn't
// accept that". Cause: Vercel's runtime refuses require() of an ES module, and @sqds/multisig →
// @solana/web3.js → rpc-websockets required uuid 14 (ESM only). Locally Node allows it, so
// nothing failed here. package.json pins rpc-websockets' uuid to 11.1.1 (ships CommonJS).
// These tests load each server-external SDK the way Next loads it, with require() of ESM off.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

const ROOT = new URL("../../", import.meta.url).pathname;

function loadsWithoutRequireOfEsm(specifier: string): { ok: true } | { ok: false; error: string } {
  const name = specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0];
  const pkg = JSON.parse(readFileSync(`${ROOT}node_modules/${name}/package.json`, "utf8")) as { type?: string };
  const load = pkg.type === "module" ? `await import(${JSON.stringify(specifier)})` : `require(${JSON.stringify(specifier)})`;
  const script = `(async () => { ${load}; })().then(() => console.log("LOADED"), (e) => { console.log(String(e && e.code || e)); process.exit(1); });`;
  try {
    const out = execFileSync(process.execPath, ["--no-experimental-require-module", "-e", script], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return out.includes("LOADED") ? { ok: true } : { ok: false, error: out };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    return { ok: false, error: `${err.stdout ?? ""}${(err.stderr ?? "").split("\n").find((l) => l.includes("ERR_")) ?? ""}` };
  }
}

describe("server SDKs load on a runtime without require() of ES modules (Vercel)", () => {
  const externals = nextConfig.serverExternalPackages ?? [];

  it("next.config still keeps the Squads and Rings SDKs external (what this test guards)", () => {
    expect(externals).toEqual(expect.arrayContaining(["@sqds/multisig", "@heliuslabs/spr"]));
  });

  it.each(externals)("loads %s", (specifier) => {
    expect(loadsWithoutRequireOfEsm(specifier)).toEqual({ ok: true });
  }, 60_000);

  it("rpc-websockets' uuid is pinned to a version with a CommonJS build (a change back fails here)", () => {
    const pkg = JSON.parse(readFileSync(`${ROOT}package.json`, "utf8")) as { overrides?: Record<string, Record<string, string>> };
    expect(pkg.overrides?.["rpc-websockets"]?.uuid).toBe("11.1.1");
    expect(loadsWithoutRequireOfEsm("rpc-websockets")).toEqual({ ok: true });
  }, 60_000);
});
