"use client";
// Is this club one of Sirri's example clubs (created by its operator wallet)? The server reads
// the creation transaction (/api/community/example). Unreadable is "don't know": no line, never
// a guess.
import { apiFetch } from "@/lib/club/apiFetch";

export async function readIsExample(multisig: string): Promise<boolean | undefined> {
  try {
    const res = await apiFetch(`/api/community/example?multisig=${encodeURIComponent(multisig)}`, { method: "GET" }, []);
    if (!res.ok) return undefined;
    const body = (await res.json()) as { example?: unknown };
    return typeof body.example === "boolean" ? body.example : undefined;
  } catch (e) {
    console.warn("example check failed", multisig, e); // no line; the page works without it
    return undefined;
  }
}
