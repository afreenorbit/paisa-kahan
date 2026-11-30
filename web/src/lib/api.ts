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
  audio?: { base64: string; mime: string } | null;
}
export type SessionResponse = TurnOutput & { sessionId: string };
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
export interface Partner { phone: string; role: "owner" | "operator" }
export interface PilotMetrics {
  calls: number; answered: number; answeredUnder2Min: number; avgSecondsToAnswer: number | null;
  neededHuman: number; resolvedWithoutHuman: number; possibleDuplicatePaymentsAvoided: number;
  followupsSent: number; followupsAnswered: number; moneyConfirmedArrived: number;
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
  me: () => request<Partner>("/api/auth/me"),
  requestCode: (phone: string) => request<{ ok: boolean; demoCode?: string }>("/api/auth/request", { method: "POST", body: JSON.stringify({ phone }) }),
  verifyCode: (phone: string, code: string) => request<Partner>("/api/auth/verify", { method: "POST", body: JSON.stringify({ phone, code }) }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  health: () => request<{ serverStt: boolean; demoSignin?: boolean; providers?: Record<string, string> }>("/api/health"),
  start: (phone = "9000000001", lang?: Lang) => request<SessionResponse>("/api/session", { method: "POST", body: JSON.stringify({ phone, lang }) }),
  turn: (id: string, input: { text?: string; confidence?: number; language?: string; silence?: boolean }) =>
    request<TurnOutput>(`/api/session/${encodeURIComponent(id)}/turn`, { method: "POST", body: JSON.stringify(input) }),
  audioTurn: async (id: string, audio: Blob) => {
    const form = new FormData();
    form.append("audio", audio, "speech.webm");
    const response = await fetch(`/api/session/${encodeURIComponent(id)}/audio`, { method: "POST", body: form });
    if (!response.ok) throw new Error("Speech recognition failed. Please try again.");
    return response.json() as Promise<TurnOutput>;
  },
  cases: () => request<CaseRow[] | { cases: CaseRow[] }>("/api/cases"),
  approve: (id: string) => request<unknown>(`/api/cases/${encodeURIComponent(id)}/approve`, { method: "POST" }),
  markCalled: (id: string) => request<unknown>(`/api/cases/${encodeURIComponent(id)}/called`, { method: "POST" }),
  metrics: () => request<PilotMetrics>("/api/metrics"),
  reset: () => request<unknown>("/api/dev/reset", { method: "POST" }),
};
