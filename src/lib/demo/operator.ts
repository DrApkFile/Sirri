// Demo clubs (`npm run seed:demo`) are run by the Sirri team: its operator wallet (below) creates
// each one and stays a member. A club is labelled a demo club only when the multisig's members on
// chain include this address, so the label can't be claimed by name or by a server flag. The
// secret key lives outside the repo (~/.sirri-demo-wallets/operator.json).
export const DEMO_OPERATOR = "5KwwxCwdBdPj6UsgidCwVZTTUApZ2qpDNDqb9yNyG6up";

export const DEMO_LABEL = "Demo club, run by the Sirri team";

export const isDemoClub = (members: readonly string[]): boolean => members.includes(DEMO_OPERATOR);
