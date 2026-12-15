import { useLayoutEffect, useRef, useState } from "react";

import { NODES, SPECIALISTS, SUP, USER, type AgentMeta } from "@/lib/agents";
import { fromMs, seconds, type RunView, type StreamEvent } from "@/lib/run";
import { cn } from "@/lib/utils";

const WIDTH = 700;
const HEIGHT = 600;
/** Below this the labels get too small to read: the canvas scrolls sideways instead. */
const MIN_SCALE = 0.8;
// [caller, callee]: the call lane runs caller → callee, the reply lane the other way.
const LINKS: Array<[string, string]> = [[USER, SUP], ...SPECIALISTS.map((id): [string, string] => [SUP, id])];

type Tone = "work" | "reply" | "errorNow" | "error" | "send" | "receive" | "receiveError" | "done" | "partial" | "coord" | "wait" | "halt" | "off";

const TONE: Record<Tone, { box: string; dot: string; text: string }> = {
  work: { box: "border-[1.5px] border-flow-call-strong bg-flow-call-bg halo-call", dot: "bg-flow-call-strong dot-live", text: "text-flow-call-text" },
  reply: { box: "border-[1.5px] border-flow-reply bg-flow-reply-bg halo-reply", dot: "bg-flow-reply dot-live", text: "text-flow-reply" },
  errorNow: { box: "border-[1.5px] border-[#B3261E] bg-[#FBE9E7] halo-error", dot: "bg-[#B3261E] dot-live", text: "text-[#9B2C22]" },
  error: { box: "border-[1.5px] border-[#E2A49C] bg-[#FDF3F1]", dot: "bg-[#B3261E]", text: "text-[#9B2C22]" },
  send: { box: "border-[1.5px] border-flow-call-strong bg-surface", dot: "bg-flow-call-strong", text: "text-flow-call-text" },
  receive: { box: "border-[1.5px] border-flow-reply bg-surface", dot: "bg-flow-reply", text: "text-flow-reply" },
  receiveError: { box: "border-[1.5px] border-[#B3261E] bg-surface", dot: "bg-[#B3261E]", text: "text-[#9B2C22]" },
  done: { box: "border border-[#C9DCCD] bg-surface", dot: "bg-ok", text: "text-flow-reply" },
  partial: { box: "border border-[#E7C79A] bg-surface", dot: "bg-flow-call", text: "text-flow-call-text" },
  coord: { box: "border border-[#B9C3DA] bg-surface", dot: "bg-action", text: "text-action" },
  wait: { box: "border border-dashed border-[#CFC5B5] bg-paper-soft", dot: "border-[1.5px] border-[#A79C8B]", text: "text-muted" },
  halt: { box: "border border-[#CFC5B5] bg-[#F1ECE3]", dot: "bg-[#8C8377]", text: "text-[#4A453E]" },
  off: { box: "border border-dashed border-[#DDD4C6] bg-paper-soft opacity-55", dot: "border-[1.5px] border-line-strong", text: "text-muted" },
};

/** One agent's look and status line at the run's current step. */
export function nodeState(run: RunView, id: string): [Tone, string] {
  const meta = NODES[id];
  const involved = run.steps.some((e) => e.from === id || e.to === id);
  if (!involved && id !== SUP) return ["off", "Pas appelé"];
  const current = run.current;
  if (run.outcome === "stopped") {
    const last = run.steps[run.shown - 2];
    if (last && (last.from === id || last.to === id) && id !== USER && last.type !== "return") return ["halt", "Interrompu"];
  }
  if (current) {
    if (current.type === "think" && id === SUP) return ["work", current.topic === "writing" ? "Rédige…" : "Réfléchit…"];
    if (current.type === "call" && current.to === id) return ["work", meta.hub ? "Reçoit la question" : "Travaille…"];
    if (current.type === "error" && current.from === id) return ["errorNow", current.code === "timeout" ? "Délai dépassé" : (current.message ?? "Erreur")];
    if (current.type === "error" && current.to === id) return ["receiveError", "Reçoit une erreur"];
    if (current.type === "return" && current.from === id) return ["reply", meta.hub ? "Envoie la réponse" : "Renvoie sa réponse"];
    if (current.type === "call" && current.from === id) return ["send", "Délègue…"];
    if (current.type === "return" && current.to === id) return ["receive", "Reçoit la réponse"];
  }
  if (id === SUP) {
    if (run.outcome === "done") return ["done", `Terminé · ${seconds(run.elapsed)}`];
    if (run.outcome === "partial") return ["partial", `Réponse partielle · ${seconds(run.elapsed)}`];
    if (run.outcome === "stopped") return ["halt", "Arrêté"];
    return run.shown > 1 ? ["coord", "Coordonne"] : ["wait", "En attente"];
  }
  const attempts = run.attempts[id] ?? [];
  const last = attempts.at(-1);
  if (!last) return ["wait", "En attente"];
  if (!last.end) return run.outcome === "running" ? ["work", "Travaille…"] : ["halt", "Interrompu"];
  if (last.end.type === "error") return ["error", `Échec · ${last.end.code === "timeout" ? "délai dépassé" : last.end.message}`];
  return ["done", `A répondu · ${fromMs(last.end.duration_ms)}`];
}

type Props = { run: RunView; selected: string | null; onSelect: (id: string) => void; width?: number };

/** The team as a star: you on top, the supervisor in the centre, every specialist around, with call and reply lanes. */
export function AgentGraph({ run, selected, onSelect }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.max(MIN_SCALE, Math.min(1, entry.contentRect.width / WIDTH))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const current = run.current;
  const past = run.steps.slice(0, Math.max(0, current ? run.shown - 1 : run.shown));
  const same = (e: StreamEvent, from: string, to: string) => e.from === from && e.to === to;
  const exchange = (e: StreamEvent) => e.type === "call" || e.type === "return" || (e.type === "error" && !!e.from);

  const lanes: Array<{ key: string; x1: number; y1: number; x2: number; y2: number; className: string; dash?: string; marker?: string }> = [];
  for (const [a, b] of LINKS) {
    const used = run.steps.some((e) => exchange(e) && (same(e, a, b) || same(e, b, a)));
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
      ["back", b, a, -4],
    ] as const) {
      const [s, t] = from === a ? [start, end] : [end, start];
      const nx = -uy * offset;
      const ny = ux * offset;
      const active = !!current && exchange(current) && same(current, from, to);
      const failed = active && current?.type === "error";
      const trail = [...past].reverse().find((e) => exchange(e) && same(e, from, to));
      const className = active
        ? cn("lane-flow [stroke-width:3]", failed ? "stroke-[#B3261E]" : kind === "call" ? "stroke-flow-call" : "stroke-flow-reply")
        : trail
          ? cn("[stroke-width:2]", trail.type === "error" ? "stroke-[#E2A49C]" : "stroke-flow-trail")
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
        marker: active ? `url(#head-${failed ? "error" : kind})` : undefined,
      });
    }
  }

  return (
    <div ref={frame} className="overflow-x-auto px-2">
      <div className="mx-auto my-1.5" style={{ width: WIDTH * scale, height: HEIGHT * scale }}>
        <div className="relative origin-top-left" style={{ width: WIDTH, height: HEIGHT, transform: `scale(${scale})` }}>
          <svg width={WIDTH} height={HEIGHT} className="absolute inset-0" aria-hidden="true">
            <defs>
              {(
                [
                  ["call", "fill-flow-call"],
                  ["back", "fill-flow-reply"],
                  ["error", "fill-[#B3261E]"],
                ] as const
              ).map(([id, fill]) => (
                <marker key={id} id={`head-${id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto">
                  <path d="M0,0 L10,5 L0,10 z" className={fill} />
                </marker>
              ))}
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
            if (id === USER) {
              return (
                <div key={id} style={style} className="absolute flex items-center justify-center rounded-full bg-ink text-sm font-semibold text-surface">
                  Vous
                </div>
              );
            }
            const [tone, status] = nodeState(run, id);
            const look = TONE[tone];
            const isSelected = selected === id;
            return (
              <button
                type="button"
                key={id}
                style={style}
                onClick={() => onSelect(id)}
                aria-pressed={isSelected}
                aria-label={`Inspecter ${meta.name} : ${status}`}
                className={cn(
                  "absolute flex flex-col justify-center gap-px rounded-xl px-[11px] py-1.5 text-left leading-tight transition-colors duration-300 hover:shadow-[0_2px_8px_rgba(31,29,26,.10)]",
                  look.box,
                  isSelected && "opacity-100 outline outline-2 outline-offset-2 outline-action",
                )}
              >
                <span className="flex w-full min-w-0 items-center gap-[7px]">
                  <span aria-hidden="true" className={cn("h-[9px] w-[9px] flex-none rounded-full", look.dot)} />
                  <span className="truncate text-sm font-semibold">{meta.name}</span>
                </span>
                <span className={cn("block w-full truncate pl-4 text-xs", look.text)}>{status}</span>
                <span className="block w-full truncate pl-4 font-mono text-[11px] text-muted" title={meta.tools}>
                  {meta.tools}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Point where the segment from box c's centre towards t's centre leaves box c. */
function edgeAt(c: AgentMeta, t: AgentMeta) {
  const dx = t.x - c.x;
  const dy = t.y - c.y;
  const sx = dx === 0 ? Infinity : c.w / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : c.h / 2 / Math.abs(dy);
  const s = Math.min(sx, sy);
  return { x: c.x + dx * s, y: c.y + dy * s };
}
