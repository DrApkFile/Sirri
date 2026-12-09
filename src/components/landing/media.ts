// Landing media: the owner's own Higgsfield files, linked straight from Higgsfield's CDN (the
// owner's choice, 9 Dec). Each slot also has a local placeholder SVG that shows until the file
// loads (the video's poster, the card's lower background layer).
export interface Slot {
  readonly file: string;
  readonly placeholder: string;
}

const CDN = "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P";

export const LANDING_MEDIA: { readonly hero: Slot; readonly card: Slot; readonly ways: Slot } = {
  hero: { file: `${CDN}/hf_20260423_161253_c72b1869-400f-45ed-ac0c-52f68c2ed5bd.mp4`, placeholder: "/landing/hero.svg" },
  card: {
    file: `https://images.higgs.ai/?default=1&output=webp&url=${encodeURIComponent(`${CDN}/hf_20260423_164207_f243351d-ed59-48ec-83a0-a5e996bdbe3c.png`)}&w=1280&q=85`,
    placeholder: "/landing/card.svg",
  },
  ways: { file: `${CDN}/hf_20260423_183428_ab5e672a-f608-4dcb-b319-f3e040f02e2d.mp4`, placeholder: "/landing/ways.svg" },
};
