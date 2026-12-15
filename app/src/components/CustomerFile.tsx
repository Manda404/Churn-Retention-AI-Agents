import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn, formatInteger, formatMoney, formatPercent } from "@/lib/utils";
import {
  actionLabel,
  agencyCity,
  channelLabel,
  priorityLabel,
  regionLabel,
  RISK_LABEL,
  RISK_TEXT,
  segmentLabel,
} from "@/lib/labels";
import { bandFromProbability, fullName, num, offerBudget, RISK_THRESHOLDS, str, type Row } from "@/lib/customer";

type Props = {
  customer: Row;
  /** Profile still loading: show the list row's data, keep extra sections quiet. */
  partial: boolean;
  profileError: string | null;
  busy: boolean;
  onAsk: (prompt: string) => void;
  onRetryProfile: () => void;
};

export function CustomerFile({ customer, partial, profileError, busy, onAsk, onRetryProfile }: Props) {
  const id = str(customer, "customer_id");
  const name = fullName(customer);
  const p = num(customer, "churn_probability");
  const band = bandFromProbability(p);
  const renewal = num(customer, "renewal_days_min");
  const budget = offerBudget(customer);
  const channel = str(customer, "recommended_channel");
  const premium = num(customer, "total_annual_premium");

  const context = [
    segmentLabel(str(customer, "customer_segment")),
    str(customer, "agency_name"),
    regionLabel(str(customer, "region")),
  ].filter(Boolean);

  return (
    <article aria-labelledby="customer-name" className="flex flex-col gap-10">
      <header>
        <h1 id="customer-name" className="font-serif text-[44px] font-normal leading-tight tracking-[-0.02em] sm:text-5xl">
          {name}
        </h1>
        <p className="mt-2 text-[15px] text-muted">
          <span className="tnum">{id}</span>
          {context.map((part) => ` · ${part}`)}
        </p>
      </header>

      {profileError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-item bg-warn-bg px-4 py-3 text-warn">
          <span>La fiche complète n'a pas pu être chargée : {profileError}</span>
          <Button variant="outline" onClick={onRetryProfile}>Réessayer</Button>
        </div>
      )}

      <section aria-label="Risque et valeur" className="flex flex-wrap items-end gap-x-14 gap-y-8">
        <div className="min-w-[280px] flex-1">
          <p className={cn("tnum font-serif text-[64px] leading-none tracking-[-0.02em]", RISK_TEXT[band])}>{formatPercent(p)}</p>
          <p className="mt-2 text-[15px]">
            de risque de départ · <span className={cn("font-semibold", RISK_TEXT[band])}>{RISK_LABEL[band].toLowerCase()}</span>
          </p>
          <RiskScale probability={p} />
        </div>
        <dl className="grid min-w-[280px] flex-1 grid-cols-2 gap-x-8 gap-y-5">
          <Fact label="Valeur à sauver" value={formatMoney(num(customer, "expected_saved_value"))} strong />
          <Fact label="Prime annuelle" value={partial ? "…" : formatMoney(premium)} />
          <Fact label="Priorité" value={priorityLabel(str(customer, "priority_tier"))} />
          <Fact
            label="Renouvellement"
            value={renewal === null ? (partial ? "…" : "—") : renewal <= 0 ? "Échu" : `dans ${formatInteger(renewal)} j`}
          />
        </dl>
      </section>

      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section aria-labelledby="signals-title">
          <h2 id="signals-title" className="font-serif text-2xl font-semibold tracking-[-0.01em]">
            Ce que l'on observe
          </h2>
          {partial ? (
            <p className="mt-4 text-muted">Chargement du profil…</p>
          ) : (
            <Signals customer={customer} />
          )}
        </section>

        <section aria-labelledby="reco-title" className="order-first rounded-card border border-line bg-surface p-6 xl:order-none">
          <h2 id="reco-title" className="text-sm text-muted">Ce que je recommande</h2>
          <p className="mt-2 font-serif text-[22px] leading-snug">
            {actionLabel(str(customer, "recommended_action_type")) || "Aucune action recommandée"}
            {str(customer, "action_reason") && (
              <span className="text-muted"> — motif : {reasonLabel(str(customer, "action_reason"))}</span>
            )}
          </p>
          <p className="mt-3 text-[15px] text-muted">
            {[channel && channelLabel(channel), budget !== null && `budget max ${formatMoney(budget)}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {!partial && <Consents customer={customer} channel={channel} />}
          <div className="mt-5 flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => onAsk(`Rédige-moi un email de rétention pour ${id}.`)}>
              Rédiger l'email
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => onAsk(`Quelle stratégie recommandes-tu pour ${id} ?`)}>
              Voir la stratégie
            </Button>
          </div>
        </section>
      </div>
    </article>
  );
}

function Fact({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={cn("tnum mt-0.5 text-xl font-semibold", strong && "text-action")}>{value}</dd>
    </div>
  );
}

/** Scale 0–100 %, zones from the model's configured thresholds. */
function RiskScale({ probability }: { probability: number | null }) {
  const low = RISK_THRESHOLDS.medium * 100;
  const medium = (RISK_THRESHOLDS.high - RISK_THRESHOLDS.medium) * 100;
  return (
    <div className="mt-5 max-w-[440px]" aria-hidden="true">
      <div className="relative flex h-2.5 overflow-visible rounded-full">
        <span className="h-full rounded-l-full bg-risk-low" style={{ width: `${low}%` }} />
        <span className="h-full bg-risk-medium" style={{ width: `${medium}%` }} />
        <span className="h-full flex-1 rounded-r-full bg-risk-high" />
        {probability !== null && (
          <span
            className="absolute -top-[5px] h-5 w-1 -translate-x-1/2 rounded-full bg-ink ring-2 ring-paper"
            style={{ left: `${Math.min(100, Math.max(0, probability * 100))}%` }}
          />
        )}
      </div>
      <div className="relative mt-2 h-4 text-xs text-muted">
        <span className="absolute left-0">Faible</span>
        <span className="absolute" style={{ left: `${low}%` }}>Moyen</span>
        <span className="absolute" style={{ left: `${low + medium}%` }}>Élevé</span>
      </div>
    </div>
  );
}

type Signal = { label: string; value: string; alert: boolean };

function Signals({ customer }: { customer: Row }) {
  const price = num(customer, "price_sensitivity_score");
  const loyalty = num(customer, "loyalty_score");
  const satisfaction = num(customer, "avg_satisfaction_score_12m");
  const lastContact = num(customer, "days_since_last_contact");
  const complaints = num(customer, "complaints_6m");
  const incidents = num(customer, "payment_incidents_6m");
  const tenure = num(customer, "tenure_months");

  // Alert thresholds are business heuristics for display only; the model's own drivers stay global (no local SHAP yet).
  const signals: Signal[] = [
    price !== null && { label: "Sensibilité au prix", value: `${Math.round(price * 100)} / 100`, alert: price >= 0.7 },
    satisfaction !== null && {
      label: "Satisfaction moyenne sur 12 mois",
      value: `${satisfaction.toLocaleString("fr-FR")} / 5`,
      alert: satisfaction < 3,
    },
    lastContact !== null && { label: "Dernier contact", value: `il y a ${formatInteger(lastContact)} j`, alert: lastContact > 90 },
    loyalty !== null && { label: "Score de fidélité", value: `${Math.round(loyalty * 100)} / 100`, alert: loyalty < 0.4 },
    complaints !== null && { label: "Réclamations sur 6 mois", value: formatInteger(complaints), alert: complaints > 0 },
    incidents !== null && { label: "Incidents de paiement sur 6 mois", value: formatInteger(incidents), alert: incidents > 0 },
    tenure !== null && { label: "Ancienneté", value: `${formatInteger(tenure)} mois`, alert: false },
  ].filter((s): s is Signal => Boolean(s));

  if (!signals.length) return <p className="mt-4 text-muted">Aucun signal disponible pour ce client.</p>;

  return (
    <ul className="mt-4 divide-y divide-line">
      {signals.map((s) => (
        <li key={s.label} className="flex items-baseline justify-between gap-4 py-2.5">
          <span className="flex items-center gap-2">
            {s.alert ? (
              <span className="h-2 w-2 shrink-0 rounded-full bg-risk-medium" aria-hidden="true" />
            ) : (
              <span className="h-2 w-2 shrink-0 rounded-full border border-line-strong" aria-hidden="true" />
            )}
            {s.label}
            {s.alert && <span className="sr-only"> (signal d'alerte)</span>}
          </span>
          <span className={cn("tnum shrink-0", s.alert ? "font-semibold text-risk-medium-text" : "text-muted")}>{s.value}</span>
        </li>
      ))}
    </ul>
  );
}

function Consents({ customer, channel }: { customer: Row; channel: string }) {
  const map: Array<[string, string, string]> = [
    ["consent_phone", "PHONE", "téléphone"],
    ["consent_email", "EMAIL", "email"],
    ["consent_sms", "SMS", "SMS"],
  ];
  const known = map.filter(([key]) => customer[key] !== undefined && customer[key] !== null);
  if (!known.length) return null;
  const allowed = known.filter(([key]) => customer[key] === true).map(([, , label]) => label);
  const blocked = known.find(([key, code]) => code === channel && customer[key] === false);

  return (
    <p className={cn("mt-1 text-[15px]", blocked ? "font-semibold text-warn" : "text-muted")}>
      {blocked
        ? `Attention : pas de consentement ${blocked[2]}. `
        : ""}
      {allowed.length ? `Joignable par ${allowed.join(", ")}.` : "Aucun consentement de contact."}
    </p>
  );
}

function reasonLabel(reason: string): ReactNode {
  const map: Record<string, string> = {
    "upcoming renewal": "renouvellement proche",
    "competitor price pressure": "pression tarifaire concurrente",
    "recent premium increase": "hausse de prime récente",
    "low digital engagement": "faible engagement digital",
  };
  return reason
    .split(";")
    .map((part) => map[part.trim()] ?? part.trim())
    .join(", ");
}
