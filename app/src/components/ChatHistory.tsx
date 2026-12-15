import { useEffect, useId, useRef, useState } from "react";
import { History, Plus, Trash2 } from "lucide-react";

import { title, type Chat } from "@/lib/chats";
import { cn } from "@/lib/utils";

const when = (time: number) => new Date(time).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const LOCKED = "Attends la fin de la réponse, ou arrête-la, pour changer de conversation.";

type ListProps = { chats: Chat[]; currentId: string; locked: boolean; onPick: (id: string) => void; onDelete: (id: string) => void };

/** The conversations to go back to, most recent first; each can be deleted after a confirmation. */
export function ChatList({ chats, currentId, locked, onPick, onDelete }: ListProps) {
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <ul className="flex flex-col gap-1">
      {chats.map((chat) => {
        const current = chat.id === currentId;
        if (confirming === chat.id) {
          return (
            <li key={chat.id} role="alert" className="flex flex-wrap items-center gap-2 rounded-item border border-[#E2A49C] bg-[#FBE9E7] px-3 py-2">
              <span className="min-w-0 flex-1 text-[15px] text-[#7A1F17]">
                Supprimer « <span className="font-semibold">{title(chat)}</span> » ? Cette action est définitive.
              </span>
              <button
                type="button"
                onClick={() => {
                  setConfirming(null);
                  onDelete(chat.id);
                }}
                className="min-h-11 rounded-btn bg-[#B3261E] px-3.5 text-sm font-semibold text-white hover:bg-[#8F1E18]"
              >
                Oui, supprimer
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => setConfirming(null)}
                className="min-h-11 rounded-btn border border-line-strong bg-surface px-3.5 text-sm hover:bg-paper-soft"
              >
                Annuler
              </button>
            </li>
          );
        }
        // The conversation the agents are answering in cannot be deleted until they finish or are stopped.
        const busy = locked && current;
        return (
          <li key={chat.id} className={cn("group flex items-center rounded-item hover:bg-paper-soft", current && "bg-paper-soft")}>
            <button
              type="button"
              onClick={() => onPick(chat.id)}
              disabled={locked && !current}
              aria-current={current ? "true" : undefined}
              title={locked && !current ? LOCKED : undefined}
              className="flex min-h-11 min-w-0 flex-1 flex-col items-start px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="line-clamp-1 text-[15px] font-semibold">{title(chat)}</span>
              <span className="tnum text-[13px] text-muted">
                {when(chat.updatedAt)} · {chat.turns.length} question{chat.turns.length > 1 ? "s" : ""}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setConfirming(chat.id)}
              disabled={busy}
              aria-label={`Supprimer la conversation « ${title(chat)} »`}
              title={busy ? "Attends la fin de la réponse, ou arrête-la, pour supprimer cette conversation." : "Supprimer"}
              className="mr-1 flex h-11 w-11 flex-none items-center justify-center rounded-btn text-muted hover:bg-[#FBE9E7] hover:text-[#B3261E] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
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
  onDelete,
}: {
  chats: Chat[];
  currentId: string;
  locked: boolean;
  canStart: boolean;
  onNew: () => void;
  onPick: (id: string) => void;
  onDelete: (id: string) => void;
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
            onDelete={onDelete}
          />
        </div>
      )}
    </div>
  );
}
