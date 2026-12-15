// Demo mode: the maquette V11 scenarios as the events the backend would stream, so the screen can be shown and
// checked without an API or a Claude key. Open the app with ?demo=normal|retry|fail|timeout.

import type { Reliability, Source, StreamEvent } from "./run.ts";

export type Scenario = "normal" | "retry" | "fail" | "timeout";
export const SCENARIOS: Record<Scenario, string> = {
  normal: "Tout va bien",
  retry: "Nouvelle tentative",
  fail: "Échec d'un agent",
  timeout: "Délai dépassé",
};

const SUP = "SupervisorAgent";
const PRED = "PredictionAgent";
const EXPL = "ExplanationAgent";
const ID = "CUST_00005688";

type Part = string | { text: string; agent: string; field: string; tool: string };

/** Text and its sources from parts, the way the backend computes them from the supervisor's tags. */
function sourced(parts: Part[]): { text: string; sources: Source[] } {
  let text = "";
  const sources: Source[] = [];
  for (const part of parts) {
    if (typeof part === "string") {
      text += part;
      continue;
    }
    sources.push({ start: text.length, end: text.length + part.text.length, agent: part.agent, field: part.field, tool: part.tool });
    text += part.text;
  }
  return { text, sources };
}

const P = (text: string, field: string): Part => ({ text, agent: PRED, field, tool: "get_churn_score" });
const S = (text: string, field: string): Part => ({ text, agent: EXPL, field, tool: "customer_signals" });
const G = (text: string, field: string): Part => ({ text, agent: EXPL, field, tool: "global_drivers" });

const SCORE_PARTS: Part[] = [P("22,1 %", "churn_probability"), ", classée en ", P("risque moyen", "risk_level")];
const WHY_PARTS: Part[] = [
  "sa forte sensibilité au prix (", S("score 0,72", "price_sensitivity_score"), ") et à une fidélité faible (", S("score 0,25", "loyalty_score"),
  "). Ce sont aussi les deux facteurs qui pèsent le plus dans le modèle en général (", G("37,3 %", "price_sensitivity_score"), " et ",
  G("35,7 %", "loyalty_score"), ").",
];

const ANSWERS: Record<Scenario, Part[]> = {
  normal: ["La troisième, Aurélie Chauveau, a une probabilité de départ de ", ...SCORE_PARTS, ". Son risque tient surtout à ", ...WHY_PARTS],
  retry: ["La troisième, Aurélie Chauveau, a une probabilité de départ de ", ...SCORE_PARTS, ". Son risque tient surtout à ", ...WHY_PARTS],
  fail: ["Aurélie Chauveau a une probabilité de départ de ", ...SCORE_PARTS, ". Je n'ai pas pu obtenir les raisons de ce risque."],
  timeout: ["Je n'ai pas pu obtenir le score d'Aurélie Chauveau. Son risque tient surtout à ", ...WHY_PARTS],
};

const SCORE_DATA = [{ tool: "get_churn_score", output: { customer_id: ID, churn_probability: 0.2206, churn_risk_band: "MEDIUM", risk_level: "MEDIUM" } }];
const WHY_DATA = [
  { tool: "global_drivers", output: ["price_sensitivity_score: increases_churn_risk (37.3%)", "loyalty_score: increases_churn_risk (35.7%)", "complaints_6m: increases_churn_risk (9.8%)"] },
  { tool: "customer_signals", output: { price_sensitivity_score: 0.72, loyalty_score: 0.25, service_sensitivity_score: 0.81, complaints_6m: 0, payment_incidents_6m: 0 } },
];

const SCORE_OK: Reliability = { agent: PRED, what: "Score de départ", status: "fiable", tool: "get_churn_score", note: "" };
const DRIVERS: Reliability = { agent: EXPL, what: "Facteurs de risque", status: "a_verifier", tool: "global_drivers", note: "Ces facteurs décrivent le modèle en général, pas forcément ce client." };
const SIGNALS: Reliability = { agent: EXPL, what: "Signaux du client", status: "fiable", tool: "customer_signals", note: "Valeurs lues dans la fiche du client ; leur poids dans son score n'est pas calculé." };
const RELIABILITY: Record<Scenario, Reliability[]> = {
  normal: [SCORE_OK, DRIVERS, SIGNALS],
  retry: [SCORE_OK, DRIVERS, SIGNALS],
  fail: [SCORE_OK, { agent: EXPL, what: "Facteurs de risque", status: "indisponible", tool: "", note: "Erreur 503 de l'API Claude." }],
  timeout: [{ agent: PRED, what: "Score de départ", status: "indisponible", tool: "", note: "Pas de réponse dans le délai." }, DRIVERS, SIGNALS],
};

type Draft = Omit<StreamEvent, "t" | "request_id"> & { at: number };

const callScore = (at: number, attempt = 1): Draft => ({ at, type: "call", from: SUP, to: PRED, message: `score de départ de ${ID} ?`, params: { customer_id: ID }, attempt });
const callWhy = (at: number, attempt = 1): Draft => ({ at, type: "call", from: SUP, to: EXPL, message: "pourquoi ce score ?", params: { customer_id: ID }, attempt });
const scoreBack = (at: number, ms = 1500): Draft => ({ at, type: "return", from: PRED, to: SUP, message: "22,1 %, risque moyen", duration_ms: ms, data: SCORE_DATA, attempt: 1 });
const whyBack = (at: number, attempt = 1): Draft => ({ at, type: "return", from: EXPL, to: SUP, message: "prix 0,72, fidélité 0,25, service fort", duration_ms: 3600, data: WHY_DATA, attempt });
const overloaded = (at: number, attempt: number): Draft => ({ at, type: "error", from: EXPL, to: SUP, code: "api_503", message: "erreur 503 de l'API Claude", attempt, duration_ms: 600 });
const noAnswer = (at: number, attempt: number): Draft => ({ at, type: "error", from: PRED, to: SUP, code: "timeout", message: "pas de réponse après 15 s", attempt, duration_ms: 15000 });
const think = (at: number, topic: StreamEvent["topic"], message: string): Draft => ({ at, type: "think", agent: SUP, topic, message });

const QUESTION = "Pourquoi la troisième risque de partir ?";
const HEAD: Draft[] = [
  { at: 0, type: "call", from: "user", to: SUP, message: QUESTION },
  think(0.1, "understanding", "la troisième = Aurélie Chauveau (CUST_00005688)"),
];

const MIDDLE: Record<Scenario, Draft[]> = {
  normal: [callScore(1.2), scoreBack(2.7), callWhy(2.8), whyBack(6.4)],
  retry: [callScore(1.2), scoreBack(2.7), callWhy(2.8), overloaded(3.4, 1), think(3.5, "retry", "relance Explication dans 1 s (tentative 2 sur 2)"), callWhy(4.5, 2), whyBack(8.1, 2)],
  fail: [
    callScore(1.2), scoreBack(2.7), callWhy(2.8), overloaded(3.4, 1), think(3.5, "retry", "relance Explication dans 1 s (tentative 2 sur 2)"),
    callWhy(4.5, 2), overloaded(5.1, 2), think(5.2, "giving_up", "continue sans Explication"),
  ],
  timeout: [
    callScore(1.2), noAnswer(16.2, 1), think(16.3, "retry", "relance Prédiction dans 1 s (tentative 2 sur 2)"), callScore(17.3, 2),
    noAnswer(32.3, 2), think(32.4, "giving_up", "continue sans Prédiction"), callWhy(32.5), whyBack(36.1),
  ],
};

/** The events of one scenario, tokens included. */
export function scenarioEvents(scenario: Scenario, requestId = `demo-${scenario}`): StreamEvent[] {
  const { text, sources } = sourced(ANSWERS[scenario]);
  const middle = MIDDLE[scenario];
  const writeAt = Math.round((middle.at(-1)!.at + 0.1) * 10) / 10;
  const endAt = Math.round((writeAt + 1.2) * 10) / 10;
  const partial = scenario === "fail" || scenario === "timeout";
  const drafts: Draft[] = [...HEAD, ...middle, think(writeAt, "writing", "rédige la réponse")];
  const chunks = text.match(/.{1,7}/gs) ?? [];
  chunks.forEach((chunk, i) => drafts.push({ at: writeAt + ((endAt - writeAt) * (i + 1)) / (chunks.length + 1), type: "token", text: chunk }));
  drafts.push(
    { at: endAt, type: "return", from: SUP, to: "user", message: text.slice(0, 120), duration_ms: endAt * 1000 },
    { at: endAt, type: "answer", text, sources, reliability: RELIABILITY[scenario], partial, conversation_id: "demo", attachments: [] },
    { at: endAt, type: "done" },
  );
  return drafts.map(({ at, ...event }) => ({ ...event, t: Math.round(at * 100) / 100, request_id: requestId }) as StreamEvent);
}

// --- The previous exchange of the maquette: the top 10 ---------------------------------------------

const TOP = [
  ["Pénélope", "Reynaud", 0.228, "Île-de-France"], ["Laure", "Baudry", 0.222, "Hauts-de-France"], ["Aurélie", "Chauveau", 0.221, "Auvergne-Rhône-Alpes"],
  ["Anastasie", "Rossi", 0.219, "Occitanie"], ["Joseph", "Launay", 0.218, "Bretagne"], ["Nicole", "Ferrand", 0.217, "Grand Est"],
  ["Rémy", "Joubert", 0.216, "Normandie"], ["Bernadette", "Bonnin", 0.215, "Nouvelle-Aquitaine"], ["Lucas", "Thierry", 0.214, "Pays de la Loire"],
  ["Michelle", "Maury", 0.213, "Île-de-France"],
] as const;

export const TOP_QUESTION = "Donne-moi les 10 clients les plus à risque";

export function topTenEvents(): StreamEvent[] {
  const rows = TOP.map(([first, last, p, region], i) => ({
    customer_id: i === 2 ? ID : `CUST_0000${5600 + i}`, first_name: first, last_name: last, churn_probability: p, churn_risk_band: "MEDIUM",
    customer_segment: "PRICE_SENSITIVE", region,
  }));
  const D = (text: string, field: string): Part => ({ text, agent: "DataAgent", field, tool: "top_at_risk" });
  const { text, sources } = sourced([
    "Les dix clients les plus à risque sont tous en risque moyen et sensibles au prix. En tête : Pénélope Reynaud (", D("22,8 %", "churn_probability"),
    "), Laure Baudry (", D("22,2 %", "churn_probability"), ") et Aurélie Chauveau (", D("22,1 %", "churn_probability"), ").",
  ]);
  const drafts: Draft[] = [
    { at: 0, type: "call", from: "user", to: SUP, message: TOP_QUESTION },
    { at: 0.9, type: "call", from: SUP, to: "DataAgent", message: "les 10 clients les plus à risque", params: {}, attempt: 1 },
    { at: 2.6, type: "return", from: "DataAgent", to: SUP, message: "10 clients classés", duration_ms: 1700, data: [{ tool: "top_at_risk", output: rows }], attempt: 1 },
    think(2.7, "writing", "rédige la réponse"),
    { at: 3.1, type: "token", text },
    { at: 3.8, type: "return", from: SUP, to: "user", message: text.slice(0, 120), duration_ms: 3800 },
    {
      at: 3.8, type: "answer", text, sources, partial: false, conversation_id: "demo",
      reliability: [{ agent: "DataAgent", what: "Liste de clients", status: "fiable", tool: "top_at_risk", note: "" }],
      attachments: [{ kind: "table", title: "Les 10 clients les plus à risque", data: rows }],
    },
    { at: 3.8, type: "done" },
  ];
  return drafts.map(({ at, ...event }) => ({ ...event, t: at, request_id: "demo-top" }) as StreamEvent);
}

/** Replays events at their own pace (long waits shortened), until the end or `signal` aborts. */
export async function playDemo(events: StreamEvent[], onEvent: (event: StreamEvent) => void, signal: AbortSignal) {
  let previous = 0;
  for (const event of events) {
    const gap = event.type === "token" ? 40 : Math.min(2500, Math.max(350, (event.t - previous) * 1000));
    previous = event.t;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, gap);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    if (signal.aborted) return;
    onEvent(event);
  }
}
