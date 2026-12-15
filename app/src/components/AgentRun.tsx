import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";

import type { AgentEvent, AgentExchange } from "@/api";
import { AgentGraph, formatMs, nodeName } from "@/components/AgentGraph";
import { AnswerResult } from "@/components/AnswerResult";
import { Button } from "@/components/ui/button";
import { bandFromProbability, fullName, num, str, type Row } from "@/lib/customer";
import { RISK_TEXT, segmentLabel } from "@/lib/labels";
import { cn, formatMoney, formatPercent } from "@/lib/utils";

/** The real run takes ~100 ms; each exchange is replayed for at least this long so the flow can be followed. */
const STEP_MS = 700;
const COORDINATION = new Set(["user", "SupervisorAgent", "RetentionCrewOrchestrator", "keyword_router", "LLMRouter"]);

export type Run = {
  id: number;
  question: string;
  /** Exactly what went to the backend (customer id added, or a rewritten prompt). */
  sent: string;
  events: AgentEvent[];
  /** Known backend limit for a preset question, shown with the answer. */
  limit?: string;
  missingHistory?: boolean;
};

type Props = {
  run: Run;
  customer: Row | null;
  llmError: string | null;
  onBack: () => void;
  onRetry: () => void;
};

const isExchange = (event: AgentEvent): event is AgentExchange => event.type === "call" || event.type === "return";

export function AgentRun({ run, customer, llmError, onBack, onRetry }: Props) {
  const exchanges = run.events.filter(isExchange);
  const terminal = run.events.find((event) => event.type === "answer" || event.type === "error");
  const total = exchanges.length + (terminal ? 1 : 0);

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

  const shown = Math.min(step, exchanges.length);
  const finished = Boolean(terminal) && step >= total;
  const current = !finished && shown >= 1 ? exchanges[shown - 1] : null;
  const realMs = exchanges.find((e) => e.type === "return" && e.from === "SupervisorAgent" && e.to === "user");
  const realLabel = realMs?.type === "return" ? formatMs(realMs.duration_ms) : null;

  const pause = (next: number) => {
    setPlaying(false);
    setStep(Math.max(1, Math.min(total, next)));
  };

  return (
    <>
      <main className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-6 sm:px-7">
        <RunHeader customer={customer} onBack={onBack} />

        <div className="flex max-w-[600px] flex-col items-end gap-1 self-end">
          <p className="rounded-[16px_16px_4px_16px] bg-ink px-4 py-[11px] text-base leading-snug text-surface">{run.question}</p>
          <p className="text-xs text-muted">
            Envoyé au back-end : <span className="font-mono">{run.sent}</span>
          </p>
        </div>

        <section aria-label="Les agents en action" className="overflow-hidden rounded-[16px] border border-line bg-surface">
          <Banner current={current} finished={finished} error={terminal?.type === "error"} realLabel={realLabel} count={exchanges.length} />
          <AgentGraph
            exchanges={exchanges}
            shown={shown}
            finished={finished}
            streaming={!terminal}
            llmError={llmError}
            missingHistory={Boolean(run.missingHistory)}
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 pb-3.5 pt-2.5 text-[13px] text-muted">
            <Legend className="bg-[repeating-linear-gradient(to_right,#C9750F_0_6px,transparent_6px_11px)]">appel</Legend>
            <Legend className="bg-[repeating-linear-gradient(to_right,#2F7550_0_6px,transparent_6px_11px)]">réponse</Legend>
            <Legend className="h-0.5 bg-flow-trail">déjà fait</Legend>
            <span className="ml-auto">
              Rejoué au ralenti{realLabel && ` · durée réelle ${realLabel}`} · un agent à la fois
            </span>
          </div>
        </section>

        <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
          <span className="mr-1">Autres agents du projet, hors de ce graphe :</span>
          {["LLMReasoningAgent", "SQLAgent", "KPIAgent", "DataVisualizationAgent"].map((agent) => (
            <span key={agent} className="rounded-full border border-dashed border-[#CFC5B5] px-2.5 py-1 font-mono text-xs">
              {agent}
            </span>
          ))}
        </p>
      </main>

      <aside
        aria-label="Réponse et échanges"
        className="flex w-full flex-col gap-4 border-line bg-paper-soft px-5 py-5 lg:w-[400px] lg:shrink-0 lg:border-l"
      >
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-[120px] flex-1 text-[13px] text-muted">
            {finished
              ? `Terminé · ${exchanges.length} échanges`
              : step === 0
                ? "Démarrage…"
                : `Échange ${shown} sur ${terminal ? exchanges.length : "…"}`}
          </p>
          <Button variant="outline" aria-label="Étape précédente" className="w-11 px-0 text-ink" onClick={() => pause(step - 1)} disabled={step <= 1}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button variant="outline" aria-label="Étape suivante" className="w-11 px-0 text-ink" onClick={() => pause(step + 1)} disabled={step >= total}>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            variant="dark"
            onClick={() => {
              setStep(0);
              setPlaying(true);
            }}
          >
            {playing ? "En cours…" : "Rejouer"}
          </Button>
        </div>
        <div className="h-[5px] overflow-hidden rounded-full bg-[#ECE5D9]">
          <div
            className="h-full rounded-full bg-flow-call-strong transition-[width] duration-300"
            style={{ width: `${exchanges.length ? Math.round((shown / exchanges.length) * 100) : 0}%` }}
          />
        </div>

        <section aria-live="polite" aria-busy={!finished} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-[18px]">
          <div className="flex items-center gap-2">
            <h2 className="font-serif text-[19px] font-semibold">Réponse</h2>
            <span
              className={cn(
                "ml-auto rounded-full px-2.5 py-0.5 text-xs",
                !finished ? "bg-flow-call-bg text-flow-call-text" : terminal?.type === "error" ? "bg-warn-bg text-warn" : "bg-flow-reply-bg text-flow-reply",
              )}
            >
              {!finished ? "En préparation" : terminal?.type === "error" ? "Erreur" : "Prête"}
            </span>
          </div>

          {!finished && (
            <div className="flex flex-col gap-2.5" aria-hidden="true">
              {["w-[90%]", "w-[74%]", "w-[56%]"].map((width) => (
                <div key={width} className={cn("h-[13px] animate-pulse rounded-md bg-[#ECE5D9] motion-reduce:animate-none", width)} />
              ))}
            </div>
          )}

          {finished && terminal?.type === "error" && (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-item bg-warn-bg px-4 py-3 text-warn">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{terminal.message}</span>
              <Button variant="outline" onClick={onRetry}>Réessayer</Button>
            </div>
          )}

          {finished && terminal?.type === "answer" && (
            <>
              <AnswerResult payload={terminal.payload} />
              {run.limit && (
                <p className="rounded-item border border-[#F0CDB8] bg-[#FBEDE4] px-3 py-2.5 text-sm leading-snug text-[#7A3410]">
                  <span className="font-semibold">Limite actuelle du back-end : </span>
                  {run.limit}
                </p>
              )}
              <p className="text-[13px] text-muted">
                Préparé par {agentCount(exchanges)}
                {realLabel && ` · ${realLabel} réels`}
              </p>
            </>
          )}
        </section>

        <div className="flex min-h-0 flex-col">
          <h3 className="mb-2 text-sm font-semibold text-[#4A453E]">
            Journal des échanges <span className="font-normal text-muted">· le plus récent en haut</span>
          </h3>
          <ol className="flex max-h-[430px] flex-col gap-[7px] overflow-y-auto pr-1">
            {exchanges
              .slice(0, shown)
              .map((event, index) => ({ event, index }))
              .reverse()
              .map(({ event, index }) => (
                <li
                  key={index}
                  className={cn("flex gap-2 rounded-btn px-[9px] py-[7px] text-[13px] leading-snug", current && index === shown - 1 && "bg-surface")}
                >
                  <span className="w-[22px] flex-none font-mono text-xs text-muted">{index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold">{nodeName(event.from)}</span>
                      <span className="text-muted">→</span>
                      <span className="font-semibold">{nodeName(event.to)}</span>
                      <span
                        className={cn(
                          "rounded-full px-1.5 text-[11px]",
                          event.type === "call" ? "bg-flow-call-bg text-flow-call-text" : "bg-flow-reply-bg text-flow-reply",
                        )}
                      >
                        {event.type === "call" ? "appel" : "réponse"}
                      </span>
                    </span>
                    <span className="block text-[#4A453E]">{event.message}</span>
                  </span>
                </li>
              ))}
          </ol>
        </div>
      </aside>
    </>
  );
}

function RunHeader({ customer, onBack }: { customer: Row | null; onBack: () => void }) {
  const p = num(customer, "churn_probability");
  const context = [str(customer, "customer_id"), segmentLabel(str(customer, "customer_segment")), str(customer, "agency_name")].filter(Boolean);

  return (
    <div className="flex flex-wrap items-end gap-x-7 gap-y-3">
      <div className="min-w-[260px] flex-1">
        <Button variant="ghost" className="-ml-3 mb-1 min-h-9" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Retour au dossier
        </Button>
        {customer && (
          <>
            <p className="text-sm text-muted">{context.join(" · ")}</p>
            <h1 className="mt-1 font-serif text-4xl font-normal tracking-[-0.01em]">{fullName(customer)}</h1>
          </>
        )}
      </div>
      {customer && (
        <dl className="flex flex-wrap gap-6">
          <div>
            <dt className="text-[13px] text-muted">Risque de départ</dt>
            <dd className={cn("tnum mt-0.5 font-serif text-[26px]", RISK_TEXT[bandFromProbability(p)])}>{formatPercent(p)}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">Valeur à sauver</dt>
            <dd className="tnum mt-0.5 font-serif text-[26px] text-action">{formatMoney(num(customer, "expected_saved_value"))}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

function Banner({
  current,
  finished,
  error,
  realLabel,
  count,
}: {
  current: AgentExchange | null;
  finished: boolean;
  error: boolean;
  realLabel: string | null;
  count: number;
}) {
  const call = current?.type === "call";
  const tag = current ? (call ? "Appel" : "Réponse") : finished ? (error ? "Erreur" : "Terminé") : "Départ";
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2.5 border-b border-line px-4 py-3",
        current ? (call ? "bg-flow-call-bg" : "bg-flow-reply-bg") : "bg-surface",
      )}
    >
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-xs font-semibold text-white",
          current ? (call ? "bg-flow-call-strong" : "bg-flow-reply") : error ? "bg-warn" : finished ? "bg-flow-reply" : "bg-muted",
        )}
      >
        {tag}
      </span>
      {current ? (
        <>
          <span className="text-[15px] font-semibold">
            {nodeName(current.from)} → {nodeName(current.to)}
          </span>
          <span className="text-[15px] text-[#3A3631]">« {current.message} »</span>
        </>
      ) : (
        <span className="text-[15px] font-semibold">
          {!finished
            ? "La question part vers les agents…"
            : error
              ? "La demande n'a pas abouti"
              : `Réponse livrée${realLabel ? ` en ${realLabel} réels` : ""}, ${count} échanges`}
        </span>
      )}
    </div>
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

function agentCount(exchanges: AgentExchange[]) {
  const agents = new Set(exchanges.filter((e) => e.type === "return" && !COORDINATION.has(e.from)).map((e) => e.from)).size;
  return `${agents} agent${agents > 1 ? "s" : ""}`;
}
