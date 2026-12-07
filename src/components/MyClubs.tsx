"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { loadClubs, type StoredClub } from "@/lib/club/store";

export function MyClubs() {
  const [clubs, setClubs] = useState<StoredClub[] | null>(null);
  useEffect(() => setClubs(loadClubs()), []);
  if (clubs === null || clubs.length === 0) return null;
  return (
    <section className="card">
      <h2>Your clubs</h2>
      <ul>
        {clubs.map((c) => (
          <li key={c.multisig}>
            <Link href={`/club/${c.multisig}`}>{c.name}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
