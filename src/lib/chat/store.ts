// The chat's server store: per club, the newest messages as {id, sender, time, nonce,
// ciphertext}. No plaintext and no key ever reach it (D11). Neon (D9), one row per club.
import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { serverState } from "@/lib/store/persist";
import { StoredMessage, type SealedMessage } from "@/lib/club/chat";

/** Messages kept per club; older ones drop off. */
export const CHAT_KEEP = 300;
/** Newest messages returned per read. */
export const CHAT_PAGE = 100;

const ChatState = z.object({ next: z.number().int().min(1), messages: z.array(StoredMessage) });
type ChatState = z.infer<typeof ChatState>;

/** Store names are lower-case and short: a club's row is named by a hash of its address. */
const rowName = (multisig: string): string => `chat-${createHash("sha256").update(multisig).digest("hex").slice(0, 32)}`;
const state = (multisig: string) => serverState<ChatState>(rowName(multisig), ChatState, () => ({ next: 1, messages: [] }));

export const chatStore = {
  /** Messages with id > after (the newest CHAT_PAGE), and the newest id (0 if none). */
  async read(multisig: string, after: number): Promise<{ messages: StoredMessage[]; lastId: number }> {
    const s = await (await state(multisig)).read();
    return { messages: s.messages.filter((m) => m.id > after).slice(-CHAT_PAGE), lastId: s.next - 1 };
  },
  async append(multisig: string, sender: string, atSec: number, sealed: SealedMessage): Promise<StoredMessage> {
    return (await state(multisig)).transact((s) => {
      const message: StoredMessage = { id: s.next, sender, atSec, iv: sealed.iv, ct: sealed.ct };
      s.next += 1;
      s.messages = [...s.messages, message].slice(-CHAT_KEEP);
      return { result: message, write: true };
    });
  },
};
