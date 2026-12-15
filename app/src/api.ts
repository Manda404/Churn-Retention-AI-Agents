export type ChurnRetentionAIAgentsRow = Record<string, string | number | boolean | null | undefined>;

export type Row = ChurnRetentionAIAgentsRow;

/** Data attached to an answer exactly as the agents' tools returned it. */
export type Attachment =
  | { kind: "table"; title: string; data: Row[] }
  | { kind: "chart"; title: string; data: { x: string; y: string; rows: Row[] } }
  | { kind: "email_draft"; title: string; data: { subject: string; body: string; channel: string; requires_human_approval: boolean } }
  | { kind: "sources"; title: string; data: Array<{ title: string; source: string }> }
  | { kind: "profile"; title: string; data: Row };

export type AgentAnswer = {
  conversation_id: string;
  answer: string;
  resolved: string | null;
  attachments: Attachment[];
  agents_used: string[];
  partial: boolean;
  state: Record<string, unknown>;
};

export type AgentExchange =
  | { type: "call"; from: string; to: string; message: string; ts: number }
  | { type: "return"; from: string; to: string; message: string; duration_ms: number; ts: number };

export type AgentStep =
  | AgentExchange
  | { type: "resolved"; text: string }
  | { type: "thought"; agent: string; text: string }
  | { type: "tool"; agent: string; tool: string; summary: string; duration_ms: number; ts: number };

export type AgentEvent = AgentStep | { type: "answer"; payload: AgentAnswer } | { type: "error"; message: string };

const API_BASE = import.meta.env.VITE_CHURN_RETENTION_AI_AGENTS_API_BASE_URL || "http://127.0.0.1:8000";

export class ApiError extends Error {}

const UNREACHABLE = "Le serveur ne répond pas. Vérifiez que l'API est lancée.";

/** GET /health/ready: is the database up, and is there a Claude key for the agents? */
export async function ready(signal?: AbortSignal): Promise<{ status: string; llm: "ok" | "missing_key" }> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/health/ready`, { signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(UNREACHABLE);
  }
  if (!response.ok) throw new ApiError(`Le serveur a renvoyé une erreur (${response.status}).`);
  return response.json();
}

/** POST /chat/stream: server-sent events read with fetch (EventSource cannot POST). Resolves when the stream closes. */
export async function chatStream(
  message: string,
  conversationId: string | null,
  onEvent: (event: AgentEvent) => void,
  signal?: AbortSignal,
) {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, conversation_id: conversationId }),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(UNREACHABLE);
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
      if (!chunk.startsWith("data: ")) continue;
      // shortcut: bridges the new event contract to the current screen until the one-column conversation lands.
      const event = JSON.parse(chunk.slice(6));
      if (event.type === "answer") onEvent({ type: "answer", payload: event });
      else if (event.type === "think" && event.topic === "understanding") onEvent({ type: "resolved", text: event.message });
      else if (event.type === "call" || event.type === "return" || (event.type === "error" && !event.from)) onEvent(event);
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
    throw new ApiError(UNREACHABLE);
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(payload?.detail ? String(payload.detail) : `La transcription a échoué (${response.status}).`);
  }
  return String(payload?.text ?? "").trim();
}

export { API_BASE };
