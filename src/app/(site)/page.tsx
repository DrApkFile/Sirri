// The landing page. The app itself lives at /app.
import Link from "next/link";
import { LogoIcon } from "@/components/brand/Logo";
import { ArrowRight } from "@/components/landing/ArrowRight";
import { BuiltWithMarquee } from "@/components/landing/BuiltWith";
import { LoopVideo } from "@/components/landing/LoopVideo";
import { LANDING_MEDIA as media } from "@/components/landing/media";
import { UseCases } from "@/components/landing/UseCases";
import { NETWORK } from "@/lib/network";
import { NetworkPill } from "@/components/shell/NetworkPill";
import "./landing.css";


const NAV = [
  { href: "#meet", label: "How it works" },
  { href: "#ways", label: "Ways to club" },
  { href: "/community", label: "Community" },
  { href: "/demo", label: "Demo" },
] as const;

export default function Landing() {
  return (
    <div className="landing">
      <div className="l-first">
        <nav className="l-nav" aria-label="Main">
          <div className="l-nav-row">
            <div className="brand-row">
              <Link href="/" className="l-logo">
                <LogoIcon className="l-logo-icon" />
                <span>Sirri</span>
              </Link>
              <NetworkPill />
            </div>
            <div className="l-nav-links">
              {NAV.map((n) => (
                <a key={n.href} href={n.href} className="l-nav-link">
                  {n.label}
                </a>
              ))}
            </div>
            <Link href="/app" className="pill pill-nav">
              Open app
            </Link>
          </div>
        </nav>

        <section className="l-hero-outer">
          <div className="l-hero">
            <LoopVideo className="l-video" src={media.hero.file} poster={media.hero.placeholder} />
            <div className="l-hero-content">
              <h1 className="l-h1">An investment club for friends where only the members can see what you own.</h1>
              <p className="l-hero-p">Start a club, invite your people with a link, put money in together and vote on what to buy.</p>
              <div className="l-ctas">
                <Link href="/app" className="pill pill-lg pill-arrow">
                  Try the app
                  <span className="pill-circle">
                    <ArrowRight className="icon-5" />
                  </span>
                </Link>
                <Link href="/demo" className="pill pill-lg pill-ghost">
                  See a demo club
                </Link>
              </div>
              <p className="built-label">Built with</p>
              <BuiltWithMarquee variant="hero" />
            </div>
          </div>
        </section>
      </div>

      <section className="l-section l-py-24" id="meet">
        <div className="l-inner">
          <div className="l-grid-2 l-gap-12 l-mb-16">
            <div>
              <h2 className="l-h2">Meet Sirri.</h2>
              <Link href="/demo" className="pill pill-arrow">
                See a demo club
                <span className="pill-circle">
                  <ArrowRight className="icon-5" />
                </span>
              </Link>
            </div>
            <p className="l-info-p">
              Pool money with friends, vote on what to buy, and keep your holdings private. Everyone else sees that your club exists, not what&apos;s inside it.
            </p>
          </div>
          <div className="l-cards">
            <article className="l-card l-card-image" style={{ backgroundImage: `url("${media.card.file}"), url("${media.card.placeholder}")` }}>
              <h3 className="l-card-title">Private by default</h3>
              <p className="l-card-body">Members see the holdings; outsiders don&apos;t.</p>
            </article>
            <article className="l-card l-card-dark">
              <h3 className="l-card-title">
                Vote together,
                <br />
                buy together.
              </h3>
              <p className="l-card-body">Every buy needs the club&apos;s approval.</p>
            </article>
            <article className="l-card l-card-dark">
              <h3 className="l-card-title">
                Fair prices,
                <br />
                always.
              </h3>
              <p className="l-card-body">
                Every price comes from{" "}
                <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
                  CoinGecko
                </a>
                , shown next to the deal.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="l-section l-py-24" id="exposure">
        <div className="l-inner l-grid-2 l-gap-12">
          <div>
            <p className="l-eyebrow">Try this first</p>
            <h2 className="l-h2">What can strangers see about your wallet?</h2>
          </div>
          <div>
            <p className="l-info-p">
              Your holdings, every trade, and whether you made money. Connect your wallet and see what CoinGecko&apos;s public data shows anyone about it. Inside a Sirri club, none of
              this is visible.
            </p>
            <div className="l-ctas l-mt-8">
              <Link href="/exposure" className="pill pill-lg pill-arrow">
                Check my wallet
                <span className="pill-circle">
                  <ArrowRight className="icon-5" />
                </span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="l-section">
        <div className="l-inner l-backers">
          <p className="l-backers-text">Built in the open, on Solana.</p>
          <div className="l-backers-marquee">
            <BuiltWithMarquee variant="row" />
          </div>
        </div>
      </section>

      <UseCases video={media.ways.file} poster={media.ways.placeholder} />

      <footer className="l-footer">
        <div className="l-inner l-footer-row">
          <span className="l-logo l-logo-sm">
            <LogoIcon className="l-logo-icon" />
            <span>Sirri</span>
          </span>
          <p>
            {NETWORK === "devnet" ? "Runs on Solana's test network: no real money. " : ""}Private balances by Helius Privacy Rings · private payments via Gloam&apos;s
            open-source relay · club votes by Squads · prices by{" "}
            <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              CoinGecko
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}
