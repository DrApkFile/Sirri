"use client";
// Listed clubs as cards: name, theme, the club's own description, public facts, activity badges
// and a Follow button. Holdings always show "Private". Following is kept in this browser only.
import { useEffect, useState } from "react";
import type { ClubRow } from "@/lib/community/listing";
import { loadFollows, saveFollows, toggleFollow, type Follow } from "@/lib/community/follows";
import { JoinButton } from "./JoinButton";

export function ClubCards({ rows, themeName }: { rows: readonly ClubRow[]; themeName: (id: string) => string }) {
  const [follows, setFollows] = useState<Follow[]>([]);
  useEffect(() => setFollows(loadFollows()), []);

  function toggle(c: ClubRow) {
    const next = toggleFollow(loadFollows(), { multisig: c.multisig, name: c.name.slice(0, 40) });
    saveFollows(next);
    setFollows(next);
  }

  return (
    <ul className="listed-cards">
      {rows.map((c) => {
        const following = follows.some((f) => f.multisig === c.multisig);
        return (
          <li key={c.multisig} className="listed-card">
            <div className="listed-card-head">
              <div>
                <strong>{c.name}</strong>
                <span className="muted listed-card-theme">{themeName(c.theme)}</span>
              </div>
              <button className={following ? "btn secondary small" : "btn small"} type="button" aria-pressed={following} onClick={() => toggle(c)}>
                {following ? "Following" : "Follow"}
              </button>
            </div>
            {c.about === "" ? null : <p className="listed-card-about">{c.about}</p>}
            {c.badges.length === 0 ? null : (
              <ul className="badge-row" aria-label="Activity badges">
                {c.badges.map((b) => (
                  <li key={b.id} className="activity-badge" title={b.meaning}>
                    {b.label}
                  </li>
                ))}
              </ul>
            )}
            <dl className="listed-card-facts">
              <div>
                <dt>Members</dt>
                <dd>{c.members}</dd>
              </div>
              <div>
                <dt>Age</dt>
                <dd>{c.age}</dd>
              </div>
              <div>
                <dt>Votes</dt>
                <dd>{c.votes}</dd>
              </div>
              <div>
                <dt>Holdings</dt>
                <dd>{c.holdings}</dd>
              </div>
            </dl>
            <p className="muted listed-card-when">
              <span className="join-tag">{c.open ? "Open to join" : "Invite only"}</span> {c.lastActive === "—" ? "Last active —" : c.lastActive}
            </p>
            {c.open ? <JoinButton multisig={c.multisig} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
