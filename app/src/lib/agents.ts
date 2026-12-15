// The team as the backend names it (node ids), with what the screen says about each agent.
// No imports: this file is shared by the components and by lib/run.ts, which node --test runs as is.

export type AgentMeta = { name: string; role: string; tools: string; x: number; y: number; w: number; h: number; hub?: boolean };

export const USER = "user";
export const SUP = "SupervisorAgent";

// Star layout on a 700 × 600 canvas (maquette V11): you on top, the supervisor in the centre, the specialists around.
export const NODES: Record<string, AgentMeta> = {
  user: { name: "Vous", role: "", tools: "", x: 350, y: 26, w: 96, h: 34 },
  SupervisorAgent: { name: "Superviseur", role: "Comprend la question, choisit les agents à appeler, puis assemble la réponse.", tools: "note_understanding · ask_*", x: 350, y: 320, w: 204, h: 66, hub: true },
  IndicatorsAgent: { name: "Indicateurs", role: "Calcule des indicateurs et des graphiques sur le portefeuille.", tools: "kpi · chart", x: 252, y: 108, w: 168, h: 64 },
  DataAgent: { name: "Données", role: "Classe et retrouve les clients.", tools: "top_at_risk · top_priority · find_customers · count_customers", x: 448, y: 108, w: 168, h: 64 },
  EmailAgent: { name: "Email", role: "Rédige un brouillon d'email de rétention, à valider.", tools: "get_recommendation · save_draft", x: 114, y: 232, w: 168, h: 64 },
  ProfileAgent: { name: "Profil", role: "Charge la fiche d'un client.", tools: "get_profile", x: 586, y: 232, w: 168, h: 64 },
  AdvisorAgent: { name: "Conseil", role: "Recommande une action, un canal et un budget.", tools: "get_recommendation", x: 114, y: 408, w: 168, h: 64 },
  PredictionAgent: { name: "Prédiction", role: "Donne la probabilité qu'un client parte.", tools: "get_churn_score", x: 586, y: 408, w: 168, h: 64 },
  StrategyAgent: { name: "Stratégie", role: "Cherche des stratégies dans la base documentaire.", tools: "search_strategies", x: 252, y: 532, w: 168, h: 64 },
  ExplanationAgent: { name: "Explication", role: "Explique ce qui pèse dans le risque de départ.", tools: "global_drivers · customer_signals", x: 448, y: 532, w: 168, h: 64 },
};

export const SPECIALISTS = Object.keys(NODES).filter((id) => id !== USER && id !== SUP);

export const nodeName = (id: string) => NODES[id]?.name ?? id;
