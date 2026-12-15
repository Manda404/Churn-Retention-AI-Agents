import { nodeName } from "@/lib/agents";
import { pieces, type Issue } from "@/lib/answer";
import { plainText } from "@/lib/customer";
import type { Reliability, Source } from "@/lib/run";
import { cn } from "@/lib/utils";

/** plainText without its trim: a piece's edge spaces separate it from the passage next to it. */
const clean = (text: string) => {
  const inner = plainText(text);
  return (/^\s/.test(text) && inner ? " " : "") + inner + (/\s$/.test(text) && inner ? " " : "") || (text ? " " : "");
};

export const agentColor = (agent: string) => (agent === "PredictionAgent" ? "#23408E" : "#2F7550");

/** The answer's text, each sourced passage a button that opens the agent which produced it. */
export function SourcedText({
  text,
  sources,
  reliability,
  selected,
  onPick,
}: {
  text: string;
  sources: Source[];
  reliability: Reliability[];
  selected: number | null;
  onPick: (source: Source, index: number) => void;
}) {
  return (
    <>
      {pieces(text, sources, reliability).map((piece, i) => {
        const source = piece.source;
        if (!source) return <span key={i}>{clean(piece.text)}</span>;
        const name = nodeName(source.agent);
        const color = piece.warn ? "#C9750F" : agentColor(source.agent);
        return (
          <button
            key={i}
            type="button"
            onClick={() => onPick(source, piece.index)}
            title={`Source : agent ${name} · ${source.tool}${piece.warn ? " · à vérifier" : ""}`}
            aria-label={`${piece.text}, source : agent ${name}${piece.warn ? ", à vérifier" : ""}`}
            className={cn("inline rounded-[3px] border-b-2 border-dotted px-0.5 text-left", selected === piece.index && "bg-[#FFF0B8]")}
            style={{ borderBottomColor: color }}
          >
            {plainText(piece.text)}
            {piece.warn && (
              <span aria-hidden="true" className="ml-[3px] inline-flex h-[13px] w-[13px] -translate-y-0.5 items-center justify-center rounded-full bg-[#C9750F] text-[9px] font-bold leading-none text-white">
                !
              </span>
            )}
          </button>
        );
      })}
    </>
  );
}

const TAG: Record<Reliability["status"], { label: string; look: string }> = {
  fiable: { label: "Fiable", look: "bg-[#E6F1E9] text-flow-reply" },
  a_verifier: { label: "À vérifier", look: "bg-[#FBEFDC] text-[#8A4F08]" },
  indisponible: { label: "Indisponible", look: "bg-[#FBE9E7] text-[#9B2C22]" },
};

/** One line per kind of information in the answer, judged from what the agents really did. */
export function ReliabilityBox({ rows }: { rows: Reliability[] }) {
  if (!rows.length) return null;
  return (
    <section aria-label="Fiabilité de la réponse" className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 1.5 2.5 3.5v4c0 3.3 2.3 5.9 5.5 7 3.2-1.1 5.5-3.7 5.5-7v-4L8 1.5Z" fill="none" stroke="#4A453E" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="m5.6 8 1.7 1.7 3.2-3.4" fill="none" stroke="#4A453E" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="text-[15px] font-semibold">Fiabilité de la réponse</span>
        <span className="ml-auto text-[13px] text-muted">Cliquez sur un passage souligné pour voir l'agent qui l'a produit</span>
      </div>
      {rows.map((row, i) => (
        <div key={i} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-[#EFE9DF] pt-2 text-sm">
          <span className="h-[9px] w-[9px] rounded-full" style={{ background: row.status === "indisponible" ? "#B3261E" : agentColor(row.agent) }} aria-hidden="true" />
          <span className="font-semibold">{row.what}</span>
          <span className="text-muted">{[`agent ${nodeName(row.agent)}`, row.tool].filter(Boolean).join(" · ")}</span>
          <span className={cn("ml-auto rounded-full px-[9px] py-0.5 text-xs font-semibold", TAG[row.status].look)}>{TAG[row.status].label}</span>
          {row.note && <span className="basis-full pl-[19px] text-[13px] leading-snug text-[#4A453E]">{row.note}</span>}
        </div>
      ))}
    </section>
  );
}

/** "Réponse incomplète" or "À savoir", with the way to retry and to see what happened. */
export function IssueBox({ issue, onRetry, onShow }: { issue: Issue; onRetry: () => void; onShow: () => void }) {
  const err = issue.kind === "err";
  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-xl border px-3.5 py-3",
        err ? "border-[#E2A49C] bg-[#FBE9E7] text-[#7A1F17]" : "border-[#E7C79A] bg-[#FBEFDC] text-[#6B3D06]",
      )}
    >
      <span className="min-w-0 flex-[1_1_300px] text-[15px] leading-[1.45]">
        <span className="font-semibold">{err ? "Réponse incomplète" : "À savoir"} : </span>
        {issue.text}
      </span>
      {issue.retry && (
        <button type="button" onClick={onRetry} className="min-h-11 rounded-btn bg-ink px-3.5 text-sm font-semibold text-surface hover:bg-ink/85">
          {issue.retry}
        </button>
      )}
      <button type="button" onClick={onShow} className="min-h-11 rounded-btn border border-[#C9C0B2] bg-transparent px-3.5 text-sm text-action hover:bg-surface/60">
        Voir ce qui s'est passé
      </button>
    </div>
  );
}
