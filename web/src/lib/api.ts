export type Lang = "hi" | "kn" | "ta" | "en";
export type CardColour = "neutral" | "green" | "amber" | "red";
export interface TurnOutput {
  reply: string;
  lang: Lang;
  card: CardColour;
  cardTitle: string;
  transcript: string;
  phase: string;
  ended: boolean;
  events: string[];
}
export interface SessionResponse { sessionId: string; output: TurnOutput }
export interface CaseRow {
  id: string;
  txnId: string | null;
  kind: "REFUND_APPROVAL" | "HUMAN_CALLBACK" | "BANK_DELAY";
  status: "OPEN" | "REFUNDED" | "CALLED" | "CLOSED";
  amount: number | null;
  callerPhone: string;
  language: string | null;
  summaryLine1: string;
  summaryLine2: string;
  createdAt: number;
  resolvedAt: number | null;
  shopName?: string | null;
  paidAt?: number | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  if (!response.ok) {
    let message = `Something went wrong (${response.status}).`;
    try { const body = await response.json(); message = body.error || body.message || message; } catch { /* non-JSON error */ }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

export const api = {
  health: () => request<{ providers?: Record<string, string> }>("/api/health"),
  start: (phone = "9000000001") => request<SessionResponse>("/api/session", { method: "POST", body: JSON.stringify({ phone }) }),
  turn: (id: string, input: { text?: string; confidence?: number; language?: string; silence?: boolean }) =>
    request<TurnOutput>(`/api/session/${encodeURIComponent(id)}/turn`, { method: "POST", body: JSON.stringify(input) }),
  cases: () => request<CaseRow[] | { cases: CaseRow[] }>("/api/cases"),
  approve: (id: string) => request<unknown>(`/api/cases/${encodeURIComponent(id)}/approve`, { method: "POST" }),
  markCalled: (id: string) => request<unknown>(`/api/cases/${encodeURIComponent(id)}/called`, { method: "POST" }),
  reset: () => request<unknown>("/api/dev/reset", { method: "POST" }),
};
