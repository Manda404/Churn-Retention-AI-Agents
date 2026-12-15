// The advisor's conversations, kept in the browser so they can go back to an earlier one.
import type { Turn } from "../components/Conversation.tsx";
import type { StreamEvent } from "./run.ts";

/** One conversation: its questions and the id the API keeps its context under. */
export type Chat = { id: string; turns: Turn[]; conversationId: string | null; updatedAt: number };

export const MAX_CHATS = 20;
export const CHATS_KEY = "conversations";

/** The last event of a finished question. */
export const isEnd = (event: StreamEvent) => event.type === "answer" || event.type === "cancelled" || (event.type === "error" && !event.from);

export const title = (chat: Chat) => chat.turns[0]?.question ?? "Nouvelle conversation";

// shortcut: localStorage only (this browser, about 5 MB), move to the API's Postgres to share history across devices.
export function store(chats: Chat[]): string {
  const kept = chats.filter((chat) => chat.turns.length).sort((a, b) => b.updatedAt - a.updatedAt);
  return JSON.stringify(kept.slice(0, MAX_CHATS));
}

/** Conversations from storage; a question cut off by a reload ends as stopped. */
export function restore(raw: string | null): Chat[] {
  let chats: Chat[];
  try {
    chats = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(chats)) return [];
  return chats.map((chat) => ({
    ...chat,
    turns: chat.turns.map((turn) => {
      const last = turn.events[turn.events.length - 1];
      if (turn.events.some(isEnd)) return turn;
      return { ...turn, events: [...turn.events, { type: "cancelled", t: last?.t ?? 0 }] };
    }),
  }));
}
