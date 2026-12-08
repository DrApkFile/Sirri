import Link from "next/link";
import { MyClubs } from "@/components/MyClubs";

export default function Home() {
  return (
    <main>
      <h1>An investment club for friends where only the members can see what you own.</h1>
      <p className="lede">
        Start a club, invite your people with a link, put money in together and vote on what to buy. Everyone else sees that the club
        exists, not what&apos;s inside it.
      </p>
      <p>
        <Link className="btn" href="/clubs/new">
          Start a club
        </Link>{" "}
        <Link className="btn secondary" href="/demo">
          See a demo club
        </Link>
      </p>
      <MyClubs />
      <section className="card">
        <h2>How it works</h2>
        <ol>
          <li>Start a club and share its invite link. The link holds the key that lets members see inside.</li>
          <li>Members add money privately.</li>
          <li>Pick something to buy. Members approve it, and the club buys it privately at a CoinGecko price.</li>
          <li>Everyone sees their share, valued with live CoinGecko prices.</li>
        </ol>
      </section>
    </main>
  );
}
