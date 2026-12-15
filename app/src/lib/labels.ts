// French business labels for the backend's English enums and step names.
// shortcut: hand-kept dictionaries; unknown values fall back to a readable form of the raw value. Move to backend i18n if the vocabulary grows.

const SEGMENTS: Record<string, string> = {
  PRICE_SENSITIVE: "Sensible au prix",
  HIGH_VALUE: "Haute valeur",
  DIGITAL_FIRST: "Digital d'abord",
  FAMILY_PROTECTOR: "Protection familiale",
  LOW_ENGAGEMENT: "Peu engagé",
};

const PRODUCTS: Record<string, string> = {
  HEALTH: "Santé",
  HOME: "Habitation",
  AUTO: "Auto",
  LIFE: "Prévoyance",
  NONE: "Sans produit principal",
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

const STEPS: Record<string, string> = {
  "Request Routing": "Demande comprise",
  "Priority Customers": "File de priorité lue",
  "Customer Data": "Profil client chargé",
  "Churn Prediction": "Risque de départ calculé",
  "Risk Explanation": "Facteurs de risque analysés",
  "Retention Knowledge": "Fiches stratégie consultées",
  "Retention Recommendation": "Action recommandée choisie",
  "Email Generation": "Email rédigé",
  "Retention Recommendations": "Recommandations consultées",
  "Global Risk Explanation": "Facteurs globaux du modèle consultés",
  "Final Explanation Drafting": "Explication rédigée",
  "Database Query": "Données interrogées",
  "Business KPI": "Indicateurs calculés",
  "Business Visualization": "Graphique préparé",
  "Capability Check": "Capacités vérifiées",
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
export const productLabel = (v: unknown) => lookup(PRODUCTS, v);
export const channelLabel = (v: unknown) => lookup(CHANNELS, v);
export const actionLabel = (v: unknown) => lookup(ACTIONS, v);
export const stepLabel = (v: unknown) => (v ? STEPS[String(v)] ?? String(v) : "");

export type RiskBand = "low" | "medium" | "high" | "unknown";

export function riskBand(value: unknown): RiskBand {
  const band = String(value ?? "").toUpperCase();
  if (band === "LOW") return "low";
  if (band === "MEDIUM") return "medium";
  if (band === "HIGH" || band === "VERY_HIGH") return "high";
  return "unknown";
}

export const RISK_LABEL: Record<RiskBand, string> = { low: "Faible", medium: "Moyen", high: "Élevé", unknown: "Non estimé" };
export const RISK_TEXT: Record<RiskBand, string> = {
  low: "text-risk-low-text",
  medium: "text-risk-medium-text",
  high: "text-risk-high-text",
  unknown: "text-muted",
};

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

export function agencyCity(value: unknown) {
  return String(value ?? "").replace(/^Agence\s+/, "");
}
