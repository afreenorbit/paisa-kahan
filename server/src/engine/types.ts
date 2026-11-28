export type Lang = "hi" | "kn" | "ta" | "en";

export const LANG_BCP47: Record<Lang, string> = { hi: "hi-IN", kn: "kn-IN", ta: "ta-IN", en: "en-IN" };

export type TxnStatus = "DEBITED_NOT_RECEIVED" | "RECEIVED_ORDER_FAILED" | "SUCCESS" | "REFUNDED";

export type ShopCategory = "medical" | "kirana" | "mobile" | "bakery" | "other";

export interface Shop {
  id: string;
  name: string;
  category: ShopCategory;
  aliases: string[];
  ownerPhone: string | null;
}

export interface Transaction {
  id: string;
  payerPhone: string;
  amount: number; // rupees
  shopId: string;
  shopName: string;
  shopCategory: ShopCategory;
  paidAt: number; // epoch ms
  status: TxnStatus;
  reversalDeadline: number | null; // epoch ms
  gatewayPaymentId: string | null;
  utr: string;
  followedUpAt: number | null;
}

export type CardColour = "green" | "amber" | "red" | "neutral";

export type Phase =
  | "collect" // waiting for the caller to describe the problem
  | "ask_amount" // we only need the amount
  | "confirm" // read back a single match, wait for yes/no
  | "disambiguate" // two matches, asked one distinguishing question
  | "ask_other_number" // no match, asked which number they paid from
  | "offer_human" // still nothing, offered a person to call back
  | "yesno" // after repeated low confidence: yes/no questions only
  | "guide" // walking through the UPI app complaint, step by step
  | "closing" // asked "Aur kuch?"
  | "ended";

/** What the NLU layer pulls out of one utterance. Matches the LLM JSON in the spec. */
export interface Extraction {
  intent:
    | "report_problem"
    | "yes"
    | "no"
    | "done_step" // "ho gaya"
    | "request_human"
    | "finish" // "bas", "nothing else"
    | "unknown";
  amount: number | null;
  shop_name: string | null; // a shop id when we can resolve it, else the raw phrase
  shop_category: ShopCategory | null;
  time_hint: { daysAgo: number | null; part: DayPart | null } | null;
  language: Lang | null;
  phone: string | null; // a 10-digit number the caller read out
  panic: boolean;
}

export interface Slots {
  amount: number | null;
  shopId: string | null;
  category: ShopCategory | null;
  daysAgo: number | null;
  part: DayPart | null;
}

export type DayPart = "morning" | "afternoon" | "evening" | "night";

export interface SessionState {
  id: string;
  callId: string;
  channel: "web" | "phone";
  callerPhone: string;
  lookupPhone: string; // phone used for transaction search (may change after "kis number se?")
  lang: Lang;
  langLocked: boolean;
  phase: Phase;
  slots: Slots;
  candidates: string[]; // txn ids
  selectedTxnId: string | null;
  lowConfFails: number;
  silences: number;
  noMatchTries: number;
  guideStep: number;
  yesnoQueue: YesNoQuestion[];
  startedAt: number;
  answeredAt: number | null; // when the caller first heard where their money is
  card: CardColour;
  cardKey: string;
  ended: boolean;
}

export type YesNoQuestion =
  | { kind: "day"; daysAgo: number }
  | { kind: "txn"; txnId: string };

export interface TurnInput {
  text?: string;
  confidence?: number; // 0..1; undefined = unknown
  language?: string | null; // BCP-47 from STT, if it detected one
  silence?: boolean;
}

export interface TurnOutput {
  reply: string; // what we say (display + speech)
  lang: Lang;
  card: CardColour;
  cardTitle: string; // big line on the status card
  transcript: string; // redacted caller text for display ("" for silence)
  phase: Phase;
  ended: boolean;
  events: string[]; // e.g. "refund:issued", "case:created", "sms:sent", "pin:blocked"
}
