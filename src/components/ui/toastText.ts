// Toast text is one short line, never a paragraph: longer reasons are cut (the card that caused
// the toast keeps the full text). Pure.
export const TOAST_MAX_CHARS = 140;

export function shortReason(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length <= TOAST_MAX_CHARS ? oneLine : `${oneLine.slice(0, TOAST_MAX_CHARS - 1)}…`;
}
