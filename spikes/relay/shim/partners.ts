// Gloam partner API keys count relayed sends to a partner account. Sirri's relay has no
// partner accounts: a request that sends an Authorization header is refused, so nothing
// is ever silently counted (or not) somewhere it shouldn't be.
export type Partner = { id: string };

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

export async function authApiKey(_req: Request): Promise<{ key: { id: string }; partner: Partner }> {
  throw new ApiError(400, "no_partner_keys", "This relay doesn't take Gloam partner keys. Send without an Authorization header.");
}

export function requireKeyEnv(..._args: unknown[]): void {}
