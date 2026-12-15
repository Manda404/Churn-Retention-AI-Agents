export type ChurnRetentionAIAgentsRow = Record<string, string | number | boolean | null | undefined>;

export type BusinessType =
  | "kpi"
  | "customer_ranking"
  | "customer_profile"
  | "customer_not_found"
  | "risk_explanation"
  | "retention_strategy"
  | "visualization"
  | "email_draft"
  | "data_table"
  | "data_count"
  | "data_query"
  | "text"
  | "combination";

export type ActivityItem = {
  id: string;
  agent: string;
  tool?: string;
  business_label: string;
  status: "pending" | "running" | "completed" | "failed" | "skipped";
  summary: string;
  started_at?: string;
  completed_at?: string;
  duration_ms?: number;
  details?: Record<string, unknown>;
  sources?: Array<Record<string, unknown>>;
  error?: string;
};

export type ChatResponse = {
  agent_name: string;
  answer: string;
  response_type: "text" | "table" | "plotly" | "email_draft" | "records";
  business_type: BusinessType;
  data: ChurnRetentionAIAgentsRow[] | ChurnRetentionAIAgentsRow | null;
  figure: Record<string, unknown> | null;
  metadata: Record<string, unknown> & { activity?: ActivityItem[] };
};

const API_BASE = import.meta.env.VITE_CHURN_RETENTION_AI_AGENTS_API_BASE_URL || "http://127.0.0.1:8000";

export class ApiError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Le serveur ne répond pas. Vérifiez que l'API est lancée.");
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(payload?.detail ? String(payload.detail) : `Le serveur a renvoyé une erreur (${response.status}).`);
  }
  return payload as T;
}

export function health() {
  return request<{ status: string; service: string; version: string }>("/health");
}

export function chat(message: string, limit = 8, signal?: AbortSignal) {
  return request<ChatResponse>("/chat", {
    method: "POST",
    body: JSON.stringify({ message, limit }),
    signal,
  });
}

export type AgentExchange =
  | { type: "call"; from: string; to: string; message: string; ts: number }
  | { type: "return"; from: string; to: string; message: string; duration_ms: number; ts: number };

export type AgentEvent = AgentExchange | { type: "answer"; payload: ChatResponse } | { type: "error"; message: string };

/** POST /chat/stream: server-sent events read with fetch (EventSource cannot POST). Resolves when the stream closes. */
export async function chatStream(message: string, limit: number, onEvent: (event: AgentEvent) => void, signal?: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, limit }),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Le serveur ne répond pas. Vérifiez que l'API est lancée.");
  }
  if (!response.ok || !response.body) throw new ApiError(`Le serveur a renvoyé une erreur (${response.status}).`);

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const chunk of chunks) {
      if (chunk.startsWith("data: ")) onEvent(JSON.parse(chunk.slice(6)) as AgentEvent);
    }
  }
}

/** POST /audio/transcribe: the advisor's recorded question, returned as text (Whisper on Groq). */
export async function transcribe(audio: Blob, signal?: AbortSignal): Promise<string> {
  const form = new FormData();
  const extension = audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm";
  form.append("audio", audio, `question.${extension}`);
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/audio/transcribe`, { method: "POST", body: form, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Le serveur ne répond pas. Vérifiez que l'API est lancée.");
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(payload?.detail ? String(payload.detail) : `La transcription a échoué (${response.status}).`);
  }
  return String(payload?.text ?? "").trim();
}

export function customerProfile(customerId: string, signal?: AbortSignal) {
  return request<ChatResponse>(`/customers/${encodeURIComponent(customerId)}/profile`, { signal });
}

export function rowsFromResponse(payload: ChatResponse | null): ChurnRetentionAIAgentsRow[] {
  if (!payload?.data) return [];
  return Array.isArray(payload.data) ? payload.data : [payload.data];
}

export { API_BASE };
