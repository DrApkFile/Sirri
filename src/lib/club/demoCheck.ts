"use client";
// Is this club one of Sirri's demo clubs? Read from the multisig's members on chain (public).
// Unreadable is "don't know": no label, never a guess.
import * as multisig from "@sqds/multisig";
import { PublicKey, type Connection } from "@solana/web3.js";
import { isDemoClub } from "@/lib/demo/operator";

export async function readIsDemo(connection: Connection, address: string): Promise<boolean | undefined> {
  try {
    const info = await connection.getAccountInfo(new PublicKey(address), "confirmed");
    if (info === null) return undefined;
    const [ms] = multisig.accounts.Multisig.fromAccountInfo(info);
    return isDemoClub(ms.members.map((m) => m.key.toBase58()));
  } catch (e) {
    console.warn("demo check failed", address, e); // no label; the page works without it
    return undefined;
  }
}
