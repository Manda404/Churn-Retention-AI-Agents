import { useEffect, useRef } from "react";
import { AlertTriangle, Workflow } from "lucide-react";

import type { AgentAnswer } from "@/api";
import { AnswerResult } from "@/components/AnswerResult";
import type { Run } from "@/components/AgentRun";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type Turn = Run & { answer?: AgentAnswer; error?: string };

type Props = {
  turns: Turn[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onAsk: (text: string) => void;
};

/** The conversation thread: each question, what the supervisor understood, then the answer. */
export function Conversation({ turns, selectedId, onSelect, onAsk }: Props) {
  const last = useRef<HTMLLIElement>(null);
  const count = turns.length;
  useEffect(() => {
    last.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [count]);

  return (
    <ol aria-label="Conversation" className="flex flex-col gap-8">
      {turns.map((turn, index) => {
        const resolved = turn.events.find((event) => event.type === "resolved");
        const selected = turn.id === selectedId;
        return (
          <li key={turn.id} ref={index === count - 1 ? last : undefined} className="flex scroll-mt-6 flex-col gap-3">
            <div className="flex flex-col items-end gap-1">
              <p className="max-w-[85%] rounded-[16px_16px_4px_16px] bg-ink px-4 py-[11px] text-base leading-snug text-surface">{turn.question}</p>
              {resolved?.type === "resolved" && (
                <p className="text-sm text-muted">
                  compris : <span className="font-semibold text-ink">{resolved.text}</span>
                </p>
              )}
            </div>

            <div className={cn("rounded-card border bg-surface px-5 py-4", selected ? "border-line-strong" : "border-line")}>
              {turn.answer ? (
                <AnswerResult answer={turn.answer} onAsk={onAsk} />
              ) : turn.error ? (
                <div role="alert" className="flex flex-wrap items-center gap-3 text-warn">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{turn.error}</span>
                  <Button variant="outline" onClick={() => onAsk(turn.question)}>
                    Reposer la question
                  </Button>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-muted" aria-live="polite">
                  <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-flow-call-strong motion-reduce:animate-none" />
                  Les agents travaillent…
                </p>
              )}
              <div className="mt-3 flex justify-end">
                  <Button variant="ghost" aria-pressed={selected} className={cn("min-h-9 text-sm", selected ? "text-ink" : "text-muted")} onClick={() => onSelect(turn.id)}>
                    <Workflow className="h-4 w-4" aria-hidden="true" />
                    {selected ? "Déroulé affiché" : "Voir le déroulé"}
                  </Button>
                </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
