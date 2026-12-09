// What to say when a wallet step throws: a refusal in the wallet reads as "you cancelled",
// anything else is the error's own message.
export function rejectedText(err: unknown, cancelled: string): string {
  const text = err instanceof Error ? err.message : String(err);
  return /user rejected|rejected the request/i.test(text) ? cancelled : text;
}
