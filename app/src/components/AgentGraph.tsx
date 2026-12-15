import { useLayoutEffect, useRef, useState } from "react";

import type { AgentExchange, AgentStep } from "@/api";
import { cn } from "@/lib/utils";

type NodeMeta = { name: string; role: string; tools: string; x: number; y: number; w: number; h: number; hub?: boolean };

// Star layout on a 700 × 600 canvas: you on top, the supervisor in the centre, the eight specialists on a ring
// (clockwise from top right). Keys are the backend node ids.
export const NODES: Record<string, NodeMeta> = {
  user: { name: "Vous", role: "", tools: "", x: 350, y: 26, w: 96, h: 34 },
  SupervisorAgent: { name: "Superviseur", role: "Comprend la question, répartit le travail, rédige la réponse.", tools: "note_understanding · ask_*", x: 350, y: 320, w: 200, h: 66, hub: true },
  DataAgent: { name: "Données", role: "Classe et retrouve les clients.", tools: "top_at_risk · top_priority · find_customers", x: 448, y: 108, w: 168, h: 64 },
  ProfileAgent: { name: "Profil", role: "Lit la fiche d'un client.", tools: "get_profile", x: 586, y: 232, w: 168, h: 64 },
  PredictionAgent: { name: "Prédiction", role: "Donne le score de churn.", tools: "get_churn_score", x: 586, y: 408, w: 168, h: 64 },
  ExplanationAgent: { name: "Explication", role: "Explique un risque de départ.", tools: "global_drivers · customer_signals", x: 448, y: 532, w: 168, h: 64 },
  StrategyAgent: { name: "Stratégie", role: "Cherche les stratégies documentées.", tools: "search_strategies", x: 252, y: 532, w: 168, h: 64 },
  AdvisorAgent: { name: "Conseil", role: "Propose l'offre, le canal et le budget.", tools: "get_recommendation", x: 114, y: 408, w: 168, h: 64 },
  EmailAgent: { name: "Email", role: "Rédige un brouillon à valider.", tools: "get_recommendation · save_draft", x: 114, y: 232, w: 168, h: 64 },
  IndicatorsAgent: { name: "Indicateurs", role: "Calcule les KPI et les graphiques.", tools: "kpi · chart", x: 252, y: 108, w: 168, h: 64 },
};

export const SPECIALISTS = Object.keys(NODES).filter((id) => id !== "user" && id !== "SupervisorAgent");

const WIDTH = 700;
const HEIGHT = 600;
/** Below this the labels get too small to read: the canvas scrolls sideways instead. */
const MIN_SCALE = 0.8;
const SUP = "SupervisorAgent";
// [caller, callee]: the call lane runs caller → callee, the reply lane the other way.
const LINKS: Array<[string, string]> = [["user", SUP], ...SPECIALISTS.map((id): [string, string] => [SUP, id])];

export const nodeName = (id: string) => NODES[id]?.name ?? id;

export function formatMs(ms: number) {
  if (ms < 1) return "< 1 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} s`;
}

type Tone = "work" | "reply" | "send" | "receive" | "done" | "coord" | "wait" | "off";

const TONE: Record<Tone, { box: string; dot: string; text: string }> = {
  work: { box: "border-[1.5px] border-flow-call-strong bg-flow-call-bg halo-call", dot: "bg-flow-call-strong dot-live", text: "text-flow-call-text" },
  reply: { box: "border-[1.5px] border-flow-reply bg-flow-reply-bg halo-reply", dot: "bg-flow-reply dot-live", text: "text-flow-reply" },
  send: { box: "border-[1.5px] border-flow-call-strong bg-surface", dot: "bg-flow-call-strong", text: "text-flow-call-text" },
  receive: { box: "border-[1.5px] border-flow-reply bg-surface", dot: "bg-flow-reply", text: "text-flow-reply" },
  done: { box: "border border-[#C9DCCD] bg-surface", dot: "bg-ok", text: "text-flow-reply" },
  coord: { box: "border border-[#B9C3DA] bg-surface", dot: "bg-action", text: "text-action" },
  wait: { box: "border border-dashed border-[#CFC5B5] bg-paper-soft", dot: "border-[1.5px] border-[#A79C8B]", text: "text-muted" },
  off: { box: "border border-dashed border-[#DDD4C6] bg-paper-soft opacity-60", dot: "border-[1.5px] border-line-strong", text: "text-muted" },
};

type Props = {
  /** Every live step received so far (exchanges, thoughts, tool uses), in order. */
  steps: AgentStep[];
  /** How many of them the replay has revealed. */
  shown: number;
  finished: boolean;
  streaming: boolean;
};

const isExchange = (step: AgentStep): step is AgentExchange => step.type === "call" || step.type === "return";

export function AgentGraph({ steps, shown, finished, streaming }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.max(MIN_SCALE, Math.min(1, entry.contentRect.width / WIDTH))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const step = !finished && shown >= 1 ? steps[shown - 1] : null;
  const current = step && isExchange(step) ? step : null;
  const past = steps.slice(0, step ? shown - 1 : shown).filter(isExchange);
  const exchanges = steps.filter(isExchange);
  const inRun = new Set(exchanges.flatMap((e) => [e.from, e.to]));
  const reached = new Set(steps.slice(0, shown).filter(isExchange).flatMap((e) => [e.from, e.to]));
  const same = (e: AgentExchange, from: string, to: string) => e.from === from && e.to === to;

  function nodeState(id: string, meta: NodeMeta): [Tone, string] {
    if (!inRun.has(id)) return streaming ? ["wait", "En attente"] : ["off", "Pas appelé"];
    if (!reached.has(id)) return ["wait", "En attente"];
    if (step?.type === "thought" && step.agent === id) return ["work", "Réfléchit…"];
    if (step?.type === "tool" && step.agent === id) return ["work", `Utilise ${step.tool}`];
    if (step?.type === "resolved" && id === SUP) return ["work", "A compris la question"];
    if (current) {
      if (current.type === "call" && current.to === id) return ["work", meta.hub ? "Reçoit la question" : "Travaille…"];
      if (current.type === "return" && current.from === id) return ["reply", meta.hub ? "Rend la réponse" : "Renvoie sa réponse"];
      if (current.type === "call" && current.from === id) return ["send", "Délègue…"];
      if (current.type === "return" && current.to === id) return ["receive", "Reçoit la réponse"];
    }
    const answered = past.find((e) => e.type === "return" && e.from === id);
    const took = answered?.type === "return" ? ` · ${formatMs(answered.duration_ms)}` : "";
    if (meta.hub) {
      if (finished) return ["done", `Terminé${took}`];
      return past.some((e) => e.from === id || e.to === id) ? ["coord", "Coordonne"] : ["wait", "En attente"];
    }
    return answered ? ["done", `A répondu${took}`] : ["work", "Travaille…"];
  }

  const lanes: Array<{ key: string; x1: number; y1: number; x2: number; y2: number; className: string; dash?: string; marker?: string }> = [];
  for (const [a, b] of LINKS) {
    const used = exchanges.some((e) => same(e, a, b) || same(e, b, a));
    const A = NODES[a];
    const B = NODES[b];
    const len = Math.hypot(B.x - A.x, B.y - A.y);
    const ux = (B.x - A.x) / len;
    const uy = (B.y - A.y) / len;
    const pa = edgeAt(A, B);
    const pb = edgeAt(B, A);
    const start = { x: pa.x + ux * 4, y: pa.y + uy * 4 };
    const end = { x: pb.x - ux * 4, y: pb.y - uy * 4 };

    for (const [kind, from, to, offset] of [
      ["call", a, b, 4],
      ["return", b, a, -4],
    ] as const) {
      const [s, t] = from === a ? [start, end] : [end, start];
      const nx = -uy * offset;
      const ny = ux * offset;
      const active = current?.type === kind && same(current, from, to);
      const trail = past.some((e) => e.type === kind && same(e, from, to));
      const className = active
        ? cn("lane-flow [stroke-width:3]", kind === "call" ? "stroke-flow-call" : "stroke-flow-reply")
        : trail
          ? "stroke-flow-trail [stroke-width:2]"
          : used
            ? "stroke-flow-idle [stroke-width:1.5]"
            : "stroke-flow-unused [stroke-width:1.5]";
      lanes.push({
        key: `${from}-${to}`,
        x1: s.x + nx,
        y1: s.y + ny,
        x2: t.x + nx,
        y2: t.y + ny,
        className,
        dash: active ? "6 5" : undefined,
        marker: active ? `url(#head-${kind})` : undefined,
      });
    }
  }

  return (
    <div ref={frame} className="overflow-x-auto px-2">
      <div className="mx-auto my-2" style={{ width: WIDTH * scale, height: HEIGHT * scale }}>
        <div className="relative origin-top-left" style={{ width: WIDTH, height: HEIGHT, transform: `scale(${scale})` }}>
          <svg width={WIDTH} height={HEIGHT} className="absolute inset-0" aria-hidden="true">
            <defs>
              <marker id="head-call" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto">
                <path d="M0,0 L10,5 L0,10 z" className="fill-flow-call" />
              </marker>
              <marker id="head-return" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto">
                <path d="M0,0 L10,5 L0,10 z" className="fill-flow-reply" />
              </marker>
            </defs>
            {lanes.map((lane) => (
              <line
                key={lane.key}
                x1={lane.x1}
                y1={lane.y1}
                x2={lane.x2}
                y2={lane.y2}
                className={lane.className}
                strokeDasharray={lane.dash}
                strokeLinecap="round"
                markerEnd={lane.marker}
              />
            ))}
          </svg>
  
          {Object.entries(NODES).map(([id, meta]) => {
            const style = { left: meta.x - meta.w / 2, top: meta.y - meta.h / 2, width: meta.w, height: meta.h };
            if (id === "user") {
              return (
                <div key={id} style={style} className="absolute flex items-center justify-center rounded-full bg-ink text-sm font-semibold text-surface">
                  Vous
                </div>
              );
            }
            const [tone, status] = nodeState(id, meta);
            const look = TONE[tone];
            return (
              <div
                key={id}
                style={style}
                title={meta.role}
                className={cn("absolute flex flex-col justify-center gap-px rounded-xl px-[11px] py-1.5 leading-tight transition-colors duration-300", look.box)}
              >
                <span className="flex min-w-0 items-center gap-[7px]">
                  <span aria-hidden="true" className={cn("h-[9px] w-[9px] flex-none rounded-full", look.dot)} />
                  <span className="truncate text-sm font-semibold">{meta.name}</span>
                </span>
                <span className={cn("truncate pl-4 text-xs", look.text)}>{status}</span>
                <span className="truncate pl-4 font-mono text-[11px] text-muted" title={meta.tools}>
                  {meta.tools}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Point where the segment from box c's centre towards t's centre leaves box c. */
function edgeAt(c: NodeMeta, t: NodeMeta) {
  const dx = t.x - c.x;
  const dy = t.y - c.y;
  const sx = dx === 0 ? Infinity : c.w / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : c.h / 2 / Math.abs(dy);
  const s = Math.min(sx, sy);
  return { x: c.x + dx * s, y: c.y + dy * s };
}
