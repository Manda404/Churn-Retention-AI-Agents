import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

import { rowsFromResponse, type ChatResponse } from "@/api";
import { Button } from "@/components/ui/button";
import { fullName, plainText } from "@/lib/customer";

/** Body of a /chat answer: email draft, ranking, or text, plus the strategy sheets used. */
export function AnswerResult({ payload }: { payload: ChatResponse }) {
  const email = payload.response_type === "email_draft" && payload.data && !Array.isArray(payload.data) ? payload.data : null;
  const sources = Array.isArray(payload.metadata.sources) ? (payload.metadata.sources as Array<Record<string, unknown>>) : [];
  const failed = (payload.metadata.activity ?? []).some((step) => step.status === "failed");
  const ranking = payload.business_type === "customer_ranking" ? rowsFromResponse(payload).map(fullName) : [];

  return (
    <div className="flex flex-col gap-5">
      {email ? (
        <EmailDraft subject={String(email.subject ?? "")} body={String(email.body ?? "")} />
      ) : ranking.length ? (
        <p className="font-serif text-lg leading-snug">
          Commencez par {ranking[0]}
          {ranking.length > 1 && `, puis ${ranking.slice(1, 3).join(" et ")}`}.
        </p>
      ) : (
        <p className={failed ? "rounded-item bg-warn-bg px-4 py-3 text-warn" : "whitespace-pre-line leading-relaxed"}>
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
    <div className="rounded-card border border-line bg-surface">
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
