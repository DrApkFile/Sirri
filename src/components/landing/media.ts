// Landing media: local files only, never hotlinked. A slot uses the owner's file when it is in
// public/landing at build time, and its placeholder SVG otherwise (public/landing/README.md).
import "server-only";
import { existsSync } from "node:fs";
import { join } from "node:path";

export interface Slot {
  /** The owner's file, if present. */
  readonly file: string | undefined;
  readonly placeholder: string;
}

const slot = (file: string, placeholder: string): Slot => ({
  file: existsSync(join(process.cwd(), "public", "landing", file)) ? `/landing/${file}` : undefined,
  placeholder: `/landing/${placeholder}`,
});

export function landingMedia(): { readonly hero: Slot; readonly card: Slot; readonly ways: Slot } {
  return { hero: slot("hero.mp4", "hero.svg"), card: slot("card.webp", "card.svg"), ways: slot("ways.mp4", "ways.svg") };
}
