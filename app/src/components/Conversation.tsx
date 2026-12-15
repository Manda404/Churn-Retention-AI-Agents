import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

import type { Attachment } from "@/api";
import { Attachments } from "@/components/AnswerResult";
import { agentColor, IssueBox, ReliabilityBox, SourcedText } from "@/components/AnswerSources";
import { Button } from "@/components/ui/button";
import { nodeName } from "@/lib/agents";
import { issue as issueOf } from "@/lib/answer";
import { plainText } from "@/lib/customer";
import { crew, seconds, view, type Phase, type RunView, type StreamEvent } from "@/lib/run";
import { cn } from "@/lib/utils";

export type Turn = { id: number; question: string; events: StreamEvent[]; startedAt: number };

/** What the conversation can ask the page to do. */
export type TurnActions = {
  onAsk: (text: string) => void;
  onStop: (turnId: number) => void;
  onEdit: (text: string) => void;
  /** Open the agents' workshop on this turn, optionally on one agent and one field of what it returned. */
  onOpen: (turnId: number, focus?: { agent: string; field?: string; tool?: string; source?: number }) => void;
};

type Props = TurnActions & {
  turns: Turn[];
  openId: number | null;
  /** The passage picked in the open turn's answer, highlighted while the workshop shows its agent. */
  openSource?: number | null;
  renderAnswer?: (turn: Turn, run: RunView) => ReactNode };

/** The conversation, in one column: each question, then the AI's live progress and its answer. */
export function Conversation({ turns, openId, openSource = null, ...actions }: Props) {
  const last = useRef<HTMLLIElement>(null);
  const count = turns.length;
  useEffect(() => {
    last.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [count]);

  return (
    <ol aria-label="Conversation" className="flex flex-col gap-[18px]">
      {turns.map((turn, index) => (
        <li key={turn.id} ref={index === count - 1 ? last : undefined} className="flex scroll-mt-6 flex-col gap-[18px]">
          <TurnView turn={turn} open={turn.id === openId} selected={turn.id === openId ? openSource : null} {...actions} />
        </li>
      ))}
    </ol>
  );
}

function TurnView({
  turn,
  open,
  selected,
  onAsk,
  onStop,
  onEdit,
  onOpen,
  renderAnswer,
}: TurnActions & { turn: Turn; open: boolean; selected: number | null; renderAnswer?: Props["renderAnswer"] }) {
  const run = useMemo(() => view(turn.events), [turn.events]);
  const running = run.outcome === "running";
  const elapsed = useElapsed(turn.startedAt, running, run.elapsed);
  const writing = run.phases.some((phase) => phase.id === "write");
  const showOpen = () => onOpen(turn.id);
  const answer = run.answer;
  const problem = issueOf(run);

  return (
    <>
      <div className="mt-1.5 flex flex-col items-end gap-1 self-end">
        <p className="max-w-[85%] rounded-[14px_14px_4px_14px] bg-ink px-4 py-[11px] text-base leading-snug text-surface">{turn.question}</p>
        {run.resolved && (
          <p className="text-[13px] text-muted">
            compris : <span className="font-semibold text-ink">{run.resolved}</span>
          </p>
        )}
      </div>

      <div className="flex items-start gap-3.5">
        <Avatar outcome={run.outcome} onClick={showOpen} />
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill run={run} elapsed={elapsed} open={open} onClick={showOpen} />
            {running && <StopButton onClick={() => onStop(turn.id)} />}
            {running && <FollowButton open={open} onClick={showOpen} />}
          </div>
          {/* A finished answer's footer takes the strip's place; a stopped or failed one keeps it to show where it ended. */}
          {!(answer && !running) && <Strip phases={run.phases} />}

          {renderAnswer ? (
            renderAnswer(turn, run)
          ) : (
            <AnswerBox run={run} onAsk={onAsk} footer={answer && !running ? <AnswerFooter run={run} open={open} onOpen={showOpen} /> : undefined}>
              {answer?.text && answer.sources?.length ? (
                <SourcedText
                  text={answer.text}
                  sources={answer.sources}
                  reliability={answer.reliability ?? []}
                  selected={selected}
                  onPick={(source, index) => onOpen(turn.id, { agent: source.agent, field: source.field, tool: source.tool, source: index })}
                />
              ) : undefined}
            </AnswerBox>
          )}
          {answer && <ReliabilityBox rows={answer.reliability ?? []} />}
          {problem && <IssueBox issue={problem} onRetry={() => onAsk(turn.question)} onShow={showOpen} />}

          {run.outcome === "stopped" && (
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-xl border border-[#DDD4C6] bg-[#F1ECE3] px-3.5 py-3">
              <span className="min-w-[240px] flex-1 text-[15px] text-[#3A3631]">{stoppedNote(run, writing)}</span>
              <Button variant="dark" onClick={() => onAsk(turn.question)}>
                Relancer la demande
              </Button>
              <Button variant="outline" onClick={() => onEdit(turn.question)}>
                Modifier la question
              </Button>
            </div>
          )}
          {run.outcome === "failed" && (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E2A49C] bg-[#FBE9E7] px-3.5 py-3 text-[#7A1F17]">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{run.fatal}</span>
              <Button variant="outline" onClick={() => onAsk(turn.question)}>
                Reposer la question
              </Button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** The answer as it is written (live tokens, then the final text), and the data the agents attached. */
export function AnswerBox({ run, onAsk, children, footer }: { run: RunView; onAsk: (text: string) => void; children?: ReactNode; footer?: ReactNode }) {
  const running = run.outcome === "running";
  const text = run.answer?.text ?? run.draft;
  if (!text && running) {
    return (
      <div className="flex flex-col gap-[9px] px-0.5 py-1" aria-hidden="true">
        <div className="skeleton h-3.5 w-[88%]" />
        <div className="skeleton h-3.5 w-[70%]" />
      </div>
    );
  }
  if (!text) return null;
  const attachments = (run.answer?.attachments ?? []) as Attachment[];
  return (
    <div aria-live="polite" aria-busy={running} className="flex flex-col gap-3 rounded-card border border-line bg-surface px-[18px] py-4 text-base leading-[1.55]">
      <p className="whitespace-pre-line">
        {children ?? plainText(text)}
        {running && <span aria-hidden="true" className="caret ml-0.5 inline-block h-[1.05em] w-0.5 translate-y-[3px] bg-ink" />}
      </p>
      {attachments.length > 0 && <Attachments attachments={attachments} onAsk={onAsk} />}
      {footer}
    </div>
  );
}

/** How a finished answer was prepared: the agents that worked on it, and the way into its workshop. */
function AnswerFooter({ run, open, onOpen }: { run: RunView; open: boolean; onOpen: () => void }) {
  const members = crew(run);
  return (
    <div className="-mx-[18px] -mb-4 mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-[18px] py-3">
      <span className="text-[13px] text-muted">Comment cette réponse a été préparée</span>
      <ul aria-label="Agents qui ont travaillé" className="flex flex-1 flex-wrap items-center gap-1.5">
        {members.map(({ agent, meta, failed }) => (
          <li
            key={agent}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border py-[3px] pl-[3px] pr-2.5 text-[13px]",
              failed ? "border-[#E2A49C] bg-[#FBE9E7] text-[#9B2C22]" : "border-line bg-paper",
            )}
          >
            <span
              aria-hidden="true"
              className="flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold text-white"
              style={{ background: failed ? "#B3261E" : agentColor(agent) }}
            >
              {nodeName(agent)[0]}
            </span>
            <span className="font-semibold">{nodeName(agent)}</span>
            {meta && <span className={cn("tnum", !failed && "text-muted")}>{meta}</span>}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onOpen}
        aria-expanded={open}
        className="group inline-flex min-h-11 items-center gap-2 rounded-full border border-action px-3.5 text-sm font-semibold text-action transition-colors hover:bg-action hover:text-white"
      >
        <PanelIcon />
        Voir le déroulé
        <Arrow />
      </button>
    </div>
  );
}

const PanelIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    <path d="M9.5 2.5v11" stroke="currentColor" strokeWidth="1.4" />
  </svg>
);

const Arrow = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
    <path d="M2.5 7h9m-3.5-3.5L11.5 7 8 10.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function stoppedNote(run: RunView, writing: boolean) {
  if (writing) return "Réponse interrompue avant la fin : la rédaction a été coupée.";
  const halted = run.phases.find((phase) => phase.state === "halt" && phase.agent && phase.id !== "understand");
  if (halted?.agent) return `Demande arrêtée pendant le travail de l'agent ${nodeName(halted.agent)} : aucune réponse n'a été rédigée.`;
  return "Demande arrêtée avant la réponse : aucune réponse n'a été rédigée.";
}

/** Seconds since the question, ticking while the agents work; the run's own total once it is over. */
function useElapsed(startedAt: number, running: boolean, total: number) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(timer);
  }, [running]);
  return running ? Math.max(0, (now - startedAt) / 1000) : total;
}

// --- The AI's avatar and status ------------------------------------------------------------------

const SPARK = "M9 1.5c.6 3.6 2.9 5.9 6.5 6.5-3.6.6-5.9 2.9-6.5 6.5C8.4 10.9 6.1 8.6 2.5 8 6.1 7.4 8.4 5.1 9 1.5Z";

function Avatar({ outcome, onClick }: { outcome: RunView["outcome"]; onClick: () => void }) {
  const badge = {
    running: null,
    done: { bg: "bg-flow-reply", label: "terminé", icon: <path d="m1.5 4.7 2 2 4-4.4" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /> },
    partial: { bg: "bg-[#B3261E]", label: "réponse partielle", icon: null },
    failed: { bg: "bg-[#B3261E]", label: "échec", icon: null },
    stopped: { bg: "bg-muted", label: "arrêté", icon: <rect x="1" y="1" width="7" height="7" rx="1" fill="#fff" /> },
  }[outcome];
  return (
    <button type="button" onClick={onClick} aria-label="Voir le déroulé des agents" className="relative h-11 w-11 flex-none rounded-full">
      <span className="absolute inset-1 flex items-center justify-center rounded-full bg-ink">
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path d={SPARK} fill="none" stroke="#FFFDF9" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      </span>
      {outcome === "running" && (
        <svg className="spin absolute inset-0" width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
          <circle cx="22" cy="22" r="20" fill="none" stroke="#E7DCCB" strokeWidth="3" />
          <path d="M22 2a20 20 0 0 1 20 20" fill="none" stroke="#C9750F" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}
      {badge && (
        <span
          className={cn("absolute bottom-0 right-0 flex h-4 w-4 items-center justify-center rounded-full border-2 border-paper text-[11px] font-bold leading-none text-white", badge.bg)}
          title={badge.label}
        >
          {badge.icon ? (
            <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
              {badge.icon}
            </svg>
          ) : (
            "!"
          )}
        </span>
      )}
    </button>
  );
}

function StatusPill({ run, elapsed, open, onClick }: { run: RunView; elapsed: number; open: boolean; onClick: () => void }) {
  const running = run.outcome === "running";
  const errorNow = running && run.current?.type === "error";
  const bad = errorNow || run.outcome === "partial" || run.outcome === "failed";
  const color = run.outcome === "stopped" ? "text-[#4A453E]" : bad ? "text-[#9B2C22]" : running ? "text-flow-call-text" : "text-flow-reply";
  const box =
    run.outcome === "stopped"
      ? "border-[#DDD4C6] bg-[#F1ECE3]"
      : errorNow
        ? "border-[#E2A49C] bg-[#FBE9E7]"
        : running
          ? "border-[#E7DCCB] bg-surface"
          : "border-transparent bg-transparent px-0";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      title="Voir le déroulé des agents"
      className={cn("flex min-h-11 flex-wrap items-center gap-2 rounded-full border py-1.5 pl-3 pr-3.5 text-left text-sm", box)}
    >
      {running && <span aria-hidden="true" className="dot-live h-2 w-2 rounded-full bg-flow-call" />}
      <span className={cn("font-semibold", color)} aria-live="polite">
        {run.status}
      </span>
      <span className="tnum text-muted">
        · {run.counter} · {seconds(elapsed)}
      </span>
    </button>
  );
}

function FollowButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className="group flex min-h-11 items-center gap-2 rounded-full border border-action px-3.5 text-sm font-semibold text-action transition-colors hover:bg-action hover:text-white"
    >
      <span aria-hidden="true" className="dot-live h-2 w-2 rounded-full bg-flow-call" />
      Suivre les agents en direct
      <Arrow />
    </button>
  );
}

function StopButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-11 items-center gap-[7px] rounded-full border border-line-strong bg-transparent px-3.5 text-sm hover:bg-surface"
    >
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <rect x="2" y="2" width="8" height="8" rx="1.5" fill="currentColor" />
      </svg>
      Arrêter
    </button>
  );
}

// --- The progress strip --------------------------------------------------------------------------

const CHIP: Record<Phase["state"], { box: string; meta: string; link: string }> = {
  run: { box: "border-[#E7C79A] bg-flow-call-bg", meta: "text-flow-call-text", link: "dash-call dash-flow" },
  ok: { box: "border-[#C9DCCD] bg-surface", meta: "text-flow-reply", link: "bg-flow-trail" },
  err: { box: "border-[#E2A49C] bg-[#FBE9E7]", meta: "text-[#9B2C22]", link: "bg-[#E2A49C]" },
  halt: { box: "border-[#CFC5B5] bg-[#F1ECE3]", meta: "text-[#4A453E]", link: "bg-[#CFC5B5]" },
};

function Strip({ phases }: { phases: Phase[] }) {
  if (!phases.length) return null;
  return (
    <ul aria-label="Étapes des agents" className="flex flex-wrap items-center gap-y-2">
      {phases.map((phase, index) => {
        const look = CHIP[phase.state];
        return (
          <li key={phase.id} className="chip-in inline-flex items-center">
            {index > 0 && <span aria-hidden="true" className={cn("mx-[3px] h-0.5 w-[22px]", look.link)} />}
            <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[13px]", look.box)}>
              <ChipIcon state={phase.state} />
              <span className="font-semibold">{phase.label}</span>
              {phase.tool && <span className="font-mono text-[11px] text-muted">{phase.tool}</span>}
              <span className={cn("tnum", look.meta)}>{phase.meta}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ChipIcon({ state }: { state: Phase["state"] }) {
  if (state === "run") {
    return (
      <svg className="spin" width="12" height="12" viewBox="0 0 12 12" aria-label="en cours">
        <circle cx="6" cy="6" r="4.5" fill="none" stroke="#E7DCCB" strokeWidth="2" />
        <path d="M6 1.5a4.5 4.5 0 0 1 4.5 4.5" fill="none" stroke="#C9750F" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (state === "ok") {
    return (
      <svg width="12" height="12" viewBox="0 0 12 12" aria-label="terminé">
        <circle cx="6" cy="6" r="6" fill="#2F7550" />
        <path d="m3.3 6.2 1.8 1.8 3.6-3.9" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (state === "err") {
    return (
      <span aria-label="erreur" className="inline-flex h-3 w-3 items-center justify-center rounded-full bg-[#B3261E] text-[9px] font-bold leading-none text-white">
        !
      </span>
    );
  }
  return (
    <span aria-label="interrompu" className="inline-flex h-3 w-3 items-center justify-center rounded-full bg-[#8C8377]">
      <svg width="6" height="6" viewBox="0 0 6 6" aria-hidden="true">
        <rect width="6" height="6" rx="1" fill="#fff" />
      </svg>
    </span>
  );
}
