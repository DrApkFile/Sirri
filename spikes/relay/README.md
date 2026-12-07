# Sirri's devnet Gloam relay

Gloam's hosted service (gloam.trade) serves Solana **mainnet only**, so the Gloam SDK
can't be used on devnet against it. This folder runs Gloam's own open-source Solana
endpoints (MIT, github.com/gloamtrade/gloam, `app/src/app/api/solana/{rpc,spr,relay}`)
locally, set to devnet:

- `/api/solana/rpc`: Solana JSON-RPC, forwarded to Helius devnet with your key
- `/api/solana/spr/*`: Privacy Rings indexer and prover (Helius `/v1/spr`)
- `/api/solana/relay`: pays fees for private-account transactions from **our** devnet key,
  after Gloam's own policy checks (`lib/solanaRings/relayPolicy.ts`)

`lib/solanaRings/*.ts` and `routes/*.ts` are Gloam's files, unchanged except import paths.
`shim/` replaces what needs Gloam's infrastructure:
- shared rate counters → in-memory
- Chainalysis screening → skipped (the OFAC list check is kept)
- partner API keys → refused

## Run
```bash
npm run relay:key   # once: makes relay/relayer.json and prints its address
                    # fund that address with ~0.5 devnet SOL (faucet.solana.com)
npm run relay       # starts on http://localhost:8787; leave it running
```
Then, in another terminal, with `GLOAM_BASE_URL=http://localhost:8787` in `.env`:
```bash
npm run t4
```
