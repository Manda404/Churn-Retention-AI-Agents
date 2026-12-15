import { useEffect, useId, useRef, useState } from "react";
import { History, Plus } from "lucide-react";

import { title, type Chat } from "@/lib/chats";
import { cn } from "@/lib/utils";

const when = (time: number) => new Date(time).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const LOCKED = "Attends la fin de la réponse, ou arrête-la, pour changer de conversation.";

/** The conversations to go back to, most recent first. */
export function ChatList({ chats, currentId, locked, onPick }: { chats: Chat[]; currentId: string; locked: boolean; onPick: (id: string) => void }) {
  return (
    <ul className="flex flex-col gap-1">
      {chats.map((chat) => {
        const current = chat.id === currentId;
        return (
          <li key={chat.id}>
            <button
              type="button"
              onClick={() => onPick(chat.id)}
              disabled={locked && !current}
              aria-current={current ? "true" : undefined}
              title={locked && !current ? LOCKED : undefined}
              className={cn(
                "flex min-h-11 w-full flex-col items-start rounded-item px-3 py-2 text-left hover:bg-paper-soft disabled:cursor-not-allowed disabled:opacity-50",
                current && "bg-paper-soft",
              )}
            >
              <span className="line-clamp-1 text-[15px] font-semibold">{title(chat)}</span>
              <span className="tnum text-[13px] text-muted">
                {when(chat.updatedAt)} · {chat.turns.length} question{chat.turns.length > 1 ? "s" : ""}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** "Nouvelle conversation" and the history, in the header. */
export function ChatMenu({
  chats,
  currentId,
  locked,
  canStart,
  onNew,
  onPick,
}: {
  chats: Chat[];
  currentId: string;
  locked: boolean;
  canStart: boolean;
  onNew: () => void;
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    const onDown = (event: MouseEvent) => box.current && !box.current.contains(event.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const button = "flex min-h-11 items-center gap-2 rounded-btn border border-line-strong bg-surface px-3 text-sm hover:bg-paper-soft disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <div ref={box} className="relative flex flex-wrap items-center gap-2">
      <button type="button" onClick={onNew} disabled={!canStart || locked} title={locked ? LOCKED : undefined} className={button}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        Nouvelle conversation
      </button>
      {chats.length > 0 && (
        <button ref={toggle} type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={panel} className={button}>
          <History className="h-4 w-4" aria-hidden="true" />
          Historique
          <span className="tnum text-muted">{chats.length}</span>
        </button>
      )}
      {open && (
        <div id={panel} className="absolute left-0 top-full z-40 mt-2 max-h-[60vh] w-[340px] overflow-y-auto rounded-card border border-line bg-surface p-2 shadow-[0_12px_30px_rgba(31,29,26,.15)]">
          <p className="px-3 pb-1 pt-1.5 text-[13px] font-semibold text-muted">Conversations récentes</p>
          <ChatList
            chats={chats}
            currentId={currentId}
            locked={locked}
            onPick={(id) => {
              onPick(id);
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
