// node --test src/lib/chats.test.ts — the conversations kept in the browser.
import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_CHATS, restore, store, title, type Chat } from "./chats.ts";

const chat = (id: string, questions: string[], ended = true): Chat => ({
  id,
  conversationId: `c-${id}`,
  updatedAt: Number(id),
  turns: questions.map((question, i) => ({
    id: i,
    question,
    startedAt: 0,
    events: ended ? [{ type: "answer", t: 1, text: "ok" }, { type: "done", t: 1 }] : [{ type: "call", t: 0.5 }],
  })),
});

test("a stored conversation comes back as it was", () => {
  const chats = [chat("2", ["Combien de clients ?", "Et à risque ?"])];
  assert.deepEqual(restore(store(chats)), chats);
  assert.equal(title(chats[0]), "Combien de clients ?");
});

test("empty conversations are not kept, and only the most recent ones are", () => {
  const many = Array.from({ length: MAX_CHATS + 5 }, (_, i) => chat(String(i + 1), ["q"]));
  const kept = restore(store([chat("999", []), ...many]));
  assert.equal(kept.length, MAX_CHATS);
  assert.equal(kept[0].id, String(MAX_CHATS + 5));
});

test("a question cut off by a reload ends as stopped", () => {
  const [back] = restore(store([chat("1", ["q"], false)]));
  assert.equal(back.turns[0].events.at(-1)?.type, "cancelled");
});

test("unreadable storage gives no conversation", () => {
  assert.deepEqual(restore("{oops"), []);
  assert.deepEqual(restore(null), []);
});
