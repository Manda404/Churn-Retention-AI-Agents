// node --test src/lib/answer.test.ts — the answer's sourced passages and its issue box.
import assert from "node:assert/strict";
import { test } from "node:test";

import { issue, pieces } from "./answer.ts";
import { scenarioEvents } from "./demo.ts";
import { view } from "./run.ts";

const done = (scenario: Parameters<typeof scenarioEvents>[0]) => view(scenarioEvents(scenario));

test("pieces cut the text at its sources and flag the ones to check", () => {
  const reliability = [
    { agent: "ExplanationAgent", what: "Facteurs", status: "a_verifier" as const, tool: "global_drivers", note: "" },
    { agent: "PredictionAgent", what: "Score", status: "fiable" as const, tool: "get_churn_score", note: "" },
  ];
  const sources = [
    { start: 10, end: 14, agent: "ExplanationAgent", field: "price", tool: "global_drivers" },
    { start: 0, end: 4, agent: "PredictionAgent", field: "probability", tool: "get_churn_score" },
  ];
  const result = pieces("22 % puis 0,72 fin", sources, reliability);
  assert.deepEqual(
    result.map((p) => [p.text, p.source?.agent ?? null, p.warn]),
    [
      ["22 %", "PredictionAgent", false],
      [" puis ", null, false],
      ["0,72", "ExplanationAgent", true],
      [" fin", null, false],
    ],
  );
});

test("overlapping or out-of-range sources are ignored, the text stays whole", () => {
  const sources = [
    { start: 0, end: 5, agent: "A", field: "x", tool: "t" },
    { start: 3, end: 8, agent: "B", field: "y", tool: "t" },
    { start: 6, end: 99, agent: "C", field: "z", tool: "t" },
  ];
  const result = pieces("abcdefghij", sources, []);
  assert.equal(result.map((p) => p.text).join(""), "abcdefghij");
  assert.deepEqual(result.filter((p) => p.source).map((p) => p.source?.agent), ["A"]);
});

test("a clean run has no issue box", () => {
  assert.equal(issue(done("normal")), null);
});

test("a retry that worked gives an À savoir note", () => {
  assert.deepEqual(issue(done("retry")), {
    kind: "warn",
    text: "Il a fallu une deuxième tentative : l'agent Explication a d'abord échoué (erreur 503 de l'API Claude). La réponse est complète.",
    retry: null,
  });
});

test("an agent failing twice gives an incomplete answer with its own retry button", () => {
  assert.deepEqual(issue(done("fail")), {
    kind: "err",
    text: "l'agent Explication a échoué deux fois (erreur 503 de l'API Claude). Manque dans la réponse : facteurs de risque. Disponible : score de départ.",
    retry: "Réessayer l'explication",
  });
  assert.equal(issue(done("timeout"))?.retry, "Recalculer le score");
});

test("no issue box while the run is going on", () => {
  assert.equal(issue(view(scenarioEvents("fail"), 6)), null);
});
