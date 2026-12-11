// "Built with": the services Sirri actually runs on, each a distinct wordmark made from the two
// bundled faces (weight, case and spacing vary), so every phone shows the same thing. The marquee
// wordmarks are the one place heavier weights are allowed. The list renders
// twice so the track loops; the copy is hidden from screen readers.
import type { CSSProperties } from "react";

const BUILT_WITH: readonly { name: string; style: CSSProperties }[] = [
  { name: "CoinGecko", style: { fontFamily: "var(--font)", fontWeight: 700, letterSpacing: "-0.02em", fontSize: 15 } },
  { name: "Solana", style: { fontFamily: "var(--font)", fontWeight: 800, letterSpacing: "0.08em", fontSize: 13, textTransform: "uppercase" } },
  { name: "Helius Privacy Rings", style: { fontFamily: "var(--font)", fontWeight: 500, letterSpacing: "0.01em", fontSize: 15, fontStyle: "italic" } },
  { name: "Squads", style: { fontFamily: "var(--font-mono)", fontWeight: 700, letterSpacing: "0.12em", fontSize: 13, textTransform: "uppercase" } },
  { name: "Gloam", style: { fontFamily: "var(--font)", fontWeight: 300, letterSpacing: "-0.01em", fontSize: 16 } },
];

export function BuiltWithMarquee({ variant }: { variant: "hero" | "row" }) {
  const item = variant === "hero" ? "marquee-item" : "marquee-item marquee-item-row";
  return (
    <div className={variant === "hero" ? "marquee marquee-hero" : "marquee"}>
      <p className="sr-only">Built with {BUILT_WITH.map((b) => b.name).join(", ")}.</p>
      <div className={variant === "hero" ? "marquee-track" : "marquee-track backers-track"} aria-hidden="true">
        {[...BUILT_WITH, ...BUILT_WITH].map((b, i) => (
          <span key={`${b.name}-${i}`} className={item} style={b.style}>
            {b.name}
          </span>
        ))}
      </div>
    </div>
  );
}
