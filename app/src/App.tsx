import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { MotionConfig } from "framer-motion";

import { chatStream, ready, type AgentEvent } from "@/api";
import { NODES, SPECIALISTS } from "@/components/AgentGraph";
import { AgentRun } from "@/components/AgentRun";
import { Conversation, type Turn } from "@/components/Conversation";
import { Button } from "@/components/ui/button";
import { VoiceButton } from "@/components/VoiceButton";
import { cn } from "@/lib/utils";

const NO_KEY_MESSAGE = "Clé Claude absente : les agents ne peuvent pas travailler.";
const INTERRUPTED = "La réponse a été interrompue.";
const SUGGESTIONS = [
  "Les 10 clients les plus à risque",
  "Combien de clients avons-nous ?",
  "Le churn par segment, en graphique",
  "Quelles stratégies pour les clients sensibles au prix ?",
];

const today = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

type Status = "loading" | "ok" | "missing_key" | "unreachable";

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

function useWide() {
  const query = "(min-width: 1024px)";
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setWide(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return wide;
}

export default function App() {
  const [status, setStatus] = useState<Status>("loading");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const conversationId = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const wide = useWide();

  useEffect(() => {
    const controller = new AbortController();
    ready(controller.signal)
      .then((health) => setStatus(health.llm === "ok" ? "ok" : "missing_key"))
      .catch((error) => {
        if (!isAbort(error)) setStatus("unreachable");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => () => abort.current?.abort(), []);

  const ask = useCallback(
    (question: string) => {
      const text = question.trim();
      if (!text || busy) return;
      const controller = new AbortController();
      abort.current = controller;
      const id = Date.now();
      const update = (change: (turn: Turn) => Turn) => setTurns((all) => all.map((turn) => (turn.id === id ? change(turn) : turn)));
      const push = (event: AgentEvent) =>
        update((turn) => ({
          ...turn,
          events: [...turn.events, event],
          answer: event.type === "answer" ? event.payload : turn.answer,
          error: event.type === "error" ? event.message : turn.error,
        }));

      setTurns((all) => [...all, { id, question: text, events: [] }]);
      setSelectedId(id);
      setBusy(true);
      chatStream(
        text,
        conversationId.current,
        (event) => {
          if (event.type === "answer") conversationId.current = event.payload.conversation_id;
          push(event);
        },
        controller.signal,
      )
        .then(() => update((turn) => (turn.answer || turn.error ? turn : { ...turn, error: INTERRUPTED, events: [...turn.events, { type: "error", message: INTERRUPTED }] })))
        .catch((error) => push({ type: "error", message: isAbort(error) ? "Question arrêtée." : errorMessage(error, "La réponse n'a pas pu être obtenue.") }))
        .finally(() => setBusy(false));
    },
    [busy],
  );

  const selected = turns.find((turn) => turn.id === selectedId) ?? turns.at(-1) ?? null;
  const composer = <Composer busy={busy} onAsk={ask} onStop={() => abort.current?.abort()} landing={!turns.length} />;

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col">
        <header className="grid grid-cols-2 items-center gap-x-6 gap-y-2 border-b border-line px-6 py-4 sm:grid-cols-[1fr_auto_1fr] lg:px-8">
          <p className="col-span-2 text-center font-serif text-2xl font-semibold tracking-[-0.01em] sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:text-[28px]">
            Churn Retention <span className="font-normal italic">AI Agents</span>
          </p>
          <p className="text-[15px] text-muted first-letter:uppercase sm:col-start-1 sm:row-start-1">{today}</p>
          <StatusLine status={status} />
        </header>

        {status === "missing_key" && (
          <p role="alert" className="border-b border-[#EED9B5] bg-warn-bg px-6 py-3 text-center text-[15px] text-warn">
            {NO_KEY_MESSAGE} Ajoutez ANTHROPIC_API_KEY dans .env, puis relancez l'API.
          </p>
        )}

        {!turns.length ? (
          <Landing composer={composer} onAsk={ask} disabled={busy} />
        ) : (
          <div className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
            <main className="flex min-w-0 flex-col lg:border-r lg:border-line">
              <div className="flex-1 px-4 py-6 sm:px-7">
                <div className="mx-auto max-w-[760px]">
                  <Conversation turns={turns} selectedId={selected?.id ?? null} onSelect={setSelectedId} onAsk={ask} />
                  {!wide && selected && (
                    <details className="mt-8 rounded-card border border-line bg-paper-soft px-4 py-3">
                      <summary className="min-h-10 cursor-pointer content-center text-[15px] font-semibold">Voir les agents au travail</summary>
                      <div className="mt-3">
                        <AgentRun run={selected} />
                      </div>
                    </details>
                  )}
                </div>
              </div>
              <div className="sticky bottom-0 border-t border-line bg-surface px-4 py-3 sm:px-7">
                <div className="mx-auto max-w-[760px]">{composer}</div>
              </div>
            </main>
            {wide && selected && (
              <aside aria-label="Les agents au travail" className="bg-paper-soft">
                <div className="sticky top-0 max-h-screen overflow-y-auto px-6 py-6">
                  <AgentRun run={selected} />
                </div>
              </aside>
            )}
          </div>
        )}
      </div>
    </MotionConfig>
  );
}

function StatusLine({ status }: { status: Status }) {
  const [dot, text] = {
    loading: ["bg-line-strong", "Connexion…"],
    ok: ["bg-ok", "Claude Haiku · 9 agents prêts"],
    missing_key: ["bg-risk-high", "Clé Claude absente"],
    unreachable: ["bg-risk-high", "API injoignable"],
  }[status];
  return (
    <p className="flex items-center justify-self-end gap-2 text-sm text-muted sm:col-start-3 sm:row-start-1">
      <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", dot)} />
      {text}
    </p>
  );
}

function Landing({ composer, onAsk, disabled }: { composer: JSX.Element; onAsk: (text: string) => void; disabled: boolean }) {
  return (
    <main className="flex flex-1 flex-col items-center px-5 pb-16 pt-[10vh]">
      <div className="flex w-full max-w-[720px] flex-col gap-7">
        <div className="text-center">
          <h1 className="text-balance font-serif text-[40px] font-normal leading-tight tracking-[-0.02em] sm:text-[48px]">Que veux-tu savoir aujourd'hui ?</h1>
          <p className="mx-auto mt-3 max-w-[52ch] text-[17px] text-muted">
            Pose ta question. Le Superviseur répartit le travail entre les agents, et tu les vois collaborer en direct.
          </p>
        </div>
        {composer}
        <div className="flex flex-wrap justify-center gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={disabled}
              onClick={() => onAsk(suggestion)}
              className="min-h-10 rounded-full border border-[#D8CFC1] bg-surface px-4 text-[15px] transition-colors hover:border-line-strong hover:bg-paper-soft disabled:cursor-not-allowed disabled:opacity-50"
            >
              {suggestion}
            </button>
          ))}
        </div>
        <section aria-labelledby="team" className="mt-6 border-t border-line pt-6">
          <h2 id="team" className="text-sm font-semibold text-[#4A453E]">
            L'équipe, sur Claude Haiku
          </h2>
          <dl className="mt-3 grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
            {["SupervisorAgent", ...SPECIALISTS].map((id) => (
              <div key={id} className="flex gap-2">
                <dt className="w-[92px] shrink-0 font-semibold">{NODES[id].name}</dt>
                <dd className="text-muted">{NODES[id].role}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </main>
  );
}

function Composer({ busy, onAsk, onStop, landing }: { busy: boolean; onAsk: (text: string) => void; onStop: () => void; landing: boolean }) {
  const [input, setInput] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!input.trim() || busy) return;
    onAsk(input);
    setInput("");
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={submit}>
      {voiceError && (
        <p role="alert" className="rounded-item bg-warn-bg px-3 py-2 text-sm text-warn">
          {voiceError}
        </p>
      )}
      <div className="flex items-center gap-2 sm:gap-3">
        <label htmlFor="ask" className="sr-only">
          Votre question
        </label>
        <input
          id="ask"
          ref={field}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={landing ? "Ex. : les 10 clients les plus à risque…" : "Continue la conversation…"}
          autoComplete="off"
          autoFocus={landing}
          className={cn(
            "min-w-0 flex-1 rounded-item border border-line-strong bg-paper px-4 text-[16px] placeholder:text-muted focus:border-action",
            landing ? "min-h-[52px]" : "min-h-11",
          )}
        />
        <VoiceButton
          disabled={busy}
          onError={setVoiceError}
          onText={(text) => {
            // The transcript lands in the field so the advisor can check it before sending.
            setInput(text);
            field.current?.focus();
          }}
        />
        {busy ? (
          <Button type="button" variant="dark" onClick={onStop}>
            Arrêter
          </Button>
        ) : (
          <Button type="submit" variant="dark" disabled={!input.trim()}>
            Demander
          </Button>
        )}
      </div>
    </form>
  );
}
