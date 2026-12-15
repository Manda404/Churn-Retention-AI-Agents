import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import type { AgentEvent, AgentStep } from "@/api";
import { AgentGraph, formatMs, nodeName } from "@/components/AgentGraph";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Each live step is replayed for at least this long so the collaboration can be followed. */
const STEP_MS = 600;

export type Run = {
  id: number;
  question: string;
  events: AgentEvent[];
};

const isStep = (event: AgentEvent): event is AgentStep => event.type !== "answer" && event.type !== "error";

/** The agents' workshop for one question: live star graph, replay controls and the exchange log. */
export function AgentRun({ run }: { run: Run }) {
  const steps = run.events.filter(isStep);
  const terminal = run.events.find((event) => event.type === "answer" || event.type === "error");
  const total = steps.length + (terminal ? 1 : 0);

  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    setStep(0);
    setPlaying(true);
  }, [run.id]);

  useEffect(() => {
    if (!playing) return;
    if (step >= total) {
      if (terminal) setPlaying(false);
      return; // otherwise wait for the next streamed event
    }
    const timer = window.setTimeout(() => setStep((s) => s + 1), step === 0 ? 150 : STEP_MS);
    return () => window.clearTimeout(timer);
  }, [playing, step, total, terminal]);

  const shown = Math.min(step, steps.length);
  const finished = Boolean(terminal) && step >= total;
  const current = !finished && shown >= 1 ? steps[shown - 1] : null;
  const supReturn = steps.find((s) => s.type === "return" && s.from === "SupervisorAgent" && s.to === "user");
  const realLabel = supReturn?.type === "return" ? formatMs(supReturn.duration_ms) : null;
  const delegations = steps.filter((s) => s.type === "call" && s.from === "SupervisorAgent").length;

  const pause = (next: number) => {
    setPlaying(false);
    setStep(Math.max(1, Math.min(total, next)));
  };

  const status = !terminal
    ? "En direct"
    : terminal.type === "error"
      ? "Interrompu"
      : `${delegations} délégation${delegations > 1 ? "s" : ""}${realLabel ? ` · ${realLabel}` : ""}`;

  return (
    <section aria-label="Atelier des agents" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-serif text-[22px] font-semibold tracking-[-0.01em]">Atelier des agents</h2>
        <span
          className={cn(
            "rounded-full px-2.5 py-0.5 text-xs",
            !terminal ? "bg-flow-call-bg text-flow-call-text" : terminal.type === "error" ? "bg-warn-bg text-warn" : "bg-flow-reply-bg text-flow-reply",
          )}
        >
          {status}
        </span>
        <p className="w-full truncate text-sm text-muted" title={run.question}>
          « {run.question} »
        </p>
      </div>

      <div className="overflow-hidden rounded-card border border-line bg-surface">
        <Banner current={current} finished={finished} error={terminal?.type === "error"} />
        <AgentGraph steps={steps} shown={shown} finished={finished} streaming={!terminal} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 pb-3 pt-2.5 text-[13px] text-muted">
          <Legend className="bg-[repeating-linear-gradient(to_right,#C9750F_0_6px,transparent_6px_11px)]">appel</Legend>
          <Legend className="bg-[repeating-linear-gradient(to_right,#2F7550_0_6px,transparent_6px_11px)]">réponse</Legend>
          <Legend className="h-0.5 bg-flow-trail">déjà fait</Legend>
          <span className="ml-auto">Rejoué au ralenti, une étape à la fois</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-[120px] flex-1 text-[13px] text-muted">
          {finished ? `Terminé · ${steps.length} étapes` : step === 0 ? "Démarrage…" : `Étape ${shown} sur ${terminal ? steps.length : "…"}`}
        </p>
        <Button variant="outline" aria-label="Étape précédente" className="w-11 px-0 text-ink" onClick={() => pause(step - 1)} disabled={step <= 1}>
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button variant="outline" aria-label="Étape suivante" className="w-11 px-0 text-ink" onClick={() => pause(step + 1)} disabled={step >= total}>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button
          variant="outline"
          className="text-ink"
          disabled={playing}
          onClick={() => {
            setStep(0);
            setPlaying(true);
          }}
        >
          {playing ? "Lecture…" : "Rejouer"}
        </Button>
      </div>

      <div className="flex min-h-0 flex-col">
        <h3 className="mb-2 text-sm font-semibold text-[#4A453E]">
          Journal <span className="font-normal text-muted">· le plus récent en haut</span>
        </h3>
        <ol className="flex max-h-[360px] flex-col gap-[7px] overflow-y-auto pr-1">
          {steps
            .slice(0, shown)
            .map((item, index) => ({ item, index }))
            .reverse()
            .map(({ item, index }) => (
              <li
                key={index}
                className={cn("flex gap-2 rounded-btn px-[9px] py-[7px] text-[13px] leading-snug", current && index === shown - 1 && "bg-surface")}
              >
                <span className="w-[22px] flex-none font-mono text-xs text-muted">{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <LogLine step={item} />
                </span>
              </li>
            ))}
        </ol>
      </div>
    </section>
  );
}

function LogLine({ step }: { step: AgentStep }) {
  if (step.type === "resolved") {
    return (
      <span className="block">
        <span className="font-semibold">Superviseur</span> <span className="text-muted">a compris :</span> {step.text}
      </span>
    );
  }
  if (step.type === "thought") {
    return (
      <span className="block">
        <span className="font-semibold">{nodeName(step.agent)}</span> <span className="text-muted">réfléchit :</span>{" "}
        <span className="italic text-[#4A453E]">« {step.text} »</span>
      </span>
    );
  }
  if (step.type === "tool") {
    return (
      <span className="block">
        <span className="font-semibold">{nodeName(step.agent)}</span> <span className="text-muted">utilise</span>{" "}
        <span className="font-mono text-xs">{step.tool}</span> <span className="text-muted">·</span> {step.summary}{" "}
        <span className="tnum text-muted">· {formatMs(step.duration_ms)}</span>
      </span>
    );
  }
  return (
    <>
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold">{nodeName(step.from)}</span>
        <span className="text-muted">→</span>
        <span className="font-semibold">{nodeName(step.to)}</span>
        <span
          className={cn("rounded-full px-1.5 text-[11px]", step.type === "call" ? "bg-flow-call-bg text-flow-call-text" : "bg-flow-reply-bg text-flow-reply")}
        >
          {step.type === "call" ? "appel" : "réponse"}
        </span>
        {step.type === "return" && <span className="tnum text-xs text-muted">{formatMs(step.duration_ms)}</span>}
      </span>
      <span className="block text-[#4A453E]">{step.message}</span>
    </>
  );
}

function Banner({ current, finished, error }: { current: AgentStep | null; finished: boolean; error: boolean }) {
  const tone = !current
    ? null
    : current.type === "call"
      ? "call"
      : current.type === "return"
        ? "reply"
        : "call";
  const tag = current
    ? { call: "Appel", return: "Réponse", thought: "Réflexion", tool: "Outil", resolved: "Compris" }[current.type]
    : finished
      ? error
        ? "Erreur"
        : "Terminé"
      : "Départ";
  return (
    <div
      className={cn(
        "flex min-h-[52px] flex-wrap items-center gap-2.5 border-b border-line px-4 py-3",
        tone === "call" ? "bg-flow-call-bg" : tone === "reply" ? "bg-flow-reply-bg" : "bg-surface",
      )}
    >
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-xs font-semibold text-white",
          tone === "call" ? "bg-flow-call-strong" : tone === "reply" ? "bg-flow-reply" : error ? "bg-warn" : finished ? "bg-flow-reply" : "bg-muted",
        )}
      >
        {tag}
      </span>
      <span className="min-w-0 flex-1 text-[15px]">
        <BannerText current={current} finished={finished} error={error} />
      </span>
    </div>
  );
}

function BannerText({ current, finished, error }: { current: AgentStep | null; finished: boolean; error: boolean }) {
  if (!current) {
    return <span className="font-semibold">{!finished ? "La question part vers le Superviseur…" : error ? "La demande n'a pas abouti" : "Réponse livrée"}</span>;
  }
  if (current.type === "resolved") return <span>{current.text}</span>;
  if (current.type === "thought") {
    return (
      <>
        <span className="font-semibold">{nodeName(current.agent)}</span> <span className="italic text-[#3A3631]">« {current.text} »</span>
      </>
    );
  }
  if (current.type === "tool") {
    return (
      <>
        <span className="font-semibold">{nodeName(current.agent)}</span> · <span className="font-mono text-sm">{current.tool}</span> · {current.summary}
      </>
    );
  }
  return (
    <>
      <span className="font-semibold">
        {nodeName(current.from)} → {nodeName(current.to)}
      </span>{" "}
      <span className="text-[#3A3631]">« {current.message} »</span>
    </>
  );
}

function Legend({ className, children }: { className: string; children: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className={cn("h-[3px] w-[22px]", className)} />
      {children}
    </span>
  );
}
