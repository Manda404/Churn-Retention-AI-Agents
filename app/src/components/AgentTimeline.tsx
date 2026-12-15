import { nodeName, SPECIALISTS, SUP } from "@/lib/agents";
import { seconds, timeline, type RunView, type Segment, type Share, type StreamEvent } from "@/lib/run";
import { cn } from "@/lib/utils";

const SHARE_COLOR: Record<Share["tone"], string> = { agent: "#2F7550", sup: "#23408E", err: "#B3261E", pause: "#D98C7E" };
const LABEL_WIDTH = 170;

/** Where the time went, then one row per agent on the time axis, with a "now" line. */
export function AgentTimeline({ run, events, selected, onSelect }: { run: RunView; events: StreamEvent[]; selected: string | null; onSelect: (id: string) => void }) {
  const line = timeline(run, events);
  const notCalled = SPECIALISTS.length - run.called.length;
  const ticks: number[] = [];
  for (let t = 0; t <= line.scale; t += line.tick) ticks.push(t);
  const at = (t: number) => `${(Math.min(t, line.scale) / line.scale) * 100}%`;

  return (
    <div className="flex flex-col gap-[22px] px-[22px] pb-5 pt-[18px]">
      <section>
        <h3 className="mb-1 text-[15px] font-semibold">Où passe le temps</h3>
        {line.share.length ? (
          <>
            <p className="mb-2.5 text-sm text-[#4A453E]">{line.summary}</p>
            <div className="flex h-4 gap-0.5 overflow-hidden rounded-lg" aria-hidden="true">
              {line.share.map((item) => (
                <div key={item.label} style={{ width: `${item.pct}%`, background: SHARE_COLOR[item.tone] }} />
              ))}
            </div>
            <ul className="mt-2.5 flex flex-wrap gap-x-[18px] gap-y-1.5 text-[13px]">
              {line.share.map((item) => (
                <li key={item.label} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px]" style={{ background: SHARE_COLOR[item.tone] }} />
                  <span>{item.label}</span>
                  <span className="tnum font-semibold">
                    {seconds(item.value)} · {item.pct} %
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm text-muted">Le bilan s'affiche quand la réponse est livrée.</p>
        )}
      </section>

      <section className="flex flex-col gap-1.5">
        <h3 className="mb-1.5 text-[15px] font-semibold">Qui a travaillé, et quand</h3>
        <div className="relative">
          <div className="flex h-[22px] items-end" aria-hidden="true">
            <div style={{ flex: `0 0 ${LABEL_WIDTH}px` }} />
            <div className="relative h-[22px] flex-1">
              {ticks.map((t) => (
                <span key={t} className={`tnum absolute bottom-0.5 whitespace-nowrap text-[11px] text-muted ${t === line.scale ? "-translate-x-full" : "-translate-x-1/2"}`} style={{ left: at(t) }}>
                  {t} s
                </span>
              ))}
            </div>
          </div>
          {line.rows.map((row) => (
            <div key={row.agent} className="flex min-h-12 items-center border-t border-[#EFE9DF]">
              <button
                type="button"
                onClick={() => onSelect(row.agent)}
                aria-pressed={selected === row.agent}
                className="flex min-h-11 flex-col items-start justify-center gap-px pr-2.5 text-left"
                style={{ flex: `0 0 ${LABEL_WIDTH}px` }}
              >
                <span className={cn("flex items-center gap-[7px] text-sm font-semibold", selected === row.agent && "underline")}>
                  <span
                    aria-hidden="true"
                    className="h-[9px] w-[9px] rounded-full"
                    style={{ background: row.agent === SUP ? "#23408E" : /échec|délai/.test(row.meta) ? "#B3261E" : "#2F7550" }}
                  />
                  {nodeName(row.agent)}
                </span>
                <span className="tnum pl-4 text-xs text-muted">{row.meta}</span>
              </button>
              <div className="relative h-12 flex-1" style={{ backgroundImage: gridLines(line.scale, line.tick) }}>
                {row.segments.map((segment, index) => (
                  <Bar key={index} segment={segment} left={at(segment.from)} width={`${Math.max(0.8, ((segment.to - segment.from) / line.scale) * 100)}%`} stopped={run.outcome === "stopped"} />
                ))}
              </div>
            </div>
          ))}
          {notCalled > 0 && (
            <div className="flex min-h-12 items-center border-t border-[#EFE9DF] opacity-60">
              <div className="flex flex-col gap-px" style={{ flex: `0 0 ${LABEL_WIDTH}px` }}>
                <span className="flex items-center gap-[7px] text-sm font-semibold">
                  <span aria-hidden="true" className="h-[9px] w-[9px] rounded-full bg-[#CFC5B5]" />
                  {notCalled} autre{notCalled > 1 ? "s" : ""} agent{notCalled > 1 ? "s" : ""}
                </span>
                <span className="pl-4 text-xs text-muted">pas appelé{notCalled > 1 ? "s" : ""}</span>
              </div>
            </div>
          )}
          <div
            aria-hidden="true"
            className="absolute bottom-0 top-[18px] -ml-px w-0.5 bg-ink opacity-70"
            style={{ left: `calc(${LABEL_WIDTH}px + (100% - ${LABEL_WIDTH}px) * ${Math.min(line.now, line.scale) / line.scale})` }}
          />
        </div>
        <div className="mt-2 flex flex-wrap gap-x-[18px] gap-y-2 text-[13px] text-muted">
          <Legend swatch="bg-action">superviseur</Legend>
          <Legend swatch="bg-flow-reply">agent, terminé</Legend>
          <Legend swatch="bg-[#B3261E]">échec</Legend>
          <Legend swatch="stripe-run">en cours</Legend>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 w-0.5 bg-ink" />
            maintenant
          </span>
          <span className="ml-auto">Cliquez sur un nom pour inspecter l'agent</span>
        </div>
      </section>
    </div>
  );
}

function Bar({ segment, left, width, stopped }: { segment: Segment; left: string; width: string; stopped: boolean }) {
  const thin = segment.kind === "wait";
  const running = segment.running && !thin;
  const background = stopped && segment.running ? "#8C8377" : segment.kind === "agent" ? "#2F7550" : segment.kind === "err" ? "#B3261E" : thin ? "#B9C3DA" : "#23408E";
  return (
    <div
      title={`${segment.label} · ${seconds(segment.from)} → ${seconds(segment.to)}`}
      className={cn("absolute overflow-hidden whitespace-nowrap rounded-[5px] px-1.5 text-[11px] text-white", running && !stopped && "stripe-run stripe-flow")}
      style={{ left, width, top: thin ? 22 : 12, height: thin ? 4 : 24, lineHeight: thin ? "4px" : "24px", background: running && !stopped ? undefined : background }}
    >
      {thin ? "" : segment.label}
    </div>
  );
}

function Legend({ swatch, children }: { swatch: string; children: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className={cn("h-2 w-[18px] rounded-[3px]", swatch)} />
      {children}
    </span>
  );
}

const gridLines = (scale: number, tick: number) => {
  const step = (tick / scale) * 100;
  return `repeating-linear-gradient(to right, transparent 0, transparent calc(${step}% - 1px), #F1ECE3 calc(${step}% - 1px), #F1ECE3 ${step}%)`;
};
