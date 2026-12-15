// node --test src/lib/run.test.ts — the live view's logic, fed with the demo scenarios.
import assert from "node:assert/strict";
import { test } from "node:test";

import { scenarioEvents, topTenEvents } from "./demo.ts";
import { crew, timeline, view, type StreamEvent } from "./run.ts";

const chips = (events: StreamEvent[], shown?: number) => view(events, shown).phases.map((p) => [p.label, p.state, p.meta]);

test("a normal run ends done, with one chip per step and the streamed text", () => {
  const events = scenarioEvents("normal");
  const run = view(events);
  assert.equal(run.outcome, "done");
  assert.equal(run.current, null);
  assert.deepEqual(chips(events), [
    ["Compréhension", "ok", "1,2 s"],
    ["Prédiction", "ok", "1,5 s"],
    ["Explication", "ok", "3,6 s"],
    ["Rédaction", "ok", "1,2 s"],
  ]);
  assert.equal(run.phases[2].tool, "global_drivers · customer_signals");
  assert.equal(run.draft, run.answer?.text);
  assert.equal(run.resolved, "la troisième = Aurélie Chauveau (CUST_00005688)");
  assert.equal(run.counter, "2 agents");
});

test("chips appear only as their step starts, and the current step drives the status", () => {
  const events = scenarioEvents("normal");
  const run = view(events, 3);
  assert.equal(run.outcome, "running");
  assert.deepEqual(chips(events, 3), [["Compréhension", "ok", "1,2 s"], ["Prédiction", "run", "en cours…"]]);
  assert.equal(run.status, "Appel de l'agent Prédiction…");
  assert.equal(run.counter, "0 réponse");
});

test("a retried agent shows the failed try, then the second one", () => {
  const events = scenarioEvents("retry");
  assert.deepEqual(chips(events).slice(2, 4), [
    ["Explication", "err", "erreur 503 de l'API Claude"],
    ["Explication · 2e essai", "ok", "3,6 s"],
  ]);
  const run = view(events);
  assert.equal(run.outcome, "done");
  assert.equal(run.counter, "2 agents · 1 relance");
  assert.equal(view(events, 7).status, "Nouvelle tentative dans 1 s…");
});

test("an agent failing twice gives a partial answer", () => {
  const events = scenarioEvents("fail");
  const run = view(events);
  assert.equal(run.outcome, "partial");
  assert.equal(run.phases.at(-1)?.label, "Réponse partielle");
  assert.equal(run.counter, "1 agent sur 2 · 1 relance");
});

test("a stop halts the open chips and the status says so", () => {
  const events = scenarioEvents("normal").slice(0, 5);
  events.push({ type: "cancelled", t: 3.0 });
  const run = view(events);
  assert.equal(run.outcome, "stopped");
  assert.equal(run.status, "Arrêté par vous");
  assert.deepEqual(run.phases.at(-1)?.state, "halt");
});

test("a retracted draft disappears and understanding goes on", () => {
  const events: StreamEvent[] = [
    { type: "call", from: "user", to: "SupervisorAgent", t: 0 },
    { type: "think", topic: "writing", t: 0.5 },
    { type: "token", text: "Je regarde.", t: 0.6 },
    { type: "think", topic: "thought", retract: true, message: "Je regarde.", t: 1.2 },
  ];
  const run = view(events);
  assert.equal(run.draft, "");
  assert.deepEqual(chips(events), [["Compréhension", "run", "en cours…"]]);
});

test("a fatal error fails the run", () => {
  const run = view([{ type: "call", from: "user", to: "SupervisorAgent", t: 0 }, { type: "error", code: "claude_down", message: "Claude ne répond pas.", t: 1 }]);
  assert.equal(run.outcome, "failed");
  assert.equal(run.status, "Claude ne répond pas.");
});

test("the timeline says where the time went", () => {
  const events = scenarioEvents("timeout");
  const line = timeline(view(events), events);
  assert.deepEqual(line.rows.map((r) => [r.agent, r.meta]), [
    ["SupervisorAgent", "37,4 s au total"],
    ["PredictionAgent", "délai dépassé"],
    ["ExplanationAgent", "3,6 s"],
  ]);
  assert.equal(line.share[0].label, "Prédiction (sans réponse)");
  assert.match(line.summary, /^L'attente de Prédiction occupe 80 % du temps/);
  assert.equal(line.share.reduce((sum, item) => sum + item.value, 0).toFixed(1), "37.4");
});

test("the demo's top ten carries its table", () => {
  const run = view(topTenEvents());
  assert.equal(run.outcome, "done");
  assert.equal((run.answer?.attachments as Array<{ data: unknown[] }>)[0].data.length, 10);
});

test("the answer's footer lists each agent with its time, or its error when it gave up", () => {
  assert.deepEqual(crew(view(scenarioEvents("normal"))), [
    { agent: "PredictionAgent", meta: "1,5 s", failed: false },
    { agent: "ExplanationAgent", meta: "3,6 s", failed: false },
  ]);
  const failed = crew(view(scenarioEvents("fail")));
  assert.deepEqual(failed.at(-1), { agent: "ExplanationAgent", meta: "erreur 503", failed: true });
  assert.equal(crew(view(scenarioEvents("retry"))).at(-1)?.failed, false);
});
