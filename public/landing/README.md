# Landing media

The landing page links the owner's own Higgsfield files straight from Higgsfield's CDN
(`src/components/landing/media.ts`, the owner's choice). The SVGs here are local placeholders that
show until each file loads: `hero.svg` (hero video's poster), `card.svg` (under the card image),
`ways.svg` ("Ways to club" video's poster). To change a file, change its link in `media.ts`.

The three bento tile images are stored here, not linked (set in `landing.css`): `vote.jpg` ("Vote together"),
`prices.jpg` ("Fair prices") and `exposure.jpg` (the wallet check). They were generated on Higgsfield
(Nano Banana 2, 11 Dec) in the same lavender 3D style as the CDN files, then saved as JPEG.
