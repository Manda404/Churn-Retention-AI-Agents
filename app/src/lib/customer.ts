import type { ChurnRetentionAIAgentsRow } from "@/api";
import type { RiskBand } from "@/lib/labels";

export type Row = ChurnRetentionAIAgentsRow;

// shortcut: copied from config/churn_model.yml (risk_thresholds); expose them from /health if they start changing.
export const RISK_THRESHOLDS = { medium: 0.14, high: 0.5 };

export function num(row: Row | undefined | null, key: string): number | null {
  const value = row?.[key];
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function str(row: Row | undefined | null, key: string): string {
  const value = row?.[key];
  return value === null || value === undefined ? "" : String(value).trim();
}

export function bandFromProbability(p: number | null): RiskBand {
  if (p === null) return "unknown";
  if (p >= RISK_THRESHOLDS.high) return "high";
  if (p >= RISK_THRESHOLDS.medium) return "medium";
  return "low";
}

export function fullName(row: Row | undefined | null) {
  return [str(row, "first_name"), str(row, "last_name")].filter(Boolean).join(" ") || str(row, "customer_id");
}

/** "Renewal save call - max budget 180.00 EUR" -> 180 */
export function offerBudget(row: Row | undefined | null): number | null {
  const match = str(row, "recommended_offer").match(/budget\s+([\d.]+)/i);
  return match ? Number(match[1]) : null;
}

/** Backend strategy text arrives as raw markdown; keep readable prose only. */
export function plainText(text: string) {
  return text
    .replace(/`([^`]*)`/g, "$1")
    .replace(/#{1,6}\s*/g, "")
    .replace(/\*\*([^*]*)\*\*/g, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();
}
