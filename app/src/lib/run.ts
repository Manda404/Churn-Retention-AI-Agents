// One question's run, derived from the events the backend streamed (or the demo replays).
// Pure functions only: the live view, the replay and the demo all read the same events through `view`.

import { SUP, USER, nodeName } from "./agents.ts";

export type Source = { start: number; end: number; agent: string; field: string; tool: string };
export type Reliability = { agent: string; what: string; status: "fiable" | "a_verifier" | "indisponible"; tool: string; note: string };
export type ToolData = { tool: string; output: unknown };

export type StreamEvent = {
  type: "call" | "return" | "error" | "think" | "token" | "answer" | "done" | "cancelled";
  t: number;
  request_id?: string;
  from?: string;
  to?: string;
  message?: string;
  params?: Record<string, string>;
  attempt?: number;
  duration_ms?: number;
  data?: ToolData[];
  code?: string;
  agent?: string;
  topic?: "understanding" | "retry" | "giving_up" | "writing" | "thought";
  retract?: boolean;
  text?: string;
  // answer
  sources?: Source[];
  reliability?: Reliability[];
  partial?: boolean;
  conversation_id?: string;
  attachments?: unknown[];
};

export type Outcome = "running" | "done" | "partial" | "stopped" | "failed";
export type PhaseState = "run" | "ok" | "err" | "halt";
export type Phase = { id: string; label: string; tool: string; state: PhaseState; meta: string; agent: string | null };
export type Attempt = { n: number; call: StreamEvent; end: StreamEvent | null };

export type RunView = {
  /** Every step of the run (events other than tokens), and how many the view reveals. */
  steps: StreamEvent[];
  shown: number;
  /** The step in progress while the run is not over (null once it is). */
  current: StreamEvent | null;
  outcome: Outcome;
  elapsed: number;
  draft: string;
  answer: StreamEvent | null;
  fatal: string | null;
  resolved: string | null;
  phases: Phase[];
  attempts: Record<string, Attempt[]>;
  /** Specialists involved anywhere in the run, in the order they were first called. */
  called: string[];
  replies: number;
  errors: number;
  retries: number;
  status: string;
  counter: string;
};

export const isStep = (event: StreamEvent) => event.type !== "token";
const isAgent = (id: string | undefined): id is string => !!id && id !== SUP && id !== USER;

export function seconds(value: number) {
  return `${value.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}

export const fromMs = (ms: number | undefined) => seconds((ms ?? 0) / 1000);

/** The run as of its `shown`-th step (all of it by default). */
export function view(events: StreamEvent[], shown?: number): RunView {
  const steps = events.filter(isStep);
  const count = Math.max(0, Math.min(shown ?? steps.length, steps.length));
  const cut = count === steps.length ? events.length : events.indexOf(steps[count - 1]) + 1;
  const seen = events.slice(0, count === 0 ? 0 : cut);
  const seenSteps = seen.filter(isStep);

  const answer = seen.find((e) => e.type === "answer") ?? null;
  const fatalEvent = seen.find((e) => e.type === "error" && !e.from);
  const outcome: Outcome = seen.some((e) => e.type === "cancelled")
    ? "stopped"
    : fatalEvent
      ? "failed"
      : answer
        ? answer.partial
          ? "partial"
          : "done"
        : "running";
  const current = outcome === "running" ? (seenSteps.at(-1) ?? null) : null;

  let draft = "";
  for (const event of seen) {
    if (event.type === "token") draft += event.text ?? "";
    if (event.type === "think" && event.retract) draft = "";
  }

  const attempts: Record<string, Attempt[]> = {};
  for (const event of seen) {
    if (event.type === "call" && event.from === SUP && isAgent(event.to)) {
      (attempts[event.to] ??= []).push({ n: event.attempt ?? 1, call: event, end: null });
    }
    if ((event.type === "return" || event.type === "error") && isAgent(event.from)) {
      const open = attempts[event.from]?.find((attempt) => attempt.end === null);
      if (open) open.end = event;
    }
  }
  const called: string[] = [];
  for (const event of steps) if (event.type === "call" && event.from === SUP && isAgent(event.to) && !called.includes(event.to)) called.push(event.to);

  const replies = seen.filter((e) => e.type === "return" && isAgent(e.from)).length;
  const errors = seen.filter((e) => e.type === "error" && isAgent(e.from)).length;
  const retries = seen.filter((e) => e.type === "think" && e.topic === "retry").length;
  const answered = Object.values(attempts).filter((list) => list.some((a) => a.end?.type === "return")).length;
  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  const finished = outcome === "done" || outcome === "partial";
  const counter = finished
    ? [
        outcome === "partial" && answered < Object.keys(attempts).length
          ? `${answered} agent sur ${Object.keys(attempts).length}`
          : plural(Object.keys(attempts).length, "agent"),
        retries ? plural(retries, "relance") : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : [plural(replies, "réponse"), errors ? plural(errors, "erreur") : ""].filter(Boolean).join(" · ");

  return {
    steps,
    shown: count,
    current,
    outcome,
    elapsed: seen.at(-1)?.t ?? 0,
    draft,
    answer,
    fatal: fatalEvent?.message ?? null,
    resolved: seen.find((e) => e.type === "think" && e.topic === "understanding")?.message ?? null,
    phases: phases(seen, outcome),
    attempts,
    called,
    replies,
    errors,
    retries,
    status: statusText(outcome, current, fatalEvent?.message),
    counter,
  };
}

export type CrewMember = { agent: string; meta: string; failed: boolean };

/** Who worked on a finished answer, for its footer: each agent called, with its last attempt's time or error. */
export function crew(run: RunView): CrewMember[] {
  return run.called.map((agent) => {
    const end = run.attempts[agent]?.at(-1)?.end;
    if (end?.type === "error") return { agent, meta: errorLabel(end.code), failed: true };
    return { agent, meta: end?.duration_ms != null ? seconds(end.duration_ms / 1000) : "", failed: false };
  });
}

const errorLabel = (code?: string) =>
  code === "timeout" ? "délai dépassé" : code?.startsWith("api_") ? `erreur ${code.slice(4)}` : code === "network" ? "erreur réseau" : "erreur";

function statusText(outcome: Outcome, current: StreamEvent | null, fatal: string | undefined) {
  if (outcome === "stopped") return "Arrêté par vous";
  if (outcome === "done") return "Terminé";
  if (outcome === "partial") return "Réponse partielle";
  if (outcome === "failed") return fatal ?? "Échec";
  if (!current) return "En attente";
  return describe(current);
}

/** What a step means for the advisor, in one short French line. */
export function describe(event: StreamEvent) {
  const name = nodeName(event.to ?? "");
  const from = nodeName(event.from ?? "");
  if (event.type === "call") {
    if (event.to === SUP) return "Le superviseur reçoit votre question…";
    return (event.attempt ?? 1) > 1 ? `Appel de l'agent ${name}, ${event.attempt}e tentative…` : `Appel de l'agent ${name}…`;
  }
  if (event.type === "return") return event.from === SUP ? "Réponse livrée" : `${from} a répondu`;
  if (event.type === "error") {
    if (!event.from) return event.message ?? "Échec";
    return event.code === "timeout" ? `${from} n'a pas répondu à temps` : `${from} a échoué (${event.message})`;
  }
  if (event.type === "think") {
    if (event.topic === "understanding") return "Le superviseur comprend la question…";
    if (event.topic === "writing") return "Le superviseur rédige la réponse…";
    if (event.topic === "retry") return `Nouvelle tentative dans ${/dans (.+?) \(/.exec(event.message ?? "")?.[1] ?? "un instant"}…`;
    if (event.topic === "giving_up") return `Le superviseur ${event.message ?? "continue"}…`;
    return "Le superviseur réfléchit…";
  }
  if (event.type === "cancelled") return "Arrêté par vous";
  return "Réponse livrée";
}

/** The chips of the progress strip: one per step as it starts (understanding, each agent attempt, writing). */
function phases(seen: StreamEvent[], outcome: Outcome): Phase[] {
  const list: Phase[] = [];
  const started = new Map<string, number>();
  const open = (phase: Phase, t: number) => {
    list.push(phase);
    started.set(phase.id, t);
    return phase;
  };
  const close = (phase: Phase | undefined, t: number, state: PhaseState = "ok", meta?: string) => {
    if (!phase || phase.state !== "run") return;
    phase.state = state;
    phase.meta = meta ?? seconds(t - (started.get(phase.id) ?? t));
  };
  const find = (id: string) => list.find((phase) => phase.id === id);
  let agentCalled = false;

  for (const event of seen) {
    if (event.type === "call" && event.to === SUP) {
      open({ id: "understand", label: "Compréhension", tool: "", state: "run", meta: "", agent: SUP }, event.t);
    } else if (event.type === "call" && event.from === SUP && isAgent(event.to)) {
      agentCalled = true;
      close(find("understand"), event.t);
      const attempt = event.attempt ?? 1;
      const label = attempt > 1 ? `${nodeName(event.to)} · ${attempt}e essai` : nodeName(event.to);
      open({ id: `${event.to}#${attempt}#${event.t}`, label, tool: "", state: "run", meta: "", agent: event.to }, event.t);
    } else if ((event.type === "return" || event.type === "error") && isAgent(event.from)) {
      const phase = [...list].reverse().find((p) => p.agent === event.from && p.state === "run");
      if (phase && event.type === "return") {
        phase.tool = (event.data ?? []).map((d) => d.tool).join(" · ");
        close(phase, event.t, "ok", fromMs(event.duration_ms));
      } else if (phase) {
        close(phase, event.t, "err", event.message);
      }
    } else if (event.type === "think" && event.topic === "writing") {
      close(find("understand"), event.t);
      open({ id: "write", label: "Rédaction", tool: "", state: "run", meta: "", agent: SUP }, event.t);
    } else if (event.type === "think" && event.retract) {
      const index = list.findIndex((phase) => phase.id === "write" && phase.state === "run");
      if (index >= 0) list.splice(index, 1);
      const understanding = find("understand");
      if (understanding && !agentCalled) {
        understanding.state = "run";
        understanding.meta = "";
      }
    } else if (event.type === "return" && event.from === SUP) {
      close(find("understand"), started.get("write") ?? event.t);
      if (!find("write")) open({ id: "write", label: "Rédaction", tool: "", state: "run", meta: "", agent: SUP }, event.t);
      close(find("write"), event.t);
    } else if (event.type === "answer" && event.partial) {
      const writing = find("write");
      if (writing) writing.label = "Réponse partielle";
    }
  }
  if (outcome === "stopped" || outcome === "failed") {
    for (const phase of list) if (phase.state === "run") close(phase, 0, outcome === "stopped" ? "halt" : "err", outcome === "stopped" ? "interrompu" : "échec");
  }
  for (const phase of list) if (phase.state === "run") phase.meta = "en cours…";
  return list;
}

// --- Timeline ("Chronologie") ---------------------------------------------------------------------

export type SegmentKind = "sup" | "wait" | "agent" | "err";
export type Segment = { label: string; from: number; to: number; kind: SegmentKind; running: boolean };
export type TimelineRow = { agent: string; meta: string; segments: Segment[] };
export type Share = { label: string; value: number; pct: number; tone: "agent" | "sup" | "err" | "pause" };
export type Timeline = { now: number; scale: number; tick: number; rows: TimelineRow[]; share: Share[]; summary: string };

/** Who worked when: one row for the supervisor, one per specialist called, and where the time went once it is over. */
export function timeline(run: RunView, events: StreamEvent[]): Timeline {
  const seen = events.filter(isStep).slice(0, run.shown);
  const now = run.elapsed;
  const over = run.outcome !== "running";
  const total = events.filter(isStep).at(-1)?.t ?? now;
  const firstCall = seen.find((e) => e.type === "call" && e.from === SUP)?.t;
  const writing = [...seen].reverse().find((e) => e.type === "think" && e.topic === "writing")?.t;
  const end = seen.find((e) => e.type === "return" && e.from === SUP)?.t;

  const sup: Segment[] = [];
  const thinkEnd = firstCall ?? writing ?? end ?? now;
  sup.push({ label: "Réflexion", from: 0, to: thinkEnd, kind: "sup", running: !over && thinkEnd === now && firstCall === undefined });
  if (firstCall !== undefined) {
    const coordEnd = writing && writing > firstCall ? writing : (end ?? now);
    sup.push({ label: "Coordination", from: firstCall, to: coordEnd, kind: "wait", running: false });
  }
  if (writing !== undefined && (firstCall === undefined || writing > firstCall)) {
    sup.push({ label: "Rédaction", from: writing, to: end ?? now, kind: "sup", running: !over && end === undefined });
  }

  const rows: TimelineRow[] = [{ agent: SUP, meta: over ? `${seconds(total)} au total` : "en cours", segments: sup }];
  const busy: Record<string, number> = {};
  let failedTime = 0;
  for (const agent of run.called) {
    const list = run.attempts[agent] ?? [];
    if (!list.length) continue;
    const segments = list.map((attempt): Segment => {
      const to = attempt.end?.t ?? now;
      const failed = attempt.end?.type === "error";
      return {
        label: failed ? (attempt.end?.message ?? "erreur") : (attempt.end?.data ?? []).map((d) => d.tool).join(" · ") || nodeName(agent),
        from: attempt.call.t,
        to,
        kind: failed ? "err" : "agent",
        running: !attempt.end && !over,
      };
    });
    for (const segment of segments) {
      if (segment.kind === "err") failedTime += segment.to - segment.from;
      busy[agent] = (busy[agent] ?? 0) + (segment.to - segment.from);
    }
    const fails = list.filter((a) => a.end?.type === "error").length;
    const ok = list.some((a) => a.end?.type === "return");
    const meta = ok
      ? list.length > 1
        ? `${list.length} essais · ${seconds(busy[agent])}`
        : seconds(busy[agent])
      : fails
        ? list.some((a) => a.end?.code === "timeout")
          ? "délai dépassé"
          : `${fails} échec${fails > 1 ? "s" : ""}`
        : "en cours";
    rows.push({ agent, meta, segments });
  }

  const pauses = pauseTime(seen);
  const share: Share[] = [];
  if (over && total > 0) {
    for (const agent of Object.keys(busy)) {
      const failed = run.attempts[agent].every((a) => a.end?.type === "error");
      share.push({ label: failed ? `${nodeName(agent)} (sans réponse)` : nodeName(agent), value: busy[agent], pct: 0, tone: failed ? "err" : "agent" });
    }
    if (pauses > 0) share.push({ label: "Attente avant la relance", value: pauses, pct: 0, tone: "pause" });
    const agentsTime = Object.values(busy).reduce((a, b) => a + b, 0);
    share.push({ label: "Superviseur (réflexion + rédaction)", value: Math.max(0, total - agentsTime - pauses), pct: 0, tone: "sup" });
    for (const item of share) item.pct = Math.round((item.value / total) * 100);
    share.sort((a, b) => b.value - a.value);
  }
  const scale = Math.max(1, Math.ceil(Math.max(total, now)));
  return { now, scale, tick: scale > 12 ? 3 : 1, rows, share, summary: summarize(share, total, failedTime) };
}

function pauseTime(seen: StreamEvent[]) {
  let pauses = 0;
  seen.forEach((event, index) => {
    if (event.type !== "think" || event.topic !== "retry") return;
    const next = seen.slice(index + 1).find((e) => e.type === "call");
    if (next) pauses += next.t - event.t;
  });
  return pauses;
}

function summarize(share: Share[], total: number, failedTime: number) {
  const top = share[0];
  if (!top) return "";
  if (top.tone === "err") return `L'attente de ${top.label.replace(" (sans réponse)", "")} occupe ${top.pct} % du temps, sans réponse.`;
  if (failedTime > 0 && top.tone === "agent") return `L'échec puis la relance coûtent ${seconds(failedTime)} sur ${seconds(total)}.`;
  if (top.tone === "agent") return `L'agent ${top.label} prend ${top.pct} % des ${seconds(total)}.`;
  return `Le superviseur prend ${top.pct} % des ${seconds(total)} : il réfléchit et rédige.`;
}
