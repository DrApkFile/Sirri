import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Solana SDKs with Node-only internals stay out of the server bundle.
  serverExternalPackages: ["@heliuslabs/spr", "@sqds/multisig"],
  poweredByHeader: false,
  turbopack: {
    // @lightprotocol/hasher.rs (used by @heliuslabs/spr) has a dead fallback
    // `new URL("<name>.wasm", import.meta.url)` that points at a file not next to it.
    // The "fat" build always passes the wasm inline, but Turbopack still resolves the
    // fallback at build time, so point it at the real files.
    resolveAlias: {
      "light_wasm_hasher_bg.wasm": "./node_modules/@lightprotocol/hasher.rs/dist/light_wasm_hasher_bg.wasm",
      "hasher_wasm_simd_bg.wasm": "./node_modules/@lightprotocol/hasher.rs/dist/hasher_wasm_simd_bg.wasm",
    },
  },
};

export default nextConfig;
