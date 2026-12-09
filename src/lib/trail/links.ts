// Trail addresses are mainnet tokens and wallets: their Solscan links never carry the devnet cluster.
export const mainnetAccount = (address: string): string => `https://solscan.io/account/${address}`;
export const mainnetToken = (mint: string): string => `https://solscan.io/token/${mint}`;
export const mainnetTx = (signature: string): string => `https://solscan.io/tx/${signature}`;
/** First 4 and last 4 characters: "Xsoc…DF2W". */
export const shortAddress = (address: string): string => (address.length <= 10 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`);
