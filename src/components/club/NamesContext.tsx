"use client";
// Members' display names for one club, shared by its tabs (chat, Members, Votes). Starts from
// this browser's cache; the chat updates it whenever it opens a name message.
import { createContext, useCallback, useContext, type ReactNode } from "react";
import { displayName, type Names } from "@/lib/club/names";

const NamesContext = createContext<Names>(new Map());

export function NamesProvider({ names, children }: { names: Names; children: ReactNode }) {
  return <NamesContext.Provider value={names}>{children}</NamesContext.Provider>;
}

/** `nameOf(address)`: the member's display name or shortened address; "You" for `me` when given. */
export function useNameOf(me?: string): (address: string) => string {
  const names = useContext(NamesContext);
  return useCallback((address: string) => (me !== undefined && address === me ? "You" : displayName(names, address)), [names, me]);
}
