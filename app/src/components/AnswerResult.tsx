import { useEffect, useId, useState } from "react";
import { AlertTriangle, Check, Copy } from "lucide-react";

import type { AgentAnswer, Attachment, Row } from "@/api";
import { Button } from "@/components/ui/button";
import { fullName, num, plainText, str } from "@/lib/customer";
import { actionLabel, channelLabel, priorityLabel, regionLabel, segmentLabel } from "@/lib/labels";
import { cn, formatInteger, formatMoney, formatPercent } from "@/lib/utils";

/** One answer from the supervisor: its text, then the tools' data exactly as they returned it. */
export function AnswerResult({ answer, onAsk }: { answer: AgentAnswer; onAsk: (text: string) => void }) {
  return (
    <div className="flex flex-col gap-4">
      {answer.partial && (
        <p className="flex items-center gap-2 rounded-item bg-warn-bg px-3 py-2 text-sm text-warn">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          Réponse partielle : les agents n'ont pas pu tout terminer à temps.
        </p>
      )}
      <p className="whitespace-pre-line text-[16px] leading-relaxed">{plainText(answer.answer)}</p>
      {answer.attachments.map((attachment, index) => (
        <AttachmentView key={`${attachment.kind}-${index}`} attachment={attachment} onAsk={onAsk} />
      ))}
    </div>
  );
}

function AttachmentView({ attachment, onAsk }: { attachment: Attachment; onAsk: (text: string) => void }) {
  switch (attachment.kind) {
    case "table":
      return <DataTable title={attachment.title} rows={attachment.data} onAsk={onAsk} />;
    case "chart":
      return <BarChart title={attachment.title} {...attachment.data} />;
    case "profile":
      return <Profile title={attachment.title} row={attachment.data} />;
    case "sources":
      return (
        <div>
          <h3 className="text-sm text-muted">{attachment.title}</h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {attachment.data.map((source) => (
              <li key={source.title} className="rounded-btn border border-line bg-paper-soft px-3 py-1.5 text-sm">
                {source.title}
              </li>
            ))}
          </ul>
        </div>
      );
    case "email_draft":
      return <EmailDraft subject={attachment.data.subject} body={attachment.data.body} channel={attachment.data.channel} />;
  }
}

const LABELS: Record<string, string> = {
  customer_id: "Identifiant",
  customer_segment: "Segment",
  region: "Région",
  city: "Ville",
  agency_name: "Agence",
  churn_probability: "Risque",
  avg_churn_probability: "Risque moyen",
  churn_rate: "Taux de churn",
  churn_risk_band: "Niveau",
  estimated_annual_value: "Valeur / an",
  expected_saved_value: "Valeur à sauver",
  value_at_risk: "Valeur menacée",
  priority_tier: "Priorité",
  priority_score: "Score priorité",
  recommended_action_type: "Action",
  recommended_channel: "Canal",
  clients: "Clients",
  customers_to_contact: "À contacter",
  recommendations: "Recommandations",
  split_name: "Période",
  rows: "Lignes",
  churn_rows: "Départs",
};

// Customer rankings show the essentials; aggregate tables (KPI) show every column.
const CUSTOMER_COLUMNS = ["churn_probability", "customer_segment", "region", "city", "estimated_annual_value"];

function label(column: string) {
  return LABELS[column] ?? column.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
}

function display(column: string, value: Row[string]) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") {
    if (/probability|rate/.test(column)) return formatPercent(value);
    if (/value|premium|amount/.test(column)) return formatMoney(value);
    return Number.isInteger(value) ? formatInteger(value) : value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  }
  if (column === "customer_segment") return segmentLabel(value);
  if (column === "recommended_action_type") return actionLabel(value);
  if (column === "recommended_channel") return channelLabel(value);
  if (column === "region") return regionLabel(value);
  if (column === "priority_tier") return priorityLabel(value);
  return String(value);
}

const numeric = (column: string, rows: Row[]) => rows.some((row) => typeof row[column] === "number");

function DataTable({ title, rows, onAsk }: { title: string; rows: Row[]; onAsk: (text: string) => void }) {
  if (!rows.length) return null;
  const customers = rows.every((row) => str(row, "first_name"));
  const columns = customers
    ? CUSTOMER_COLUMNS.filter((column) => column in rows[0])
    : Object.keys(rows[0]).filter((column) => !/mlflow|_id$|business_context/.test(column));

  return (
    <figure className="overflow-hidden rounded-card border border-line bg-surface">
      <figcaption className="flex items-baseline gap-2 border-b border-line px-4 py-2.5 text-sm">
        <span className="font-semibold">{title}</span>
        <span className="text-muted">· {rows.length} ligne{rows.length > 1 ? "s" : ""}</span>
      </figcaption>
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 bg-paper-soft text-left text-muted">
            <tr>
              {customers && <th className="w-10 px-3 py-2 font-normal">#</th>}
              {customers && <th className="px-3 py-2 font-normal">Client</th>}
              {columns.map((column) => (
                <th key={column} className={cn("whitespace-nowrap px-3 py-2 font-normal", numeric(column, rows) && "text-right")}>
                  {label(column)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={str(row, "customer_id") || index} className="border-t border-line">
                {customers && <td className="tnum px-3 py-2 text-muted">{index + 1}</td>}
                {customers && (
                  <td className="px-3 py-1">
                    <button
                      type="button"
                      onClick={() => onAsk(`Dossier de ${fullName(row)}`)}
                      title={`Demander le dossier de ${fullName(row)}`}
                      className="min-h-9 whitespace-nowrap text-left font-semibold text-action underline decoration-action/30 underline-offset-[3px] hover:decoration-action"
                    >
                      {fullName(row)}
                    </button>
                  </td>
                )}
                {columns.map((column) => (
                  <td key={column} className={cn("px-3 py-2", numeric(column, rows) && "tnum whitespace-nowrap text-right")}>
                    {display(column, row[column])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

function BarChart({ title, x, y, rows }: { title: string; x: string; y: string; rows: Row[] }) {
  const values = rows.map((row) => num(row, y) ?? 0);
  const max = Math.max(...values.map(Math.abs), 0) || 1;
  return (
    <figure className="rounded-card border border-line bg-surface px-4 py-3">
      <figcaption className="text-sm">
        <span className="font-semibold">{title}</span>
        <span className="text-muted"> · {label(y)} par {label(x).toLowerCase()}</span>
      </figcaption>
      <ul className="mt-3 flex flex-col gap-2">
        {rows.map((row, index) => (
          <li key={index} className="grid grid-cols-[minmax(96px,30%)_1fr_auto] items-center gap-3 text-sm">
            <span className="truncate" title={display(x, row[x])}>
              {display(x, row[x])}
            </span>
            <span className="h-3 overflow-hidden rounded-full bg-[#ECE5D9]">
              <span className="block h-full rounded-full bg-action" style={{ width: `${(Math.abs(values[index]) / max) * 100}%` }} />
            </span>
            <span className="tnum text-right">{display(y, row[y])}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

function Profile({ title, row }: { title: string; row: Row }) {
  const fields: Array<[string, string]> = [
    ["Segment", segmentLabel(row.customer_segment)],
    ["Région", regionLabel(row.region)],
    ["Agence", str(row, "agency_name")],
    ["Risque de départ", formatPercent(num(row, "churn_probability"))],
    ["Action recommandée", actionLabel(row.recommended_action_type)],
    ["Canal", channelLabel(row.recommended_channel)],
  ];
  return (
    <figure className="rounded-card border border-line bg-surface px-4 py-3">
      <figcaption className="text-sm font-semibold">{title}</figcaption>
      <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        {fields.map(([name, value]) => (
          <div key={name}>
            <dt className="text-muted">{name}</dt>
            <dd className="tnum">{value || "—"}</dd>
          </div>
        ))}
      </dl>
    </figure>
  );
}

function EmailDraft({ subject, body, channel }: { subject: string; body: string; channel: string }) {
  const id = useId();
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
        <span>Brouillon · canal {channelLabel(channel)}</span>
        <span className="ml-auto rounded-full bg-warn-bg px-2.5 py-0.5 text-warn">À valider par un conseiller</span>
      </div>
      <div className="px-5 py-4">
        <p className="font-semibold">Objet : {subject}</p>
        <label htmlFor={id} className="sr-only">Texte de l'email</label>
        <textarea
          id={id}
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
