import { useEffect, useRef } from "react";

import { NODES, nodeName, SUP } from "@/lib/agents";
import { fromMs, seconds, type RunView, type ToolData } from "@/lib/run";
import { cn } from "@/lib/utils";

const FIELDS: Record<string, string> = {
  churn_probability: "Probabilité de départ",
  risk_level: "Niveau de risque",
  churn_risk_band: "Bande de risque",
  price_sensitivity_score: "Sensibilité au prix",
  loyalty_score: "Fidélité",
  service_sensitivity_score: "Sensibilité au service",
  satisfaction_score: "Satisfaction",
  complaints_6m: "Réclamations (6 mois)",
  payment_incidents_6m: "Incidents de paiement (6 mois)",
  customer_id: "Client",
  customer_segment: "Segment",
  region: "Région",
};
const LEVELS: Record<string, string> = { LOW: "faible", MEDIUM: "moyen", HIGH: "élevé" };

type Line = { key: string; label: string; value: string; pct?: number; tool?: string };

/** What a tool returned, as readable lines (with a bar for scores and percentages). */
export function lines(data: ToolData[]): Line[] {
  const out: Line[] = [];
  for (const { tool, output } of data) {
    const start = out.length;
    if (Array.isArray(output)) {
      if (output.every((item) => typeof item === "string")) {
        for (const item of output as string[]) {
          const driver = /^([\w]+):\s*\w+\s*\(([\d.]+)%\)$/.exec(item);
          if (driver) out.push({ key: driver[1], label: `${FIELDS[driver[1]] ?? driver[1]} · poids dans le modèle`, value: `${Number(driver[2]).toLocaleString("fr-FR")} %`, pct: Number(driver[2]) });
          else out.push({ key: "", label: tool, value: item });
        }
      } else {
        out.push({ key: "", label: "Lignes renvoyées", value: String(output.length) });
        for (const row of output.slice(0, 5) as Array<Record<string, unknown>>) {
          const name = [row.first_name, row.last_name].filter(Boolean).join(" ") || String(row.customer_id ?? row.title ?? "");
          const p = row.churn_probability;
          out.push({ key: "churn_probability", label: name, value: typeof p === "number" ? percent(p) : "" });
        }
      }
    } else if (output && typeof output === "object") {
      for (const [key, value] of Object.entries(output as Record<string, unknown>).slice(0, 14)) {
        if (value === null || typeof value === "object") continue;
        out.push({ key, label: FIELDS[key] ?? key, ...format(key, value) });
      }
    } else {
      out.push({ key: "", label: tool, value: String(output) });
    }
    for (const line of out.slice(start)) line.tool = tool;
  }
  return out;
}

const percent = (p: number) => `${(p * 100).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

function format(key: string, value: unknown): { value: string; pct?: number } {
  if (typeof value === "number") {
    if (key.includes("probability")) return { value: percent(value), pct: value * 100 };
    if (key.endsWith("_score") && value >= 0 && value <= 1) return { value: value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }), pct: value * 100 };
    return { value: value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) };
  }
  if (typeof value === "string" && LEVELS[value]) return { value: LEVELS[value] };
  return { value: String(value) };
}

type Props = { run: RunView; agent: string; field?: string; tool?: string; question: string; onBack: () => void };

/** One agent's card: what it got, the tools it used, what it sent back, its attempts and the raw reply. */
export function Inspector({ run, agent, field, tool, question, onBack }: Props) {
  const highlighted = useRef<HTMLDivElement>(null);
  useEffect(() => {
    highlighted.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [agent, field, tool]);

  const meta = NODES[agent];
  const attempts = run.attempts[agent] ?? [];
  const reply = [...attempts].reverse().find((a) => a.end?.type === "return")?.end;
  const last = attempts.at(-1);
  const failed = !reply && !!last?.end;
  const reliability = (run.answer?.reliability ?? []).filter((row) => row.agent === agent && row.status !== "fiable" && row.note);

  const back = (
    <button type="button" onClick={onBack} className="flex min-h-11 items-center gap-1.5 self-start text-sm text-action hover:underline">
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <path d="M9 2 4 7l5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Retour au journal
    </button>
  );
  const head = (
    <div>
      <h3 className="font-serif text-[21px] font-semibold">{meta.name}</h3>
      <p className="mt-1 text-sm leading-snug text-[#4A453E]">{meta.role}</p>
    </div>
  );

  if (agent === SUP) {
    return (
      <div className="flex flex-col gap-3.5">
        {back}
        {head}
        <Facts
          items={[
            ["Statut", run.status],
            ["Durée", run.outcome === "running" ? "—" : `${seconds(run.elapsed)} au total`],
            ["Appelé par", "Vous"],
            ["Appelé à", seconds(0)],
          ]}
        />
        <Box title="Ce qu'il a reçu" tone="call">
          « {question} »
        </Box>
        <Box title="Ce qu'il a fait" tone="reply">
          <Values
            lines={[
              { key: "", label: "Compris", value: run.resolved ?? "pas de référence à résoudre" },
              { key: "", label: "Agents choisis", value: run.called.map(nodeName).join(", ") || "aucun" },
              { key: "", label: "Résultat", value: run.status },
            ]}
          />
        </Box>
      </div>
    );
  }

  if (!attempts.length) {
    return (
      <div className="flex flex-col gap-3.5">
        {back}
        {head}
        <p className="rounded-item border border-dashed border-[#CFC5B5] px-3 py-2.5 text-sm text-[#4A453E]">Pas appelé pour cette question : le superviseur n'en avait pas besoin.</p>
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
          Ses outils : <Tool>{meta.tools}</Tool>
        </p>
      </div>
    );
  }

  const call = (last ?? attempts[0]).call;
  const tools = (reply?.data ?? []).map((d) => d.tool);
  const values = reply ? lines(reply.data ?? []) : [];
  const status = failed ? `Échec · ${last?.end?.code === "timeout" ? "délai dépassé" : last?.end?.message}` : reply ? "A répondu" : run.outcome === "stopped" ? "Interrompu" : "Travaille…";

  return (
    <div className="flex flex-col gap-3.5">
      {back}
      {head}
      <Facts
        items={[
          ["Statut", status],
          ["Durée", reply ? fromMs(reply.duration_ms) : failed ? "aucune réponse" : "—"],
          ["Appelé par", "Superviseur"],
          ["Appelé à", seconds(attempts[0].call.t)],
        ]}
      />
      <Box title="Ce qu'il a reçu" tone="call">
        {call.message}
        {call.params && Object.keys(call.params).length > 0 && (
          <span className="mt-1 block font-mono text-xs text-[#4A453E]">
            {Object.entries(call.params)
              .map(([key, value]) => `${key} = "${value}"`)
              .join(", ")}
          </span>
        )}
      </Box>
      <section>
        <h4 className="mb-1.5 text-[13px] font-semibold text-[#4A453E]">{tools.length > 1 ? "Outils appelés" : "Outil appelé"}</h4>
        <div className="flex flex-wrap gap-2">{(tools.length ? tools : [meta.tools]).map((tool) => <Tool key={tool}>{tool}</Tool>)}</div>
      </section>
      <section>
        <h4 className="mb-1.5 text-[13px] font-semibold text-flow-reply">Ce qu'il a renvoyé</h4>
        {reply ? (
          <div className="rounded-item bg-flow-reply-bg px-3 py-2.5">
            <Values lines={values} field={field} tool={tool} highlighted={highlighted} />
          </div>
        ) : failed ? (
          <p className="rounded-item border border-[#E2A49C] bg-[#FBE9E7] px-3 py-2.5 text-sm text-[#7A1F17]">Aucune réponse exploitable : {status.replace("Échec · ", "")}.</p>
        ) : (
          <p className="rounded-item border border-dashed border-[#CFC5B5] px-3 py-2.5 text-sm text-muted">Pas encore de réponse à cette étape.</p>
        )}
      </section>
      {(attempts.length > 1 || failed) && (
        <section>
          <h4 className="mb-1.5 text-[13px] font-semibold text-[#4A453E]">Tentatives</h4>
          <ol className="flex flex-col gap-1.5">
            {attempts.map((attempt) => {
              const ok = attempt.end?.type === "return";
              return (
                <li key={attempt.call.t} className={cn("flex flex-wrap items-baseline gap-x-2.5 gap-y-1 rounded-lg px-2.5 py-2 text-sm", ok ? "bg-flow-reply-bg" : attempt.end ? "bg-[#FBE9E7]" : "bg-paper")}>
                  <span className="font-semibold">Tentative {attempt.n}</span>
                  <span className={ok ? "text-flow-reply" : "text-[#9B2C22]"}>{ok ? "Réussie" : (attempt.end?.message ?? "en cours")}</span>
                  <span className="tnum ml-auto text-[#4A453E]">{attempt.end ? fromMs(attempt.end.duration_ms) : "—"}</span>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {reliability.map((row) => (
        <p key={row.what} className="rounded-item border border-[#F0CDB8] bg-[#FBEDE4] px-3 py-2.5 text-[13px] leading-snug text-[#7A3410]">
          {row.what} : {row.note}
        </p>
      ))}
      {reply && (
        <details className="text-[13px]">
          <summary className="flex min-h-11 cursor-pointer items-center text-action">Réponse brute (JSON)</summary>
          <pre className="mt-1.5 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-ink p-2.5 font-mono text-xs text-paper">
            {JSON.stringify(reply.data, null, 2).slice(0, 6000)}
          </pre>
        </details>
      )}
    </div>
  );
}

function Facts({ items }: { items: Array<[string, string]> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3.5 gap-y-2.5 rounded-item border border-line bg-surface p-3">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="tnum mt-0.5 text-sm font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Box({ title, tone, children }: { title: string; tone: "call" | "reply"; children: React.ReactNode }) {
  return (
    <section>
      <h4 className={cn("mb-1.5 text-[13px] font-semibold", tone === "call" ? "text-flow-call-text" : "text-flow-reply")}>{title}</h4>
      <div className={cn("rounded-item px-3 py-2.5 text-sm leading-snug", tone === "call" ? "bg-flow-call-bg" : "bg-flow-reply-bg")}>{children}</div>
    </section>
  );
}

function Values({ lines, field, tool, highlighted }: { lines: Line[]; field?: string; tool?: string; highlighted?: React.RefObject<HTMLDivElement> }) {
  let marked = false;
  return (
    <div className="flex flex-col gap-2">
      {lines.map((line, index) => {
        const mark = !!field && line.key === field && (!tool || line.tool === tool) && !marked;
        if (mark) marked = true;
        return (
          <div key={index} ref={mark ? highlighted : undefined}>
            <div className={cn("-mx-1 flex justify-between gap-3 rounded-md px-1 py-0.5 text-sm", mark && "bg-[#FFF0B8]")}>
              <span className="min-w-0">{line.label}</span>
              <span className="tnum shrink-0 font-semibold">{line.value}</span>
            </div>
            {line.pct !== undefined && (
              <div className="mt-1 h-[5px] rounded-[3px] bg-[#C9DCCD]" aria-hidden="true">
                <div className="h-[5px] rounded-[3px] bg-flow-reply" style={{ width: `${Math.min(100, line.pct)}%` }} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Tool({ children }: { children: string }) {
  return <span className="rounded-md bg-[#EEF1F8] px-2 py-[3px] font-mono text-xs text-action">{children}</span>;
}
