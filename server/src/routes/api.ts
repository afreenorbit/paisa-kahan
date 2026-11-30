// JSON API for the web caller screen and the shop owner dashboard.
import { Router } from "express";
import multer from "multer";
import { config, providerModes } from "../config.js";
import { allTxns, auditRefund, callTurns, getCase, getTxn, listCases, listCasesForOwner, listRefunds, listShops, listSms, metrics, ownerForCase, resolveCase } from "../db.js";
import { auth, isOperator, requireOwner } from "./auth.js";
import { handleTurn, loadSession, startSession } from "../engine/engine.js";
import { t } from "../engine/replies.js";
import { screen } from "../engine/sensitive.js";
import type { Lang, TurnOutput } from "../engine/types.js";
import { issueRefund } from "../providers/payments.js";
import { synthesize, transcribe } from "../providers/speech.js";
import { sendSms } from "../providers/telephony.js";
import { DEMO_PHONE, seed } from "../seed.js";
import { dashboardWhen } from "../time.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const LANGS: Lang[] = ["hi", "kn", "ta", "en"];

async function withAudio(out: TurnOutput) {
  const audio = await synthesize(out.reply, out.lang);
  return { ...out, audio: audio ? { base64: audio.base64, mime: audio.mime } : null };
}

export const api = Router();
api.use("/auth", auth);

// serverStt: true → record audio and POST it to /session/:id/audio; false → use browser speech recognition.
api.get("/health", (_req, res) => res.json({ ok: true, serverStt: config.sttProviders.length > 0, demoSignin: process.env.DEMO_SIGNIN === "on", providers: providerModes() }));

api.post("/session", async (req, res) => {
  const lang = LANGS.includes(req.body?.lang) ? (req.body.lang as Lang) : undefined;
  const phone = /^[6-9]\d{9}$/.test(req.body?.phone ?? "") ? req.body.phone : DEMO_PHONE;
  const { session, out } = await startSession({ channel: "web", callerPhone: phone, lang });
  const withA = await withAudio(out);
  // Flat fields and a nested `output`, so either client shape works.
  res.json({ sessionId: session.id, ...withA, output: withA });
});

api.post("/session/:id/turn", async (req, res) => {
  if (!await loadSession(req.params.id)) return res.status(404).json({ error: "session not found" });
  const { text, confidence, language, silence } = req.body ?? {};
  const out = await handleTurn(req.params.id, {
    text: typeof text === "string" ? text : "",
    confidence: typeof confidence === "number" ? confidence : undefined,
    language: typeof language === "string" ? language : null,
    silence: !!silence,
  });
  res.json(await withAudio(out));
});

/** Browser records the caller; Sarvam (or Groq Whisper) transcribes it and detects Hindi / Kannada / Tamil. */
api.post("/session/:id/audio", upload.single("audio"), async (req, res) => {
  const s = await loadSession(req.params.id);
  if (!s) return res.status(404).json({ error: "session not found" });
  if (!req.file) return res.status(400).json({ error: "no audio" });
  try {
    const keyterms = listShops().map((x) => x.name);
    const stt = await transcribe(req.file.buffer, req.file.mimetype, s.langLocked ? s.lang : null, keyterms);
    const out = await handleTurn(s.id, { text: stt.text, confidence: stt.confidence, language: stt.language, silence: !stt.text.trim() });
    res.json({ ...(await withAudio(out)), stt: { provider: stt.provider, confidence: stt.confidence, language: stt.language } });
  } catch (err) {
    console.warn(`[stt] ${(err as Error).message}`);
    res.status(502).json({ error: "speech-to-text failed", fallback: "browser" });
  }
});

/** For the dev panel: the redacted transcript of a call. */
api.get("/session/:id/turns", requireOwner, async (req, res) => {
  if (!isOperator(res.locals.actorPhone)) return res.status(403).json({ error: "Operations only." });
  const s = await loadSession(req.params.id);
  if (!s) return res.status(404).json({ error: "session not found" });
  res.json(callTurns(s.callId));
});

// ---------------- dashboard ----------------

api.get("/cases", requireOwner, (_req, res) => {
  const phone = res.locals.actorPhone as string;
  const rows = isOperator(phone) ? listCases() : listCasesForOwner(phone);
  res.json(rows.map((c) => ({ ...c, when: c.paidAt ? dashboardWhen(c.paidAt) : null, createdWhen: dashboardWhen(c.createdAt) })));
});

api.post("/cases/:id/approve", requireOwner, async (req, res) => {
  const c = getCase(req.params.id);
  if (!c) return res.status(404).json({ error: "case not found" });
  const actorPhone = res.locals.actorPhone as string;
  if (!isOperator(actorPhone) && ownerForCase(c.id) !== actorPhone) return res.status(403).json({ error: "This case belongs to another shop." });
  if (c.kind !== "REFUND_APPROVAL") return res.status(400).json({ error: "This case does not need a refund approval." });
  if (c.status !== "OPEN") return res.status(409).json({ error: `case is ${c.status}` });
  if (!c.txnId) return res.status(400).json({ error: "case has no transaction" });
  const txn = getTxn(c.txnId)!;
  const r = await issueRefund(txn, `approved by shop owner, case ${c.id}`);
  auditRefund(c.id, txn.id, actorPhone, r.ok ? "approved" : "failed", r.refundId);
  if (!r.ok) return res.status(502).json({ error: r.error ?? "refund failed" });
  resolveCase(c.id, "REFUNDED");
  const lang = (c.language ?? "hi") as Lang;
  await sendSms(c.callerPhone, t(lang, "sms_refund", { shop: txn.shopName, amount: txn.amount }));
  res.json({ ok: true, refund: r, case: getCase(c.id) });
});

api.post("/cases/:id/called", requireOwner, (req, res) => {
  const c = getCase(req.params.id);
  if (!c) return res.status(404).json({ error: "case not found" });
  const actorPhone = res.locals.actorPhone as string;
  if (!isOperator(actorPhone) && ownerForCase(c.id) !== actorPhone) return res.status(403).json({ error: "This case belongs to another shop." });
  resolveCase(c.id, c.kind === "HUMAN_CALLBACK" ? "CALLED" : "CLOSED");
  res.json({ ok: true, case: getCase(c.id) });
});

api.get("/transactions", requireOwner, (_req, res) => {
  if (!isOperator(res.locals.actorPhone)) return res.status(403).json({ error: "Operations only." });
  res.json(allTxns().map((x) => ({ ...x, when: dashboardWhen(x.paidAt) })));
});
api.get("/refunds", requireOwner, (_req, res) => {
  if (!isOperator(res.locals.actorPhone)) return res.status(403).json({ error: "Operations only." });
  res.json(listRefunds());
});
api.get("/sms", requireOwner, (_req, res) => {
  if (!isOperator(res.locals.actorPhone)) return res.status(403).json({ error: "Operations only." });
  res.json(listSms());
});
api.get("/metrics", requireOwner, (_req, res) => {
  if (!isOperator(res.locals.actorPhone)) return res.status(403).json({ error: "Operations only." });
  res.json(metrics());
});

api.post("/dev/reset", (_req, res) => {
  // The public demo (DEMO_SIGNIN=on) may restore its fake seed data so every story replays the same way.
  if (process.env.NODE_ENV === "production" && process.env.DEMO_SIGNIN !== "on") return res.status(404).json({ error: "Not found." });
  seed();
  res.json({ ok: true });
});

/** Lets the dev panel check what the guard would do, without starting a call. */
api.post("/dev/screen", (req, res) => {
  if (process.env.NODE_ENV === "production") return res.status(404).json({ error: "Not found." });
  res.json(screen(String(req.body?.text ?? "")));
});

