import { useCallback, useEffect, useRef, useState } from "react";
import { MotionConfig, motion } from "framer-motion";

import { chat, chatStream, customerProfile, rowsFromResponse, type AgentEvent } from "@/api";
import { AgentRun, type Run } from "@/components/AgentRun";
import { ClientList } from "@/components/ClientList";
import { CustomerFile } from "@/components/CustomerFile";
import { Button } from "@/components/ui/button";
import { VoiceButton } from "@/components/VoiceButton";
import { fullName, str, type Row } from "@/lib/customer";
import { cn } from "@/lib/utils";

// shortcut: the worklist comes through the agent chat with a fixed prompt; add a GET /customers/priority endpoint if it gets slow.
const WORKLIST_PROMPT = "Donne-moi les 10 clients les plus susceptibles de churn.";
const CUSTOMER_ID = /\bCUST[_-]\d+\b/i;

type Preset = { label: string; question: (name: string) => string; send?: string; limit?: string; missingHistory?: boolean };

// The profile carries no gender, so questions stay neutral rather than guessing from the first name.
// shortcut: each `limit` is the backend gap found in the 2026-12-15 analysis; delete it once that fix ships.
const PRESETS: Preset[] = [
  {
    label: "Pourquoi ce risque de départ ?",
    question: (name) => `Pourquoi ${name} risque de partir, et que dois-je lui proposer ?`,
    limit: "la partie « que dois-je lui proposer ? » n'est pas traitée. « proposer » n'est pas un mot-clé : la question est classée en explication seulement.",
  },
  { label: "Quelle offre lui proposer ?", question: (name) => `Quelle offre proposer à ${name}, et avec quel budget ?` },
  {
    label: "Offres déjà faites ?",
    question: (name) => `Quelles offres a-t-on déjà faites à ${name} ?`,
    limit: "ce n'est pas l'historique demandé. Aucun agent ne lit encore les offres passées : l'agent Historique offres est à créer.",
    missingHistory: true,
  },
  {
    label: "Rédige l'email",
    question: (name) => `Rédige l'email de relance pour ${name}.`,
    limit: "le brouillon vient d'un modèle fixe, rédigé en anglais.",
  },
  {
    label: "Qui appeler en premier ?",
    question: () => "Qui dois-je appeler en premier aujourd'hui ?",
    send: WORKLIST_PROMPT,
    limit: "la question d'origine n'est pas reconnue par le routage. L'interface envoie à la place une phrase qu'il comprend.",
  },
];

const today = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function isAbort(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

export default function App() {
  const [clients, setClients] = useState<Row[] | null>(null);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [profile, setProfile] = useState<Row | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const profileAbort = useRef<AbortController | null>(null);
  const askAbort = useRef<AbortController | null>(null);
  const lastAsk = useRef<Omit<Run, "id" | "events"> | null>(null);

  const selectClient = useCallback((id: string) => {
    profileAbort.current?.abort();
    askAbort.current?.abort();
    const controller = new AbortController();
    profileAbort.current = controller;
    setSelectedId(id);
    setProfile(null);
    setProfileError(null);
    setRun(null);
    customerProfile(id, controller.signal)
      .then((payload) => {
        const row = rowsFromResponse(payload)[0];
        if (row) setProfile(row);
        else setProfileError(payload.answer || "profil introuvable.");
      })
      .catch((error) => {
        if (!isAbort(error)) setProfileError(errorMessage(error, "erreur inconnue."));
      });
  }, []);

  const loadClients = useCallback(() => {
    setClients(null);
    setClientsError(null);
    chat(WORKLIST_PROMPT, 10)
      .then((payload) => {
        const rows = rowsFromResponse(payload).filter((row) => str(row, "customer_id"));
        const failed = payload.metadata.activity?.some((step) => step.status === "failed");
        if (failed && !rows.length) {
          setClientsError("La liste des clients prioritaires est indisponible : la base de données ne répond pas.");
          return;
        }
        setClients(rows);
        if (rows.length) selectClient(str(rows[0], "customer_id"));
      })
      .catch((error) => setClientsError(errorMessage(error, "La liste des clients n'a pas pu être chargée.")));
  }, [selectClient]);

  useEffect(() => {
    loadClients();
    return () => {
      profileAbort.current?.abort();
      askAbort.current?.abort();
    };
  }, [loadClients]);

  const start = useCallback((request: Omit<Run, "id" | "events">) => {
    askAbort.current?.abort();
    const controller = new AbortController();
    askAbort.current = controller;
    lastAsk.current = request;
    const id = Date.now();
    const push = (event: AgentEvent) =>
      setRun((current) => (current?.id === id ? { ...current, events: [...current.events, event] } : current));
    setInput("");
    setRun({ ...request, id, events: [] });
    setStreaming(true);
    chatStream(
      request.sent,
      10,
      (event) => {
        if (event.type === "return" && event.from === "LLMRouter") setLlmError(event.message.match(/HTTP (\d{3})/)?.[1] ?? null);
        push(event);
      },
      controller.signal,
    )
      .then(() =>
        setRun((current) =>
          current?.id === id && !current.events.some((e) => e.type === "answer" || e.type === "error")
            ? { ...current, events: [...current.events, { type: "error", message: "La réponse a été interrompue." }] }
            : current,
        ),
      )
      .catch((error) => {
        if (!isAbort(error)) push({ type: "error", message: errorMessage(error, "La réponse n'a pas pu être obtenue.") });
      })
      .finally(() => {
        if (askAbort.current === controller) setStreaming(false);
      });
  }, []);

  const ask = useCallback(
    (question: string) => {
      const text = question.trim();
      if (!text) return;
      // The selected client is always explicit in the request, never guessed from pronouns.
      start({ question: text, sent: selectedId && !CUSTOMER_ID.test(text) ? `${text} (${selectedId})` : text });
    },
    [selectedId, start],
  );

  function stop() {
    askAbort.current?.abort();
    setStreaming(false);
    setRun(null);
    setInput(lastAsk.current?.question ?? "");
  }

  const listRow = clients?.find((row) => str(row, "customer_id") === selectedId);
  const customer = listRow ? { ...listRow, ...(profile ?? {}) } : profile;
  const busy = streaming;
  const firstName = str(customer, "first_name") || (customer ? fullName(customer) : "");

  function askPreset(preset: Preset) {
    const question = preset.question(firstName || selectedId || "ce client");
    start({
      question,
      sent: preset.send ?? (selectedId ? `${question} (${selectedId})` : question),
      limit: preset.limit,
      missingHistory: preset.missingHistory,
    });
  }
  const dataOk = clients !== null && !clientsError;

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col">
        <header className="grid grid-cols-2 items-center gap-x-6 gap-y-2 border-b border-line px-6 py-4 sm:grid-cols-[1fr_auto_1fr] lg:px-8">
          <p className="col-span-2 text-center font-serif text-2xl font-semibold tracking-[-0.01em] sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:text-[32px]">
            Churn Retention <span className="font-normal italic">AI Agents</span>
          </p>
          <p className="text-[15px] text-muted first-letter:uppercase sm:col-start-1 sm:row-start-1">
            {today}
            {clients && ` · ${clients.length} client${clients.length > 1 ? "s" : ""} à contacter`}
          </p>
          <p className="flex items-center justify-self-end gap-2 text-sm text-muted sm:col-start-3 sm:row-start-1">
            <span
              aria-hidden="true"
              className={cn("h-2 w-2 rounded-full", clientsError ? "bg-risk-high" : dataOk ? "bg-ok" : "bg-line-strong")}
            />
            {clientsError ? "Données indisponibles" : dataOk ? "Données à jour" : "Connexion…"}
          </p>
        </header>

        <div className="flex flex-1 flex-col lg:flex-row">
          <ClientList clients={clients} error={clientsError} selectedId={selectedId} onSelect={selectClient} onRetry={loadClients} />

          {run ? (
            <AgentRun
              run={run}
              customer={customer}
              llmError={llmError}
              onBack={() => setRun(null)}
              onRetry={() => lastAsk.current && start(lastAsk.current)}
            />
          ) : (
            <main className="flex min-w-0 flex-1 flex-col gap-10 px-6 py-8 lg:px-12 lg:py-10">
              <div className="w-full max-w-[1040px]">
                {customer ? (
                  <motion.div
                    key={selectedId}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <CustomerFile
                      customer={customer}
                      partial={!profile && !profileError}
                      profileError={profileError}
                      busy={busy}
                      onAsk={ask}
                      onRetryProfile={() => selectedId && selectClient(selectedId)}
                    />
                  </motion.div>
                ) : (
                  !clientsError && clients?.length !== 0 && <p className="text-muted">Chargement des clients prioritaires…</p>
                )}
              </div>
            </main>
          )}
        </div>

        <form
          className="sticky bottom-0 flex flex-col gap-3 border-t border-line bg-surface px-4 py-3 sm:px-6 sm:py-4 lg:px-8"
          onSubmit={(event) => {
            event.preventDefault();
            ask(input);
          }}
        >
          <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
            <span className="mr-1 shrink-0 text-sm text-muted">Pour commencer :</span>
            {PRESETS.map((preset) => {
              const pressed = run?.question === preset.question(firstName || selectedId || "ce client");
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={pressed}
                  disabled={!selectedId && !preset.send}
                  onClick={() => askPreset(preset)}
                  className={cn(
                    "min-h-10 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                    pressed ? "border-ink bg-ink text-surface" : "border-[#D8CFC1] bg-paper hover:border-line-strong hover:bg-surface",
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          {voiceError && (
            <p role="alert" className="rounded-item bg-warn-bg px-3 py-2 text-sm text-warn">
              {voiceError}
            </p>
          )}
          <div className="flex items-center gap-3">
            <label htmlFor="ask" className="sr-only shrink-0 text-[15px] text-muted sm:not-sr-only">
              {firstName ? `Une question sur ${firstName} ?` : "Votre question"}
            </label>
            <input
              id="ask"
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ex. : quelle offre lui proposer ?"
              autoComplete="off"
              className="min-h-11 min-w-0 flex-1 rounded-item border border-line-strong bg-paper px-4 text-[15px] placeholder:text-muted focus:border-action"
            />
            <VoiceButton
              disabled={busy}
              onError={setVoiceError}
              onText={(text) => {
                // The transcript lands in the field so the advisor can check it before sending.
                setInput(text);
                inputRef.current?.focus();
              }}
            />
            {busy ? (
              <Button type="button" variant="dark" onClick={stop}>Arrêter</Button>
            ) : (
              <Button type="submit" variant="dark" disabled={!input.trim()}>Demander</Button>
            )}
          </div>
        </form>
      </div>
    </MotionConfig>
  );
}
