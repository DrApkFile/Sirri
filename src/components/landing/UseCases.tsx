"use client";
// "Ways to club": three kinds of club, as tabs over one video card.
import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "@/components/landing/ArrowRight";
import { LoopVideo } from "@/components/landing/LoopVideo";

const MODES = [
  { id: "friends", label: "Friends", text: "Pool money with your friends, vote on each buy, and keep what you own between you." },
  { id: "family", label: "Family", text: "Put money aside as a family and decide together what the club buys, with every holding visible only to members." },
  { id: "office", label: "Office", text: "Start a club with colleagues where every buy needs the club's approval and outsiders see only that the club exists." },
] as const;

const USE_CASES_VIDEO =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260423_183428_ab5e672a-f608-4dcb-b319-f3e040f02e2d.mp4";

export function UseCases() {
  const [active, setActive] = useState<(typeof MODES)[number]["id"]>("friends");
  const mode = MODES.find((m) => m.id === active) ?? MODES[0];
  return (
    <section className="l-section l-py-24" id="ways">
      <div className="l-inner l-grid-2 l-gap-8">
        <div className="usecase-intro">
          <p className="l-eyebrow">Sirri in practice</p>
          <h2 className="l-h2-xl">Ways to club</h2>
          <p className="l-muted-p">Any group that wants to invest together, without showing everyone else what it owns.</p>
          <div className="mode-tabs" role="tablist" aria-label="Kinds of club">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                id={`mode-${m.id}`}
                aria-selected={m.id === active}
                aria-controls="mode-panel"
                className={m.id === active ? "mode-tab active" : "mode-tab"}
                onClick={() => setActive(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <div className="usecase-card">
          <LoopVideo className="l-video" src={USE_CASES_VIDEO} />
          <div className="usecase-content" role="tabpanel" id="mode-panel" aria-labelledby={`mode-${mode.id}`}>
            <h3 className="l-h3">{mode.label}</h3>
            <p className="usecase-text">{mode.text}</p>
            <Link href="/app" className="know-more">
              <span className="know-more-icon">
                <ArrowRight className="icon-4" />
              </span>
              Try it
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
