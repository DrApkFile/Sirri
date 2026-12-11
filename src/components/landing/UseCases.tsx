"use client";
// "Ways to club" as a bento: the intro and one tile per kind of club on the left (the tiles are
// the tabs and stretch to the video card's height, so there is no empty column), the video card
// with the chosen kind on the right.
import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "@/components/landing/ArrowRight";
import { LoopVideo } from "@/components/landing/LoopVideo";

const MODES = [
  { id: "friends", label: "Friends", text: "Pool money with your friends, vote on each buy, and keep what you own between you." },
  { id: "family", label: "Family", text: "Put money aside as a family and decide together what the club buys, with every holding visible only to members." },
  { id: "office", label: "Office", text: "Start a club with colleagues where every buy needs the club's approval and outsiders see only that the club exists." },
] as const;

export function UseCases({ video, poster }: { video: string; poster: string }) {
  const [active, setActive] = useState<(typeof MODES)[number]["id"]>("friends");
  const mode = MODES.find((m) => m.id === active) ?? MODES[0];
  return (
    <section className="l-section l-py-24" id="ways">
      <div className="l-inner ways-bento">
        <div className="ways-side">
          <div className="bento-tile usecase-intro">
            <p className="l-eyebrow">Sirri in practice</p>
            <h2 className="l-h2-xl">Ways to club</h2>
            <p className="l-muted-p">Any group that wants to invest together, without showing everyone else what it owns.</p>
          </div>
          <div className="ways-tiles" role="tablist" aria-label="Kinds of club">
            {MODES.map((m, i) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                id={`mode-${m.id}`}
                aria-selected={m.id === active}
                aria-controls="mode-panel"
                className={m.id === active ? "ways-tile active" : "ways-tile"}
                onClick={() => setActive(m.id)}
              >
                <span className="ways-tile-n">0{i + 1}</span>
                <span className="ways-tile-label">{m.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="usecase-card">
          <LoopVideo className="l-video" src={video} poster={poster} />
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
