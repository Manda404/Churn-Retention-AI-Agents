import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const percent = new Intl.NumberFormat("fr-FR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 2 });
const integer = new Intl.NumberFormat("fr-FR");

export function formatPercent(value: number | null | undefined) {
  return value === null || value === undefined || Number.isNaN(value) ? "—" : percent.format(value);
}

export function formatMoney(value: number | null | undefined) {
  return value === null || value === undefined || Number.isNaN(value) ? "—" : money.format(value);
}

export function formatInteger(value: number | null | undefined) {
  return value === null || value === undefined || Number.isNaN(value) ? "—" : integer.format(value);
}
