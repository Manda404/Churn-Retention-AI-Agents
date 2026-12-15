// French business labels for the backend's English enums and step names.
// shortcut: hand-kept dictionaries; unknown values fall back to a readable form of the raw value. Move to backend i18n if the vocabulary grows.

const SEGMENTS: Record<string, string> = {
  PRICE_SENSITIVE: "Sensible au prix",
  HIGH_VALUE: "Haute valeur",
  DIGITAL_FIRST: "Digital d'abord",
  FAMILY_PROTECTOR: "Protection familiale",
  LOW_ENGAGEMENT: "Peu engagé",
};

const CHANNELS: Record<string, string> = {
  PHONE: "Téléphone",
  EMAIL: "Email",
  SMS: "SMS",
  AGENCY_TASK: "Tâche agence",
};

const ACTIONS: Record<string, string> = {
  RENEWAL_SAVE_CALL: "Appel avant renouvellement",
  LOYALTY_DISCOUNT_REVIEW: "Remise fidélité",
  SERVICE_RECOVERY_CALL: "Appel de rattrapage service",
  PAYMENT_PLAN_PROPOSAL: "Proposition d'échéancier",
  DIGITAL_REENGAGEMENT: "Relance digitale",
  PROACTIVE_RETENTION_CHECK: "Point de suivi proactif",
};

function readable(value: string) {
  const text = value.replaceAll("_", " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function lookup(table: Record<string, string>, value: unknown) {
  if (value === null || value === undefined || value === "") return "";
  const key = String(value);
  return table[key] ?? readable(key);
}

export const segmentLabel = (v: unknown) => lookup(SEGMENTS, v);
export const channelLabel = (v: unknown) => lookup(CHANNELS, v);
export const actionLabel = (v: unknown) => lookup(ACTIONS, v);

export function priorityLabel(value: unknown) {
  const tier = String(value ?? "").toUpperCase();
  if (tier === "HIGH") return "Haute";
  if (tier === "MEDIUM") return "Moyenne";
  if (tier === "LOW") return "Basse";
  return "—";
}

/** Backend region names are stored without accents or apostrophes. */
export function regionLabel(value: unknown) {
  return String(value ?? "")
    .replace("Provence-Alpes-Cote dAzur", "Provence-Alpes-Côte d'Azur")
    .replace("Auvergne-Rhone-Alpes", "Auvergne-Rhône-Alpes")
    .replace("Ile-de-France", "Île-de-France")
    .replace("Bourgogne-Franche-Comte", "Bourgogne-Franche-Comté");
}

