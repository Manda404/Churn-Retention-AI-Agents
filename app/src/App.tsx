import { useCallback, useEffect, useRef, useState } from "react";
import { MotionConfig, motion } from "framer-motion";

import { chat, customerProfile, rowsFromResponse } from "@/api";
import { AnswerPanel, type Answer } from "@/components/AnswerPanel";
import { ClientList } from "@/components/ClientList";
import { CustomerFile } from "@/components/CustomerFile";
import { Button } from "@/components/ui/button";
import { fullName, str, type Row } from "@/lib/customer";
import { cn } from "@/lib/utils";

// shortcut: the worklist comes through the agent chat with a fixed prompt; add a GET /customers/priority endpoint if it gets slow.
const WORKLIST_PROMPT = "Donne-moi les 10 clients les plus susceptibles de churn.";
const CUSTOMER_ID = /\bCUST[_-]\d+\b/i;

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
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [input, setInput] = useState("");
  const profileAbort = useRef<AbortController | null>(null);
  const askAbort = useRef<AbortController | null>(null);
  const lastPrompt = useRef("");

  const selectClient = useCallback((id: string) => {
    profileAbort.current?.abort();
    askAbort.current?.abort();
    const controller = new AbortController();
    profileAbort.current = controller;
    setSelectedId(id);
    setProfile(null);
    setProfileError(null);
    setAnswer(null);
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

  const ask = useCallback(
    (question: string) => {
      const text = question.trim();
      if (!text) return;
      askAbort.current?.abort();
      const controller = new AbortController();
      askAbort.current = controller;
      lastPrompt.current = text;
      setInput("");
      setAnswer({ status: "loading", question: text });
      // The selected client is always explicit in the request, never guessed from pronouns.
      const message = selectedId && !CUSTOMER_ID.test(text) ? `${text} (${selectedId})` : text;
      chat(message, 10, controller.signal)
        .then((payload) => setAnswer({ status: "done", question: text, payload }))
        .catch((error) => {
          if (isAbort(error)) return;
          setAnswer({ status: "error", question: text, message: errorMessage(error, "La réponse n'a pas pu être obtenue.") });
        });
    },
    [selectedId],
  );

  function stop() {
    askAbort.current?.abort();
    setAnswer(null);
    setInput(lastPrompt.current);
  }

  const listRow = clients?.find((row) => str(row, "customer_id") === selectedId);
  const customer = listRow ? { ...listRow, ...(profile ?? {}) } : profile;
  const busy = answer?.status === "loading";
  const firstName = str(customer, "first_name") || (customer ? fullName(customer) : "");
  const dataOk = clients !== null && !clientsError;

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col">
        <header className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line px-6 py-4 lg:px-8">
          <p className="font-serif text-lg font-semibold">
            Churn Retention <span className="font-normal italic">AI Agents</span>
          </p>
          <p className="text-[15px] text-muted first-letter:uppercase">
            {today}
            {clients && ` · ${clients.length} client${clients.length > 1 ? "s" : ""} à contacter`}
          </p>
          <p className="ml-auto flex items-center gap-2 text-sm text-muted">
            <span
              aria-hidden="true"
              className={cn("h-2 w-2 rounded-full", clientsError ? "bg-risk-high" : dataOk ? "bg-ok" : "bg-line-strong")}
            />
            {clientsError ? "Données indisponibles" : dataOk ? "Données à jour" : "Connexion…"}
          </p>
        </header>

        <div className="flex flex-1 flex-col lg:flex-row">
          <ClientList clients={clients} error={clientsError} selectedId={selectedId} onSelect={selectClient} onRetry={loadClients} />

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
              {answer && (
                <div className="mt-10">
                  <AnswerPanel answer={answer} onStop={stop} onRetry={() => ask(lastPrompt.current)} />
                </div>
              )}
            </div>
          </main>
        </div>

        <form
          className="sticky bottom-0 flex items-center gap-3 border-t border-line bg-surface px-4 py-3 sm:px-6 sm:py-4 lg:px-8"
          onSubmit={(event) => {
            event.preventDefault();
            ask(input);
          }}
        >
          <label htmlFor="ask" className="sr-only shrink-0 text-[15px] text-muted sm:not-sr-only">
            {firstName ? `Une question sur ${firstName} ?` : "Votre question"}
          </label>
          <input
            id="ask"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Ex. : quelle offre lui proposer ?"
            autoComplete="off"
            className="min-h-11 min-w-0 flex-1 rounded-item border border-line-strong bg-paper px-4 text-[15px] placeholder:text-muted focus:border-action"
          />
          {busy ? (
            <Button type="button" variant="dark" onClick={stop}>Arrêter</Button>
          ) : (
            <Button type="submit" variant="dark" disabled={!input.trim()}>Demander</Button>
          )}
        </form>
      </div>
    </MotionConfig>
  );
}
