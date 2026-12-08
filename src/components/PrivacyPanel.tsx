// "What outsiders see": the honest side-by-side. Claims here must match docs/CLAIMS.md.
import { solscanAccount } from "@/lib/network";

export function PrivacyPanel({ vault, multisig }: { vault: string; multisig: string }) {
  return (
    <section className="card">
      <h2>What outsiders see</h2>
      <div className="two-col">
        <div>
          <h3>Members (you)</h3>
          <ul>
            <li>Which tokens the club owns</li>
            <li>How much of each</li>
            <li>Each member&apos;s share</li>
          </ul>
        </div>
        <div>
          <h3>Everyone else</h3>
          <ul>
            <li>That this club exists and who its members are</li>
            <li>That members sent it private payments</li>
            <li>
              <strong>Not</strong> which tokens or how much
            </li>
          </ul>
        </div>
      </div>
      <p className="muted">
        Check it yourself: <a href={solscanAccount(vault)} target="_blank" rel="noreferrer">the club&apos;s account on Solscan</a> ·{" "}
        <a href={solscanAccount(multisig)} target="_blank" rel="noreferrer">its members</a> (Solscan is a public record of Solana transactions). The club&apos;s trading partner, which sells the club what it buys, does see what it sold the club.
      </p>
    </section>
  );
}
