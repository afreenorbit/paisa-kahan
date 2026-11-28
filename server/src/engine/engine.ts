// The conversation. A deterministic state machine: NLU (rules + optional Groq/Sarvam LLM) tells it what
// the caller said; it decides what to say and what to do. Same engine for web and phone calls.
import { randomUUID } from "node:crypto";
import { config } from "../config.js";
import { auditRefund, createCall, createCase, getTxn, listShops, logTurn, markFollowedUp, scheduleArrivalFollowup, updateCall } from "../db.js";
import { llmExtract } from "../providers/llm.js";
import { issueRefund } from "../providers/payments.js";
import { sendSms } from "../providers/telephony.js";
import { daysAgo, dayWord, istDay, now, spokenDate, spokenWhen } from "../time.js";
import { filterTxns, hasAnySlot, isProblem, lookback } from "./matcher.js";
import { detectLang, isDoneStep, isFinish, isNo, isYes, langFromBcp47, ruleExtract } from "./nlu.js";
import { CARD_KEYS, cap, categoryLabel, disambiguation, t } from "./replies.js";
import { screen } from "./sensitive.js";
import { bankDelaySummary, humanSummary, refundApprovalSummary } from "./summary.js";
import type { Extraction, Lang, SessionState, Slots, Transaction, TurnInput, TurnOutput, YesNoQuestion } from "./types.js";
import { restoreSession, saveSession } from "../session-store.js";

export const LOW_CONFIDENCE = 0.6;
const GUIDE_STEPS = 4;

const sessions = new Map<string, SessionState>();

const emptySlots = (): Slots => ({ amount: null, shopId: null, category: null, daysAgo: null, part: null });

interface Step {
  lines: string[];
  card?: keyof typeof CARD_KEYS;
  events?: string[];
  end?: boolean;
}

// ---------------------------------------------------------------- public API

export function getSession(id: string): SessionState | undefined {
  return sessions.get(id);
}

export async function loadSession(id: string): Promise<SessionState | undefined> {
  const local = sessions.get(id);
  if (local) return local;
  const restored = await restoreSession(id);
  if (restored) sessions.set(id, restored);
  return restored ?? undefined;
}

export async function startSession(opts: {
  id?: string;
  channel: "web" | "phone";
  callerPhone: string;
  lang?: Lang;
  callbackTxnId?: string;
}): Promise<{ session: SessionState; out: TurnOutput }> {
  const s: SessionState = {
    id: opts.id ?? randomUUID(),
    callId: createCall(opts.channel, opts.callerPhone),
    channel: opts.channel,
    callerPhone: opts.callerPhone,
    lookupPhone: opts.callerPhone,
    lang: opts.lang ?? "hi",
    langLocked: !!opts.lang && opts.lang !== "hi",
    phase: "collect",
    slots: emptySlots(),
    candidates: [],
    selectedTxnId: null,
    lowConfFails: 0,
    silences: 0,
    noMatchTries: 0,
    guideStep: 0,
    yesnoQueue: [],
    startedAt: now(),
    answeredAt: null,
    card: "neutral",
    cardKey: "listening",
    ended: false,
  };
  sessions.set(s.id, s);

  let step: Step = { lines: [t(s.lang, "greeting")], card: "listening" };
  const txn = opts.callbackTxnId ? getTxn(opts.callbackTxnId) : null;
  if (txn) {
    s.selectedTxnId = txn.id;
    const intro = t(s.lang, "callback_intro", { when: spokenWhen(txn.paidAt, s.lang), shop: txn.shopName, amount: txn.amount, ref4: txn.utr.slice(-4) });
    const res = await resolve(s, txn);
    step = { ...res, lines: [intro, ...res.lines] };
  }
  const out = finish(s, step, "");
  await saveSession(s);
  return { session: s, out };
}

export async function handleTurn(sessionId: string, input: TurnInput): Promise<TurnOutput> {
  await loadSession(sessionId);
  const output = await handleTurnInternal(sessionId, input);
  const current = sessions.get(sessionId);
  if (current) await saveSession(current);
  return output;
}

async function handleTurnInternal(sessionId: string, input: TurnInput): Promise<TurnOutput> {
  const s = sessions.get(sessionId);
  if (!s) throw new Error("unknown session");
  if (s.ended) return finish(s, { lines: [t(s.lang, "goodbye")], end: true }, "");

  const raw = (input.text ?? "").trim();
  // Screen FIRST. From here on only `safe` may be stored, shown or sent anywhere.
  const { sensitive, safeText: safe } = screen(raw);
  if (raw) logTurn(s.callId, "caller", safe, input.confidence);

  // 1. PIN / OTP / card number: interrupt, never process the content.
  if (sensitive) {
    s.silences = 0;
    return finish(s, { lines: [t(s.lang, "pin_block"), reprompt(s)], card: "blocked", events: ["pin:blocked"] }, safe);
  }

  // 2. Silence (8 s with no speech, measured by the client or Twilio's Gather timeout).
  if (input.silence || !raw) {
    s.silences++;
    if (s.silences >= 3) {
      await sendSms(s.callerPhone, t(s.lang, "sms_callback", { number: config.callbackNumber }));
      updateCall(s.callId, { outcome: "silence" });
      return finish(s, { lines: [t(s.lang, "silence_end")], end: true, events: ["sms:callback"] }, "");
    }
    return finish(s, { lines: [t(s.lang, "silence")] }, "");
  }
  s.silences = 0;

  // 3. Low confidence: never guess.
  const confidence = input.confidence ?? 0.9;
  if (confidence < LOW_CONFIDENCE) {
    s.lowConfFails++;
    if (s.phase === "yesno") return finish(s, { lines: [t(s.lang, "lowconf"), currentYesNo(s)] }, safe);
    if (s.lowConfFails >= 2 && ["collect", "ask_amount", "disambiguate"].includes(s.phase)) {
      return finish(s, enterYesNo(s), safe);
    }
    return finish(s, { lines: [t(s.lang, "lowconf")] }, safe);
  }
  s.lowConfFails = 0;

  // 4. Language: decided by the first real sentence, then sticky.
  if (!s.langLocked) {
    const fromText = detectLang(raw);
    const fromStt = langFromBcp47(input.language);
    const lang = fromText && fromText !== "en" ? fromText : fromStt ?? fromText;
    if (lang) s.lang = lang;
    s.langLocked = true;
    updateCall(s.callId, { language: s.lang });
  }

  // 5. Understand.
  const ext = await understand(s, raw, safe);

  // 6. Panic or anger: reassure first, then carry on.
  const pre = ext.panic ? [t(s.lang, "reassure")] : [];

  // 7. Asked for a person: always honoured.
  if (ext.intent === "request_human" && s.phase !== "guide") {
    const step = humanHandoff(s, safe);
    return finish(s, { ...step, lines: [...pre, ...step.lines] }, safe);
  }

  const step = await dispatch(s, ext, raw, safe);
  return finish(s, { ...step, lines: [...pre, ...step.lines] }, safe);
}

// ---------------------------------------------------------------- understanding

async function understand(s: SessionState, raw: string, safe: string): Promise<Extraction> {
  const shops = listShops();
  const rules = ruleExtract(raw, shops, { bareAmount: s.phase === "ask_amount" });
  // The LLM only where free-form understanding matters; yes/no steps stay on fast rules.
  const llmPhases = ["collect", "ask_amount", "disambiguate", "closing", "yesno"];
  const needsLlm = llmPhases.includes(s.phase) || rules.intent === "unknown";
  if (!needsLlm) return rules;
  const llm = await llmExtract(safe, { shops, lang: s.lang, phase: s.phase });
  if (!llm) return rules;
  const digitAmount = /\d/.test(raw) ? rules.amount : null; // spoken digits beat the model
  return {
    intent: rules.intent !== "unknown" ? rules.intent : llm.intent ?? "unknown",
    amount: digitAmount ?? llm.amount ?? rules.amount,
    shop_name: rules.shop_name ?? llm.shop_name ?? null,
    shop_category: rules.shop_category ?? llm.shop_category ?? null,
    time_hint: rules.time_hint ?? llm.time_hint ?? null,
    language: rules.language ?? llm.language ?? null,
    phone: rules.phone,
    panic: rules.panic || !!llm.panic,
  };
}

function mergeSlots(s: SessionState, ext: Extraction): void {
  if (ext.amount !== null) s.slots.amount = ext.amount;
  if (ext.shop_name) s.slots.shopId = ext.shop_name;
  if (ext.shop_category) s.slots.category = ext.shop_category;
  if (ext.time_hint?.daysAgo !== undefined && ext.time_hint?.daysAgo !== null) s.slots.daysAgo = ext.time_hint.daysAgo;
  if (ext.time_hint?.part) s.slots.part = ext.time_hint.part;
}

const extHasSlot = (e: Extraction) => e.amount !== null || !!e.shop_name || !!e.shop_category || e.time_hint?.daysAgo != null;

// ---------------------------------------------------------------- phases

async function dispatch(s: SessionState, ext: Extraction, raw: string, safe: string): Promise<Step> {
  switch (s.phase) {
    case "collect":
      mergeSlots(s, ext);
      if (!hasAnySlot(s.slots)) {
        if (ext.intent === "finish") return goodbye(s);
        return { lines: [t(s.lang, "ask_problem")] };
      }
      return match(s);

    case "ask_amount":
      if (ext.amount === null) return { lines: [t(s.lang, "ask_amount")] };
      s.slots.amount = ext.amount;
      mergeSlots(s, ext);
      return match(s);

    case "disambiguate": {
      const pool = s.candidates.map(getTxn).filter(Boolean) as Transaction[];
      const narrowed = filterTxns(pool, {
        amount: ext.amount, shopId: ext.shop_name, category: ext.shop_category,
        daysAgo: ext.time_hint?.daysAgo ?? null, part: ext.time_hint?.part ?? null,
      });
      if (narrowed.length === 1 && extHasSlot(ext)) return confirm(s, narrowed[0]);
      if (narrowed.length === 0) { mergeSlots(s, ext); return match(s); }
      return { lines: [disambiguationQuestion(s, pool)] };
    }

    case "confirm": {
      const txn = getTxn(s.selectedTxnId!)!;
      const yes = isYes(raw) || ext.intent === "yes";
      const no = isNo(raw) || ext.intent === "no";
      if (ext.amount !== null && ext.amount !== txn.amount) {
        // "nahi, 400 tha": take the corrected amount straight away
        s.slots.amount = ext.amount;
        return match(s);
      }
      if (no) {
        s.slots.amount = null;
        s.phase = "ask_amount";
        return { lines: [t(s.lang, "ask_amount")] };
      }
      if (yes) return resolve(s, txn);
      return { lines: [t(s.lang, "confirm_hint"), confirmLine(s, txn)] };
    }

    case "ask_other_number": {
      if (ext.phone) {
        s.lookupPhone = ext.phone;
        return match(s);
      }
      s.phase = "offer_human";
      return { lines: [t(s.lang, "nomatch_offer_human")] };
    }

    case "offer_human":
      if (isYes(raw) || ext.intent === "yes") return humanHandoff(s, safe);
      return closing(s, { lines: [] });

    case "yesno":
      return yesNo(s, ext, raw);

    case "guide": {
      const txn = getTxn(s.selectedTxnId!)!;
      if (isDoneStep(raw) || isYes(raw) || ext.intent === "done_step" || ext.intent === "yes") {
        s.guideStep++;
        if (s.guideStep > GUIDE_STEPS) {
          return closing(s, { lines: [t(s.lang, "guide_done", { comp: compensation(txn) })], card: "action" });
        }
        return { lines: [guideLine(s, txn)], card: "action" };
      }
      return { lines: [t(s.lang, "guide_repeat"), guideLine(s, txn)], card: "action" };
    }

    case "closing":
      if (extHasSlot(ext)) {
        resetForNewProblem(s);
        mergeSlots(s, ext);
        return match(s);
      }
      if (ext.intent === "finish" || isNo(raw) || isFinish(raw)) return goodbye(s);
      resetForNewProblem(s);
      return { lines: [t(s.lang, "again")], card: "listening" };

    default:
      return goodbye(s);
  }
}

function resetForNewProblem(s: SessionState) {
  s.phase = "collect";
  s.slots = emptySlots();
  s.candidates = [];
  s.selectedTxnId = null;
  s.lookupPhone = s.callerPhone;
  s.noMatchTries = 0;
  s.guideStep = 0;
}

function match(s: SessionState): Step {
  const pool = lookback(s.lookupPhone);
  const c = filterTxns(pool, s.slots);
  if (c.length === 0) return noMatch(s);
  if (c.length === 1) return confirm(s, c[0]);
  s.candidates = c.map((x) => x.id);
  if (s.slots.amount === null && new Set(c.map((x) => x.amount)).size > 1) {
    s.phase = "ask_amount";
    return { lines: [t(s.lang, "ask_amount")] };
  }
  s.phase = "disambiguate";
  return { lines: [disambiguationQuestion(s, c)] };
}

function disambiguationQuestion(s: SessionState, all: Transaction[]): string {
  // Most likely first: payments with a problem before ones that went through.
  const c = [...all].sort((a, b) => Number(isProblem(b)) - Number(isProblem(a)) || a.paidAt - b.paidAt);
  const cats = [...new Set(c.map((x) => x.shopCategory))];
  const shops = [...new Set(c.map((x) => x.shopId))];
  if (shops.length > 1) {
    const labels = cats.length === shops.length
      ? cats.map((cat) => categoryLabel(s.lang, cat, c.find((x) => x.shopCategory === cat)!.shopName))
      : shops.map((id) => c.find((x) => x.shopId === id)!.shopName);
    return disambiguation(s.lang, labels);
  }
  // Same shop twice: tell them apart by when.
  return disambiguation(s.lang, c.map((x) => spokenWhen(x.paidAt, s.lang)));
}

function confirmLine(s: SessionState, txn: Transaction): string {
  return cap(t(s.lang, "confirm", { when: spokenWhen(txn.paidAt, s.lang), shop: txn.shopName, amount: txn.amount }));
}

/** The amount is always read back before we act on it. */
function confirm(s: SessionState, txn: Transaction): Step {
  s.selectedTxnId = txn.id;
  s.phase = "confirm";
  return { lines: [confirmLine(s, txn)] };
}

function noMatch(s: SessionState): Step {
  if (s.noMatchTries === 0) {
    s.noMatchTries++;
    s.phase = "ask_other_number";
    return { lines: [t(s.lang, "nomatch_ask_number")] };
  }
  s.phase = "offer_human";
  return { lines: [t(s.lang, "nomatch_offer_human")] };
}

function compensation(txn: Transaction): number {
  if (!txn.reversalDeadline) return 0;
  const late = Math.max(1, istDay(now()) - istDay(txn.reversalDeadline));
  return late * 100; // RBI TAT framework: Rs 100 per day of delay
}

function guideLine(s: SessionState, txn: Transaction): string {
  return t(s.lang, `guide_${s.guideStep}`, { shop: txn.shopName, amount: txn.amount });
}

async function resolve(s: SessionState, txn: Transaction): Promise<Step> {
  s.selectedTxnId = txn.id;
  updateCall(s.callId, { txnId: txn.id });
  if (!s.answeredAt) {
    s.answeredAt = now();
    updateCall(s.callId, { answeredAt: s.answeredAt });
    if (txn.status !== "SUCCESS") scheduleArrivalFollowup(txn.id, txn.payerPhone, s.answeredAt);
  }
  const vars = { shop: txn.shopName, amount: txn.amount };

  if (txn.status === "SUCCESS") return closing(s, { lines: [t(s.lang, "success_txn", vars)], card: "success" });
  if (txn.status === "REFUNDED") return closing(s, { lines: [t(s.lang, "already_refunded")], card: "refund" });

  if (txn.status === "DEBITED_NOT_RECEIVED") {
    const overdue = txn.reversalDeadline !== null && txn.reversalDeadline < now();
    if (!overdue) {
      return closing(s, { lines: [t(s.lang, "dnr_safe", { date: spokenDate(txn.reversalDeadline ?? now() + 86_400_000, s.lang) })], card: "safe" });
    }
    const comp = compensation(txn);
    const daysLate = comp / 100;
    await sendSms(s.callerPhone, t(s.lang, "sms_ref", { ...vars, utr: txn.utr, comp }));
    const [l1, l2] = bankDelaySummary(txn, daysLate, comp);
    createCase({ txnId: txn.id, callId: s.callId, kind: "BANK_DELAY", amount: txn.amount, callerPhone: s.callerPhone, language: s.lang, summaryLine1: l1, summaryLine2: l2 });
    markFollowedUp(txn.id);
    s.phase = "guide";
    s.guideStep = 1;
    return {
      lines: [t(s.lang, "overdue", { comp }), t(s.lang, "overdue_sms"), t(s.lang, "guide_intro"), guideLine(s, txn)],
      card: "action",
      events: ["sms:reference", "case:bank_delay"],
    };
  }

  // RECEIVED_ORDER_FAILED: the shop has the money.
  if (txn.amount <= config.instantRefundLimit) {
    const r = await issueRefund(txn, "order failed, refunded on helpline call");
    auditRefund(null, txn.id, "system:helpline", r.ok ? "instant_refund" : "instant_refund_failed", r.refundId);
    if (r.ok) return closing(s, { lines: [t(s.lang, "refund_done", vars)], card: "refund", events: [`refund:${r.provider}`] });
    // Gateway said no: never pretend. Hand it to the owner instead.
  }
  const [l1, l2] = refundApprovalSummary(txn, s.lang, s.callerPhone);
  createCase({ txnId: txn.id, callId: s.callId, kind: "REFUND_APPROVAL", amount: txn.amount, callerPhone: s.callerPhone, language: s.lang, summaryLine1: l1, summaryLine2: l2 });
  updateCall(s.callId, { humanNeeded: true });
  return closing(s, { lines: [t(s.lang, "escalated")], card: "escalated", events: ["case:refund_approval"] });
}

function humanHandoff(s: SessionState, safe: string): Step {
  const txn = s.selectedTxnId ? getTxn(s.selectedTxnId) : null;
  const [l1, l2] = humanSummary(s.lang, s.callerPhone, safe, txn);
  createCase({ txnId: txn?.id ?? null, callId: s.callId, kind: "HUMAN_CALLBACK", amount: txn?.amount ?? null, callerPhone: s.callerPhone, language: s.lang, summaryLine1: l1, summaryLine2: l2 });
  updateCall(s.callId, { humanNeeded: true });
  return closing(s, { lines: [t(s.lang, "human_created", { hours: 2 })], card: "human", events: ["case:human_callback"] });
}

function closing(s: SessionState, step: Step): Step {
  s.phase = "closing";
  return { ...step, lines: [...step.lines, t(s.lang, "closing")] };
}

function goodbye(s: SessionState): Step {
  updateCall(s.callId, { outcome: s.answeredAt ? "resolved" : "ended" });
  return { lines: [t(s.lang, "goodbye")], end: true };
}

function reprompt(s: SessionState): string {
  switch (s.phase) {
    case "collect": return t(s.lang, "ask_problem");
    case "ask_amount": return t(s.lang, "ask_amount");
    case "confirm": return confirmLine(s, getTxn(s.selectedTxnId!)!);
    case "guide": return guideLine(s, getTxn(s.selectedTxnId!)!);
    case "yesno": return currentYesNo(s);
    default: return "";
  }
}

// ---------------------------------------------------------------- yes/no mode

/** After two unclear answers: only questions that can be answered with haan / nahi. */
function enterYesNo(s: SessionState): Step {
  const problems = lookback(s.lookupPhone).filter(isProblem);
  const pool = problems.length ? problems : lookback(s.lookupPhone);
  const days = [...new Set(pool.map((x) => daysAgo(x.paidAt)))].sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1));
  s.yesnoQueue = [
    ...days.map((d): YesNoQuestion => ({ kind: "day", daysAgo: d })),
    ...pool.map((x): YesNoQuestion => ({ kind: "txn", txnId: x.id })),
  ];
  s.phase = "yesno";
  if (!s.yesnoQueue.length) return noMatch(s);
  return { lines: [t(s.lang, "lowconf"), currentYesNo(s)] };
}

function currentYesNo(s: SessionState): string {
  const q = s.yesnoQueue[0];
  if (!q) return "";
  if (q.kind === "day") return t(s.lang, "yesno_day", { day: dayWord(q.daysAgo, s.lang) });
  const x = getTxn(q.txnId)!;
  return t(s.lang, "yesno_txn", { shop: x.shopName, amount: x.amount });
}

async function yesNo(s: SessionState, ext: Extraction, raw: string): Promise<Step> {
  // If they now say something specific clearly, go back to the normal flow.
  if (ext.amount !== null || ext.shop_name || ext.shop_category) {
    s.phase = "collect";
    mergeSlots(s, ext);
    return match(s);
  }
  const yes = isYes(raw) || ext.intent === "yes";
  const no = isNo(raw) || ext.intent === "no";
  const q = s.yesnoQueue[0];
  if (!q || (!yes && !no)) return { lines: [t(s.lang, "yesno_hint"), currentYesNo(s)] };

  if (q.kind === "day") {
    if (yes) {
      const onDay = s.yesnoQueue.filter((x): x is Extract<YesNoQuestion, { kind: "txn" }> => x.kind === "txn")
        .filter((x) => daysAgo(getTxn(x.txnId)!.paidAt) === q.daysAgo);
      s.yesnoQueue = onDay;
    } else {
      s.yesnoQueue = s.yesnoQueue.slice(1).filter((x) => x.kind !== "txn" || daysAgo(getTxn(x.txnId)!.paidAt) !== q.daysAgo);
    }
  } else {
    // The question itself named shop and amount, so "haan" is the read-back confirmation.
    if (yes) return resolve(s, getTxn(q.txnId)!);
    s.yesnoQueue = s.yesnoQueue.slice(1);
  }
  if (!s.yesnoQueue.length) {
    s.phase = "offer_human";
    return { lines: [t(s.lang, "nomatch_offer_human")] };
  }
  return { lines: [currentYesNo(s)] };
}

// ---------------------------------------------------------------- output

function finish(s: SessionState, step: Step, transcript: string): TurnOutput {
  // The "don't share your PIN" card is shown for that one turn only; the case card stays underneath.
  if (step.card && step.card !== "blocked") s.cardKey = step.card;
  const shownKey = step.card ?? s.cardKey;
  s.card = CARD_KEYS[s.cardKey].colour;
  if (step.end) {
    s.ended = true;
    s.phase = "ended";
    updateCall(s.callId, { endedAt: now() });
  }
  const reply = step.lines.filter(Boolean).join(" ");
  logTurn(s.callId, "bot", reply);
  return {
    reply,
    lang: s.lang,
    card: CARD_KEYS[shownKey].colour,
    cardTitle: t(s.lang, CARD_KEYS[shownKey].key),
    transcript,
    phase: s.phase,
    ended: s.ended,
    events: step.events ?? [],
  };
}
