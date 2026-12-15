// The answer's sourced passages and the note under it, from what the run really did.
import { nodeName } from "./agents.ts";
import type { Reliability, RunView, Source } from "./run.ts";

export type Piece = { text: string; source: Source | null; index: number; warn: boolean };

/** The text cut at its sources; a passage is flagged when its agent's tool is marked "à vérifier". */
export function pieces(text: string, sources: Source[], reliability: Reliability[]): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  const sorted = sources.map((source, index) => ({ source, index })).sort((a, b) => a.source.start - b.source.start);
  for (const { source, index } of sorted) {
    if (source.start < at || source.end > text.length || source.end <= source.start) continue;
    if (source.start > at) out.push({ text: text.slice(at, source.start), source: null, index: -1, warn: false });
    const warn = reliability.some((row) => row.status === "a_verifier" && row.agent === source.agent && row.tool === source.tool);
    out.push({ text: text.slice(source.start, source.end), source, index, warn });
    at = source.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), source: null, index: -1, warn: false });
  return out;
}

export type Issue = { kind: "err" | "warn"; text: string; retry: string | null };

const RETRY: Record<string, string> = { PredictionAgent: "Recalculer le score", ExplanationAgent: "Réessayer l'explication" };
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** "Réponse incomplète" when an agent gave nothing, "À savoir" when a retry saved the answer, else nothing. */
export function issue(run: RunView): Issue | null {
  if (run.outcome !== "done" && run.outcome !== "partial") return null;
  const lists = Object.entries(run.attempts);
  const failed = lists.filter(([, list]) => list.length > 0 && list.every((a) => a.end?.type === "error"));
  const rows = run.answer?.reliability ?? [];

  if (run.outcome === "partial") {
    if (!failed.length) return { kind: "err", text: "la rédaction n'a pas pu aller au bout.", retry: "Réessayer" };
    const what = failed.map(([agent, list]) => `l'agent ${nodeName(agent)} a échoué${list.length > 1 ? " deux fois" : ""} (${list[list.length - 1].end?.message ?? "erreur"})`);
    const missing = rows.filter((row) => row.status === "indisponible").map((row) => lower(row.what));
    const kept = rows.filter((row) => row.status !== "indisponible").map((row) => lower(row.what));
    const text = [
      `${what.join(", ")}.`,
      missing.length ? `Manque dans la réponse : ${missing.join(", ")}.` : "",
      kept.length ? `Disponible : ${kept.join(", ")}.` : "",
    ].filter(Boolean);
    return { kind: "err", text: text.join(" "), retry: RETRY[failed[0][0]] ?? "Réessayer" };
  }

  const saved = lists.find(([, list]) => list.some((a) => a.end?.type === "error") && list[list.length - 1].end?.type === "return");
  if (!saved) return null;
  const [agent, list] = saved;
  const first = list.find((a) => a.end?.type === "error")?.end?.message ?? "erreur";
  return { kind: "warn", text: `Il a fallu une deuxième tentative : l'agent ${nodeName(agent)} a d'abord échoué (${first}). La réponse est complète.`, retry: null };
}
