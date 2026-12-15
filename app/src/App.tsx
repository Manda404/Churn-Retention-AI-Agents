import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { MotionConfig } from "framer-motion";

import { cancelRequest, chatStream, ready } from "@/api";
import { ChatList, ChatMenu } from "@/components/ChatHistory";
import { Conversation, type Turn } from "@/components/Conversation";
import { Workshop, type Focus, type Layout } from "@/components/Workshop";
import { Button } from "@/components/ui/button";
import { VoiceButton } from "@/components/VoiceButton";
import { NODES, SPECIALISTS, SUP } from "@/lib/agents";
import { CHATS_KEY, isEnd, restore, store, type Chat } from "@/lib/chats";
import { playDemo, scenarioEvents, SCENARIOS, TOP_QUESTION, topTenEvents, type Scenario } from "@/lib/demo";
import type { StreamEvent } from "@/lib/run";
import { cn } from "@/lib/utils";

const NO_KEY_MESSAGE = "Clé Claude absente : les agents ne peuvent pas travailler.";
const INTERRUPTED = "La réponse a été interrompue.";
/** Ready-made questions, from one agent to the whole team. */
const SUGGESTIONS = [
  {
    level: "Simple",
    hint: "un agent",
    questions: [
      { text: "Combien de clients avons-nous ?", agents: "Données" },
      { text: "Les 10 clients les plus à risque", agents: "Données" },
    ],
  },
  {
    level: "Intermédiaire",
    hint: "un ou deux agents",
    questions: [
      { text: "Le taux de churn par segment, en graphique", agents: "Indicateurs" },
      { text: "Pourquoi le client le plus à risque risque-t-il de partir ?", agents: "Données · Explication" },
    ],
  },
  {
    level: "Complète",
    hint: "toute l'équipe",
    questions: [
      {
        text: "Pour le client le plus à risque : sa fiche, son score, ce qui l'explique et l'action de rétention à lui proposer",
        agents: "Données · Profil · Prédiction · Explication · Conseil",
      },
      {
        text: "Quelles stratégies pour les clients sensibles au prix ? Applique-les au client le plus prioritaire et rédige-lui un email de rétention",
        agents: "Stratégie · Données · Conseil · Email",
      },
    ],
  },
];
const DEMO_QUESTION = "Pourquoi la troisième risque de partir ?";

const today = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

type Status = "loading" | "ok" | "missing_key" | "unreachable" | "demo";
type Running = { turnId: number; controller: AbortController; requestId: string | null };

/** ?demo=normal|retry|fail|timeout (or VITE_DEMO=1) replays the maquette's scenarios without the API. */
function demoScenario(): Scenario | null {
  const asked = new URLSearchParams(window.location.search).get("demo") ?? (import.meta.env.VITE_DEMO ? "normal" : null);
  if (asked === null) return null;
  return asked in SCENARIOS ? (asked as Scenario) : "normal";
}

const LAYOUT_KEY = "workshop-layout";
const newChatId = () => `chat-${Date.now()}`;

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

const errorMessage = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);
const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

export default function App() {
  const [demo] = useState(demoScenario);
  const [status, setStatus] = useState<Status>(demo ? "demo" : "loading");
  const [chats, setChats] = useState<Chat[]>(() =>
    demo
      ? [{ id: "demo", conversationId: null, updatedAt: Date.now(), turns: [{ id: 1, question: TOP_QUESTION, events: topTenEvents(), startedAt: 0 }] }]
      : restore(localStorage.getItem(CHATS_KEY)),
  );
  const [currentId, setCurrentId] = useState(() => (demo ? "demo" : newChatId()));
  const current = useRef(currentId);
  current.current = currentId;
  const chatsNow = useRef(chats);
  chatsNow.current = chats;
  const turns = chats.find((chat) => chat.id === currentId)?.turns ?? [];
  const recent = [...chats].sort((a, b) => b.updatedAt - a.updatedAt);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [focus, setFocus] = useState<Focus>({ agent: null });
  const [layout, setLayout] = useState<Layout>(() => (localStorage.getItem(LAYOUT_KEY) === "modal" ? "modal" : "panel"));
  const wide = useWide();
  const running = useRef<Running | null>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    ready(controller.signal)
      .then((health) => setStatus(health.llm === "ok" ? "ok" : "missing_key"))
      .catch((error) => {
        if (!isAbort(error)) setStatus("unreachable");
      });
    return () => controller.abort();
  }, [demo]);

  useEffect(() => () => running.current?.controller.abort(), []);

  // Saved once the stream pauses, not on every token.
  useEffect(() => {
    if (demo) return;
    const timer = setTimeout(() => localStorage.setItem(CHATS_KEY, store(chats)), 500);
    return () => clearTimeout(timer);
  }, [chats, demo]);

  const ask = useCallback(
    (question: string) => {
      const text = question.trim();
      if (!text || running.current) return;
      const id = Date.now();
      const startedAt = performance.now();
      const controller = new AbortController();
      const now = () => Math.round((performance.now() - startedAt) / 10) / 100;
      const chatId = current.current;
      const update = (change: (chat: Chat) => Chat) =>
        setChats((all) =>
          all.some((chat) => chat.id === chatId)
            ? all.map((chat) => (chat.id === chatId ? change(chat) : chat))
            : [change({ id: chatId, turns: [], conversationId: null, updatedAt: Date.now() }), ...all],
        );
      const onTurn = (change: (turn: Turn) => Turn) => update((chat) => ({ ...chat, turns: chat.turns.map((turn) => (turn.id === id ? change(turn) : turn)) }));
      const push = (event: StreamEvent) => onTurn((turn) => ({ ...turn, events: [...turn.events, event] }));
      // When the stream ends without saying how (network cut, abort), the turn still gets an ending.
      const end = (event: StreamEvent) => onTurn((turn) => (turn.events.some(isEnd) ? turn : { ...turn, events: [...turn.events, event] }));

      running.current = { turnId: id, controller, requestId: null };
      update((chat) => ({ ...chat, updatedAt: Date.now(), turns: [...chat.turns, { id, question: text, events: [], startedAt }] }));
      setBusy(true);
      setOpenId((open) => (open === null ? null : id));

      const source = demo
        ? playDemo(scenarioEvents(demo), push, controller.signal)
        : chatStream(
            text,
            chatsNow.current.find((chat) => chat.id === chatId)?.conversationId ?? null,
            (event) => {
              if (running.current && !running.current.requestId) running.current.requestId = event.request_id ?? null;
              const conversationId = event.type === "answer" ? event.conversation_id : undefined;
              if (conversationId) update((chat) => ({ ...chat, conversationId }));
              push(event);
            },
            controller.signal,
          );
      source
        .then(() => end(controller.signal.aborted ? { type: "cancelled", t: now() } : { type: "error", code: "interrupted", message: INTERRUPTED, t: now() }))
        .catch((error) =>
          end(
            isAbort(error)
              ? { type: "cancelled", t: now() }
              : { type: "error", code: "failed", message: errorMessage(error, "La réponse n'a pas pu être obtenue."), t: now() },
          ),
        )
        .finally(() => {
          running.current = null;
          setBusy(false);
        });
    },
    [demo],
  );

  /** "Arrêter": the backend cancels the agents and ends the stream; the browser gives up waiting after 3 s. */
  const stop = useCallback(() => {
    const current = running.current;
    if (!current) return;
    if (!current.requestId) {
      current.controller.abort();
      return;
    }
    cancelRequest(current.requestId).catch(() => current.controller.abort());
    setTimeout(() => current.controller.abort(), 3000);
  }, []);

  const open = useCallback((turnId: number, target?: Focus) => {
    setOpenId(turnId);
    setFocus(target ?? { agent: null });
  }, []);
  const closeWorkshop = useCallback(() => setOpenId(null), []);
  const chooseLayout = useCallback((next: Layout) => {
    setLayout(next);
    localStorage.setItem(LAYOUT_KEY, next);
  }, []);
  const openTurn = turns.find((turn) => turn.id === openId) ?? null;
  const docked = !!openTurn && layout === "panel" && wide;

  const newChat = useCallback(() => {
    setCurrentId(newChatId());
    setOpenId(null);
    setInput("");
  }, []);
  const pickChat = useCallback((id: string) => {
    setCurrentId(id);
    setOpenId(null);
  }, []);

  const edit = useCallback((question: string) => {
    setInput(question);
    field.current?.focus();
  }, []);

  // The demo plays its scenario on arrival (a timer, so React's double mount in development starts it once).
  useEffect(() => {
    if (!demo) return;
    const timer = setTimeout(() => ask(DEMO_QUESTION), 300);
    return () => clearTimeout(timer);
  }, [demo, ask]);

  const composer = (
    <Composer
      inputRef={field}
      value={input}
      onChange={setInput}
      busy={busy}
      landing={!turns.length}
      onStop={stop}
      onSubmit={() => {
        ask(input);
        setInput("");
      }}
    />
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col">
        <header className="grid grid-cols-2 items-center gap-x-6 gap-y-2 border-b border-line px-6 py-4 sm:grid-cols-[1fr_auto_1fr] lg:px-8">
          <p className="col-span-2 text-center font-serif text-2xl font-semibold tracking-[-0.01em] sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:text-[28px]">
            Churn Retention <span className="font-normal italic">AI Agents</span>
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:col-start-1 sm:row-start-1">
            {chats.length > 0 || turns.length > 0 ? (
              <ChatMenu chats={recent} currentId={currentId} locked={busy} canStart={turns.length > 0} onNew={newChat} onPick={pickChat} />
            ) : (
              <p className="text-[15px] text-muted first-letter:uppercase">{today}</p>
            )}
          </div>
          <StatusLine status={status} scenario={demo} />
        </header>

        {status === "missing_key" && (
          <p role="alert" className="border-b border-[#EED9B5] bg-warn-bg px-6 py-3 text-center text-[15px] text-warn">
            {NO_KEY_MESSAGE} Ajoutez ANTHROPIC_API_KEY dans .env, puis relancez l'API.
          </p>
        )}

        {!turns.length ? (
          <Landing composer={composer} onAsk={ask} disabled={busy} chats={recent} currentId={currentId} onPick={pickChat} />
        ) : (
          <main className={cn("flex flex-1 flex-col transition-[padding] duration-200", docked && "pr-[640px]")}>
            <div className="flex-1 px-4 pb-6 pt-7 sm:px-6">
              <div className="mx-auto w-full max-w-[900px]">
                <Conversation turns={turns} openId={openId} openSource={focus.source ?? null} onAsk={ask} onStop={stop} onEdit={edit} onOpen={open} />
              </div>
            </div>
            <div className="sticky bottom-0 border-t border-line bg-surface px-4 py-3 sm:px-6">
              <div className="mx-auto max-w-[900px]">{composer}</div>
            </div>
          </main>
        )}
        {openTurn && (
          <Workshop
            turn={openTurn}
            layout={layout}
            canDock={wide}
            onLayout={chooseLayout}
            onClose={closeWorkshop}
            focus={focus}
            onFocus={setFocus}
          />
        )}
      </div>
    </MotionConfig>
  );
}

function StatusLine({ status, scenario }: { status: Status; scenario: Scenario | null }) {
  const [dot, text] = {
    loading: ["bg-line-strong", "Connexion…"],
    ok: ["bg-ok", "Claude Haiku · 9 agents prêts"],
    missing_key: ["bg-risk-high", "Clé Claude absente"],
    unreachable: ["bg-risk-high", "API injoignable"],
    demo: ["bg-flow-call", `Mode démo, sans API · ${scenario ? SCENARIOS[scenario] : ""}`],
  }[status];
  return (
    <p className="flex items-center justify-self-end gap-2 text-sm text-muted sm:col-start-3 sm:row-start-1">
      <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", dot)} />
      {text}
    </p>
  );
}

type LandingProps = {
  composer: JSX.Element;
  onAsk: (text: string) => void;
  disabled: boolean;
  chats: Chat[];
  currentId: string;
  onPick: (id: string) => void;
};

function Landing({ composer, onAsk, disabled, chats, currentId, onPick }: LandingProps) {
  return (
    <main className="flex flex-1 flex-col items-center px-5 pb-16 pt-[10vh]">
      <div className="flex w-full max-w-[920px] flex-col gap-7">
        <div className="text-center">
          <h1 className="text-balance font-serif text-[40px] font-normal leading-tight tracking-[-0.02em] sm:text-[48px]">Que veux-tu savoir aujourd'hui ?</h1>
          <p className="mx-auto mt-3 max-w-[52ch] text-[17px] text-muted">
            Pose ta question. Le Superviseur répartit le travail entre les agents, et tu peux suivre leur déroulé en direct.
          </p>
        </div>
        {composer}
        <section aria-labelledby="examples" className="flex flex-col gap-3">
          <h2 id="examples" className="sr-only">
            Questions d'exemple, de la plus simple à la plus complète
          </h2>
          {SUGGESTIONS.map((group, index) => (
            <div key={group.level} className="grid gap-x-4 gap-y-2 sm:grid-cols-[132px_1fr]">
              <p className="flex items-baseline gap-2 pt-3 sm:flex-col sm:gap-0.5">
                <span className="text-sm font-semibold text-ink">
                  <span aria-hidden="true" className="mr-1.5 tracking-[2px] text-flow-call">
                    {"●".repeat(index + 1)}
                    <span className="text-line-strong">{"●".repeat(2 - index)}</span>
                  </span>
                  {group.level}
                </span>
                <span className="text-[13px] text-muted">{group.hint}</span>
              </p>
              <ul className="grid gap-2 sm:grid-cols-2">
                {group.questions.map((question) => (
                  <li key={question.text} className="flex">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onAsk(question.text)}
                      className="flex min-h-11 w-full flex-col items-start gap-1 rounded-item border border-[#D8CFC1] bg-surface px-4 py-3 text-left transition-colors hover:border-line-strong hover:bg-paper-soft disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="text-[15px] leading-snug">{question.text}</span>
                      <span className="text-[12.5px] text-muted">{question.agents}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
        {chats.length > 0 && (
          <section aria-labelledby="recent" className="mt-2 border-t border-line pt-6">
            <h2 id="recent" className="mb-2 text-sm font-semibold text-[#4A453E]">
              Reprendre une conversation
            </h2>
            <ChatList chats={chats.slice(0, 5)} currentId={currentId} locked={disabled} onPick={onPick} />
          </section>
        )}
        <section aria-labelledby="team" className="mt-6 border-t border-line pt-6">
          <h2 id="team" className="text-sm font-semibold text-[#4A453E]">
            L'équipe, sur Claude Haiku
          </h2>
          <dl className="mt-3 grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
            {[SUP, ...SPECIALISTS].map((id) => (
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

type ComposerProps = {
  inputRef: RefObject<HTMLInputElement>;
  value: string;
  onChange: (value: string) => void;
  busy: boolean;
  landing: boolean;
  onSubmit: () => void;
  onStop: () => void;
};

function Composer({ inputRef, value, onChange, busy, landing, onSubmit, onStop }: ComposerProps) {
  const [voiceError, setVoiceError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!value.trim() || busy) return;
    onSubmit();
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
          ref={inputRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={landing ? "Ex. : les 10 clients les plus à risque…" : "Continue la conversation…"}
          autoComplete="off"
          autoFocus={landing}
          className={cn(
            "min-w-0 flex-1 rounded-item border border-line-strong bg-paper px-4 text-[16px] placeholder:text-muted focus:border-action",
            landing ? "min-h-[60px] text-[17px]" : "min-h-12",
          )}
        />
        <VoiceButton
          disabled={busy}
          onError={setVoiceError}
          onText={(text) => {
            // The transcript lands in the field so the advisor can check it before sending.
            onChange(text);
            inputRef.current?.focus();
          }}
        />
        {busy ? (
          <Button type="button" variant="dark" onClick={onStop}>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <rect x="2" y="2" width="8" height="8" rx="1.5" fill="currentColor" />
            </svg>
            Arrêter
          </Button>
        ) : (
          <Button type="submit" variant="dark" disabled={!value.trim()}>
            Demander
          </Button>
        )}
      </div>
    </form>
  );
}
