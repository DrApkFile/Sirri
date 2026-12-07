// Partner attribution is never reached (shim/partners refuses partner keys), but the relay
// route still imports these names.
export function solanaKeyEnv(): "test" | "live" {
  return "test";
}
export function solanaRpc(url: string): { url: string } {
  return { url };
}
export async function attributeRelayedSolana(..._args: unknown[]): Promise<{ recorded: boolean; reason?: string }> {
  return { recorded: false, reason: "no partner accounts on this relay" };
}
