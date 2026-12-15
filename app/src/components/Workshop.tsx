import { useEffect, useMemo, useRef, useState } from "react";

import { AgentGraph } from "@/components/AgentGraph";
import { AgentTimeline } from "@/components/AgentTimeline";
import type { Turn } from "@/components/Conversation";
import { Inspector } from "@/components/Inspector";
import { nodeName, SUP, USER } from "@/lib/agents";
import { seconds, view, type RunView, type StreamEvent } from "@/lib/run";
import { cn } from "@/lib/utils";

export type Layout = "panel" | "modal";
export type Focus = { agent: string | null; field?: string; tool?: string; source?: number };

type Props = {
  turn: Turn;
  layout: Layout;
  /** False on small screens: the workshop is always a pop-up there. */
  canDock: boolean;
  onLayout: (layout: Layout) => void;
  onClose: () => void;
  focus: Focus;
  onFocus: (focus: Focus) => void;
};

const KIND: Record<string, { tag: string; tagBg: string; bg: string; chip: string }> = {
  call: { tag: "Appel", tagBg: "bg-flow-call-strong", bg: "bg-flow-call-bg", chip: "bg-flow-call-bg text-flow-call-text" },
  return: { tag: "Réponse", tagBg: "bg-flow-reply", bg: "bg-flow-reply-bg", chip: "bg-flow-reply-bg text-flow-reply" },
  think: { tag: "Réflexion", tagBg: "bg-action", bg: "bg-[#EEF1F8]", chip: "bg-[#EEF1F8] text-action" },
  error: { tag: "Erreur", tagBg: "bg-[#B3261E]", bg: "bg-[#FBE9E7]", chip: "bg-[#FBE9E7] text-[#9B2C22]" },
  cancelled: { tag: "Arrêt", tagBg: "bg-muted", bg: "bg-[#F1ECE3]", chip: "bg-[#ECE5D9] text-[#4A453E]" },
};

const name = (id: string | undefined) => (id === USER ? "Vous" : nodeName(id ?? ""));
const route = (e: StreamEvent) =>
  e.type === "think" ? "Superviseur" : e.type === "cancelled" ? "Vous → Superviseur" : !e.from ? "Superviseur" : `${name(e.from)} → ${name(e.to)}`;
const message = (e: StreamEvent) =>
  e.type === "cancelled" ? "demande arrêtée" : e.type === "return" && e.from === SUP ? "réponse livrée" : (e.message ?? "");

/** The agents' workshop for one question: who did what, live or replayed step by step. */
export function Workshop({ turn, layout, canDock, onLayout, onClose, focus, onFocus }: Props) {
  const [tab, setTab] = useState<"graph" | "time">("graph");
  const [shown, setShown] = useState<number | null>(null); // null: follow the run live
  const replay = useRef<ReturnType<typeof setInterval> | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  const docked = layout === "panel" && canDock;

  const steps = useMemo(() => turn.events.filter((e) => e.type !== "token" && e.type !== "done" && e.type !== "answer"), [turn.events]);
  // Replay positions count the steps a person reads (no answer/done bookkeeping); `view` counts all steps.
  const all = useMemo(() => turn.events.filter((e) => e.type !== "token"), [turn.events]);
  const position = shown === null ? undefined : all.indexOf(steps[shown - 1]) + 1;
  const run = useMemo(() => view(turn.events, position), [turn.events, position]);
  const live = view(turn.events);

  useEffect(() => {
    setShown(null);
    stopReplay();
  }, [turn.id]);
  useEffect(() => {
    if (focus.field) setTab("graph");
    // A field highlight scrolls itself into view inside the inspector.
    if (focus.agent && !focus.field) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById("workshop-inspector")?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    }
  }, [focus]);
  useEffect(() => {
    close.current?.focus();
  }, [docked]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => stopReplay, []);

  function stopReplay() {
    if (replay.current) clearInterval(replay.current);
    replay.current = null;
  }
  function jump(to: number) {
    stopReplay();
    setShown(to >= steps.length ? null : Math.max(1, to));
  }
  function play() {
    stopReplay();
    let step = 1;
    setShown(1);
    replay.current = setInterval(() => {
      step += 1;
      if (step > steps.length) {
        stopReplay();
        setShown(null);
      } else setShown(step);
    }, 900);
  }

  const current = shown ?? steps.length;
  const delegations = steps.filter((e) => e.type === "call" && e.from === SUP).length;
  const summary =
    live.outcome === "running"
      ? `En cours · ${seconds(live.elapsed)}`
      : live.outcome === "stopped"
        ? `Arrêté · ${seconds(live.elapsed)}`
        : [`${delegations} délégation${delegations > 1 ? "s" : ""}`, live.errors ? `${live.errors} erreur${live.errors > 1 ? "s" : ""}` : "", seconds(live.elapsed)]
            .filter(Boolean)
            .join(" · ");
  const bad = live.outcome === "partial" || live.outcome === "failed" || live.errors > 0;

  const body = (
    <>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 border-b border-line px-[22px] py-[18px]">
        <h2 id="workshop-title" className="font-serif text-2xl font-semibold">
          Atelier des agents
        </h2>
        <span className={cn("tnum rounded-full px-2.5 py-[3px] text-[13px]", bad ? "bg-[#FBE9E7] text-[#9B2C22]" : "bg-flow-reply-bg text-flow-reply")}>{summary}</span>
        <span className="basis-full text-sm text-muted">« {turn.question} »</span>
        <Toggle
          label="Vue"
          value={tab}
          onChange={setTab}
          options={[
            ["graph", "Graphe"],
            ["time", "Chronologie"],
          ]}
        />
        {canDock && (
          <Toggle
            label="Affichage du déroulé"
            value={layout}
            onChange={onLayout}
            options={[
              ["panel", "Panneau latéral"],
              ["modal", "Pop-up"],
            ]}
          />
        )}
        <button
          ref={close}
          type="button"
          onClick={onClose}
          aria-label="Fermer le déroulé"
          className="ml-auto flex h-11 w-11 items-center justify-center rounded-item border border-[#D8CFC1] hover:bg-paper-soft"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M2 2l10 10M12 2 2 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="flex min-h-0 flex-wrap">
        <div className={cn("min-w-0 border-line", docked ? "basis-full border-b" : "flex-[999_1_760px] border-r")}>
          <Banner run={run} delegations={summary} />
          {tab === "graph" ? (
            <>
              <AgentGraph run={run} selected={focus.agent} onSelect={(agent) => onFocus({ agent })} />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-[18px] pb-3.5 pt-2.5 text-[13px] text-muted">
                <Lane color="#C9750F">appel</Lane>
                <Lane color="#2F7550">réponse</Lane>
                <Lane color="#B3261E">erreur</Lane>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="h-0.5 w-[22px] bg-flow-trail" />
                  déjà fait
                </span>
                <span>Cliquez sur un agent pour voir ce qu'il a reçu et renvoyé</span>
              </div>
            </>
          ) : (
            <AgentTimeline run={run} events={turn.events} selected={focus.agent} onSelect={(agent) => onFocus({ agent })} />
          )}
        </div>

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-3 bg-paper-soft px-[18px] py-4">
          <div className="flex items-center gap-2">
            <span className="flex-1 text-[13px] text-muted" aria-live="polite">
              {live.outcome === "running" && shown === null
                ? `En direct · étape ${steps.length}`
                : shown === null
                  ? live.outcome === "stopped"
                    ? `Arrêté à l'étape ${steps.length}`
                    : `Terminé · ${steps.length} étapes`
                  : `Étape ${shown} sur ${steps.length}`}
            </span>
            <IconButton label="Étape précédente" onClick={() => jump(current - 1)} disabled={current <= 1} path="M10 3 5 8l5 5" />
            <IconButton label="Étape suivante" onClick={() => jump(current + 1)} disabled={shown === null} path="m6 3 5 5-5 5" />
            <button
              type="button"
              onClick={play}
              disabled={live.outcome === "running"}
              className="h-11 rounded-btn bg-ink px-3 text-sm font-semibold text-surface hover:bg-ink/85 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Rejouer
            </button>
          </div>
          {focus.agent ? (
            <div id="workshop-inspector" className="scroll-mt-4">
              <Inspector run={run} agent={focus.agent} field={focus.field} tool={focus.tool} question={turn.question} onBack={() => onFocus({ agent: null })} />
            </div>
          ) : (
            <Journal steps={steps.slice(0, current)} current={shown === null && live.outcome !== "running" ? -1 : current - 1} />
          )}
        </div>
      </div>
    </>
  );

  if (docked) {
    return (
      <aside aria-labelledby="workshop-title" className="slide-in fixed bottom-0 right-0 top-0 z-20 w-[640px] overflow-y-auto border-l border-line bg-surface shadow-[-10px_0_30px_rgba(31,29,26,.10)]">
        {body}
      </aside>
    );
  }
  return (
    <div className="fixed inset-0 z-30 flex items-start justify-center overflow-y-auto bg-[rgba(31,29,26,.45)] px-3 py-6 sm:px-6 sm:py-12" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="workshop-title"
        className="zoom-in w-full max-w-[1180px] overflow-hidden rounded-[18px] bg-surface shadow-[0_24px_60px_rgba(31,29,26,.25)]"
        onClick={(event) => event.stopPropagation()}
      >
        {body}
      </section>
    </div>
  );
}

function Banner({ run, delegations }: { run: RunView; delegations: string }) {
  const step = run.current;
  const last = run.steps[run.shown - 2];
  const content =
    run.outcome === "stopped"
      ? { ...KIND.cancelled, tag: "Arrêté", route: "Arrêté par vous", msg: last ? `pendant : ${route(last)}` : "" }
      : run.outcome === "failed"
        ? { ...KIND.error, tag: "Échec", route: "Réponse impossible", msg: run.fatal ?? "" }
        : step
          ? { ...(KIND[step.type] ?? KIND.think), route: route(step), msg: `« ${message(step)} »` }
          : {
              ...KIND.return,
              tag: run.outcome === "partial" ? "Partiel" : "Terminé",
              tagBg: run.outcome === "partial" ? "bg-[#B3261E]" : "bg-flow-reply",
              bg: "bg-surface",
              route: run.outcome === "partial" ? "Réponse partielle livrée" : "Réponse livrée",
              msg: delegations,
            };
  return (
    <div className={cn("flex flex-wrap items-center gap-2.5 border-b border-line px-[18px] py-3", content.bg)}>
      <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold text-white", content.tagBg)}>{content.tag}</span>
      <span className="text-[15px] font-semibold">{content.route}</span>
      <span className="min-w-0 text-[15px] text-[#3A3631]">{content.msg}</span>
    </div>
  );
}

function Journal({ steps, current }: { steps: StreamEvent[]; current: number }) {
  const rows = steps.map((step, index) => ({ step, index })).reverse();
  return (
    <div className="flex flex-col gap-3">
      <h3 className="mt-1 text-sm font-semibold text-[#4A453E]">
        Journal <span className="font-normal text-muted">· le plus récent en haut</span>
      </h3>
      <ol className="flex max-h-[520px] flex-col gap-[7px] overflow-y-auto">
        {rows.map(({ step, index }) => {
          const kind = KIND[step.type] ?? KIND.think;
          return (
            <li key={index} className={cn("flex gap-2 rounded-lg px-[9px] py-[7px] text-[13px] leading-snug", index === current && "bg-surface")}>
              <span className="tnum flex-[0_0_52px] whitespace-nowrap font-mono text-xs text-muted">{seconds(step.t)}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold">{route(step)}</span>
                  <span className={cn("rounded-full px-1.5 py-px text-[11px]", kind.chip)}>{kind.tag.toLowerCase()}</span>
                </span>
                <span className="block break-words text-[#4A453E]">{message(step)}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Toggle<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (value: T) => void; options: Array<[T, string]> }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-item bg-[#ECE5D9] p-[3px]">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cn("min-h-[38px] rounded-btn px-3.5 text-sm", value === key && "bg-surface shadow-[0_1px_2px_rgba(31,29,26,.12)]")}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function IconButton({ label, onClick, disabled, path }: { label: string; onClick: () => void; disabled: boolean; path: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-11 w-11 items-center justify-center rounded-btn border border-[#D8CFC1] bg-surface disabled:cursor-not-allowed disabled:opacity-40"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path d={path} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

function Lane({ color, children }: { color: string; children: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className="h-[3px] w-[22px]" style={{ background: `repeating-linear-gradient(to right, ${color} 0 6px, transparent 6px 11px)` }} />
      {children}
    </span>
  );
}
