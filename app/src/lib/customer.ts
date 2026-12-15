import type { ChurnRetentionAIAgentsRow } from "@/api";

export type Row = ChurnRetentionAIAgentsRow;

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

export function fullName(row: Row | undefined | null) {
  return [str(row, "first_name"), str(row, "last_name")].filter(Boolean).join(" ") || str(row, "customer_id");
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
