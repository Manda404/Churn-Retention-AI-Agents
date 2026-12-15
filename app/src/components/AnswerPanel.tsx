import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, CircleDashed, Copy, Loader2 } from "lucide-react";

import type { ActivityItem, ChatResponse } from "@/api";
import { Button } from "@/components/ui/button";
import { stepLabel } from "@/lib/labels";
import { plainText } from "@/lib/customer";
import { formatInteger } from "@/lib/utils";

export type Answer =
  | { status: "loading"; question: string }
  | { status: "error"; question: string; message: string }
  | { status: "done"; question: string; payload: ChatResponse };

type Props = { answer: Answer; onStop: () => void; onRetry: () => void };

export function AnswerPanel({ answer, onStop, onRetry }: Props) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
  }, [answer.status, answer.question]);

  return (
    <section ref={ref} aria-label="Réponse des agents" aria-live="polite" aria-busy={answer.status === "loading"} className="scroll-mt-6 border-t border-line pt-8">
      <p className="text-[15px] text-muted">
        Vous : <span className="text-ink">{answer.question}</span>
      </p>

      {answer.status === "loading" && (
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-action motion-reduce:animate-none" aria-hidden="true" />
            Les agents préparent la réponse…
          </span>
          <Button variant="ghost" onClick={onStop}>Arrêter</Button>
        </div>
      )}

      {answer.status === "error" && (
        <div role="alert" className="mt-5 flex flex-wrap items-center gap-3 rounded-item bg-warn-bg px-4 py-3 text-warn">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{answer.message}</span>
          <Button variant="outline" onClick={onRetry}>Réessayer</Button>
        </div>
      )}

      {answer.status === "done" && <Result payload={answer.payload} />}
    </section>
  );
}

function Result({ payload }: { payload: ChatResponse }) {
  const email = payload.response_type === "email_draft" && payload.data && !Array.isArray(payload.data) ? payload.data : null;
  const sources = Array.isArray(payload.metadata.sources) ? (payload.metadata.sources as Array<Record<string, unknown>>) : [];
  const activity = payload.metadata.activity ?? [];
  const failed = activity.some((step) => step.status === "failed");

  return (
    <div className="mt-5 flex flex-col gap-6">
      {email ? (
        <EmailDraft subject={String(email.subject ?? "")} body={String(email.body ?? "")} />
      ) : (
        <p className={failed ? "max-w-[68ch] rounded-item bg-warn-bg px-4 py-3 text-warn" : "max-w-[68ch] whitespace-pre-line leading-relaxed"}>
          {plainText(payload.answer)}
        </p>
      )}

      {sources.length > 0 && (
        <div>
          <h3 className="text-sm text-muted">Fiches stratégie utilisées</h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {sources.slice(0, 4).map((source) => (
              <li key={String(source.document_id ?? source.title)} className="rounded-btn border border-line bg-surface px-3 py-1.5 text-sm">
                {String(source.title ?? source.document_id)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Trace activity={activity} latencyMs={typeof payload.metadata.latency_ms === "number" ? payload.metadata.latency_ms : null} />
    </div>
  );
}

function EmailDraft({ subject, body }: { subject: string; body: string }) {
  const [text, setText] = useState(body);
  const [copied, setCopied] = useState(false);

  useEffect(() => setText(body), [body]);

  async function copy() {
    await navigator.clipboard.writeText(`Objet : ${subject}\n\n${text}`);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="max-w-[760px] rounded-card border border-line bg-surface">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3 text-sm text-muted">
        <span>Brouillon d'email</span>
        <span className="ml-auto rounded-full bg-warn-bg px-2.5 py-0.5 text-warn">À relire avant envoi</span>
      </div>
      <div className="px-5 py-4">
        <p className="font-semibold">Objet : {subject}</p>
        <label htmlFor="email-body" className="sr-only">Texte de l'email</label>
        <textarea
          id="email-body"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={Math.min(14, text.split("\n").length + 1)}
          className="mt-3 w-full resize-y rounded-btn border border-transparent bg-transparent p-0 leading-relaxed outline-none hover:border-line focus:border-line-strong focus:p-2"
        />
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line px-5 py-3">
        <Button variant="outline" onClick={copy}>
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {copied ? "Copié" : "Copier"}
        </Button>
        {text !== body && (
          <Button variant="ghost" onClick={() => setText(body)}>Revenir au texte proposé</Button>
        )}
      </div>
    </div>
  );
}

function Trace({ activity, latencyMs }: { activity: ActivityItem[]; latencyMs: number | null }) {
  if (!activity.length) return null;
  const agents = new Set(activity.map((step) => step.agent)).size;

  return (
    <details className="group border-t border-line pt-3 text-sm text-muted">
      <summary className="cursor-pointer list-none hover:text-ink">
        Préparé par {agents} agent{agents > 1 ? "s" : ""} en {activity.length} étape{activity.length > 1 ? "s" : ""}
        {latencyMs !== null && ` · ${formatInteger(latencyMs)} ms`}
        <span className="ml-1 underline group-open:hidden">voir comment</span>
        <span className="ml-1 hidden underline group-open:inline">masquer</span>
      </summary>
      <ol className="mt-3 flex flex-col gap-2">
        {activity.map((step) => (
          <li key={step.id} className="flex items-center gap-2 text-ink">
            <StepIcon status={step.status} />
            {stepLabel(step.business_label)}
            {step.status === "failed" && <span className="text-warn">· a échoué</span>}
            {step.status === "skipped" && <span className="text-muted">· ignorée</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}

function StepIcon({ status }: { status: ActivityItem["status"] }) {
  if (status === "completed") return <Check className="h-4 w-4 text-ok" aria-label="terminée" />;
  if (status === "failed") return <AlertTriangle className="h-4 w-4 text-warn" aria-label="échec" />;
  if (status === "running") return <Loader2 className="h-4 w-4 animate-spin text-action" aria-label="en cours" />;
  return <CircleDashed className="h-4 w-4 text-muted" aria-label="en attente" />;
}
