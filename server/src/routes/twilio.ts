// Real phone calls. Point your Twilio number's Voice webhook to POST {PUBLIC_BASE_URL}/twilio/voice.
// Twilio's own speech recognition runs inside <Gather> and gives us SpeechResult + Confidence.
import express, { Router, type NextFunction, type Request, type Response } from "express";
import { config } from "../config.js";
import { createCase, getTxn, recordArrivalReply } from "../db.js";
import { handleTurn, loadSession, startSession } from "../engine/engine.js";
import { clearWhatsappSession, saveSession, saveWhatsappSession, whatsappSessionFor } from "../session-store.js";
import { t } from "../engine/replies.js";
import { LANG_BCP47, type Lang, type TurnOutput } from "../engine/types.js";
import { synthesize, transcribe } from "../providers/speech.js";
import { fromE164, validateTwilioSignature } from "../providers/telephony.js";

export const twilioRouter = Router();
twilioRouter.use(express.urlencoded({ extended: false }));

function verify(req: Request, res: Response, next: NextFunction) {
  const url = `${config.publicBaseUrl}${req.originalUrl}`;
  if (!validateTwilioSignature(req.header("X-Twilio-Signature"), url, req.body ?? {})) return res.status(403).send("bad signature");
  next();
}
twilioRouter.use(verify);

const VOICES: Record<Lang, { voice: string; language: string }> = {
  hi: { voice: "Polly.Aditi", language: "hi-IN" }, // reads romanised Hinglish acceptably
  kn: { voice: "Google.kn-IN-Standard-A", language: "kn-IN" },
  ta: { voice: "Google.ta-IN-Standard-A", language: "ta-IN" },
  en: { voice: "Polly.Raveena", language: "en-IN" },
};

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function speak(text: string, lang: Lang): Promise<string> {
  const clip = await synthesize(text, lang);
  if (clip && config.publicBaseUrl) return `<Play>${config.publicBaseUrl}/audio/${clip.id}.mp3</Play>`;
  const v = VOICES[lang];
  return `<Say voice="${v.voice}" language="${v.language}"><prosody rate="85%">${xml(text)}</prosody></Say>`;
}

const LANGUAGE_MENU = [
  { lang: "kn" as Lang, text: "ಕನ್ನಡಕ್ಕೆ 2 ಒತ್ತಿ." },
  { lang: "ta" as Lang, text: "தமிழுக்கு 3 அழுத்துங்க." },
];

async function twiml(out: TurnOutput, opts: { menu?: boolean } = {}): Promise<string> {
  const said = await speak(out.reply, out.lang);
  if (out.ended) return `<?xml version="1.0" encoding="UTF-8"?><Response>${said}<Hangup/></Response>`;
  const menu = opts.menu ? (await Promise.all(LANGUAGE_MENU.map((m) => speak(m.text, m.lang)))).join("") : "";
  return `<?xml version="1.0" encoding="UTF-8"?><Response>
  <Gather input="speech dtmf" numDigits="1" language="${LANG_BCP47[out.lang]}" speechTimeout="auto" timeout="8"
          actionOnEmptyResult="true" action="/twilio/gather" method="POST">${said}${menu}</Gather>
  <Redirect method="POST">/twilio/gather</Redirect>
</Response>`;
}

twilioRouter.post("/voice", async (req, res) => {
  const callSid = String(req.body.CallSid ?? `local-${Date.now()}`);
  const callbackTxn = req.query.mode === "callback" && typeof req.query.txn === "string" ? getTxn(req.query.txn) : null;
  // Inbound: the caller is From. Outbound callback: the caller is the transaction's payer.
  const phone = callbackTxn?.payerPhone ?? (config.demoPhoneOverride || fromE164(String(req.body.From ?? "")));
  const { out } = await startSession({ id: callSid, channel: "phone", callerPhone: phone, callbackTxnId: callbackTxn?.id });
  res.type("text/xml").send(await twiml(out, { menu: !callbackTxn }));
});

twilioRouter.post("/gather", async (req, res) => {
  const callSid = String(req.body.CallSid ?? "");
  const s = await loadSession(callSid);
  if (!s) {
    // Server restarted mid-call: start over politely.
    const { out } = await startSession({ id: callSid, channel: "phone", callerPhone: config.demoPhoneOverride || fromE164(String(req.body.From ?? "")) });
    return res.type("text/xml").send(await twiml(out, { menu: true }));
  }
  const digit = String(req.body.Digits ?? "");
  const pick: Record<string, Lang> = { "1": "hi", "2": "kn", "3": "ta", "4": "en" };
  if (pick[digit]) {
    s.lang = pick[digit];
    s.langLocked = true;
    await saveSession(s);
    const out: TurnOutput = { reply: t(s.lang, "again"), lang: s.lang, card: s.card, cardTitle: "", transcript: "", phase: s.phase, ended: false, events: [] };
    return res.type("text/xml").send(await twiml(out));
  }
  const speech = String(req.body.SpeechResult ?? "");
  const confidence = req.body.Confidence !== undefined ? Number(req.body.Confidence) : undefined;
  const out = await handleTurn(callSid, { text: speech, confidence, language: LANG_BCP47[s.lang], silence: !speech.trim() });
  res.type("text/xml").send(await twiml(out));
});

/** Incoming YES / NO reply to the week-later arrival check. */
twilioRouter.post("/sms", (req, res) => {
  const phone = fromE164(String(req.body.From ?? ""));
  const answer = String(req.body.Body ?? "").trim().toLowerCase();
  const yes = ["yes", "haan", "ha", "howdu", "aam", "ஆமாம்", "ಹೌದು"].includes(answer);
  const no = ["no", "nahi", "illa", "இல்லை", "ಇಲ್ಲ"].includes(answer);
  let reply = "Paisa Kahan: Please reply YES or NO to tell us whether the money arrived.";
  if (yes || no) {
    const txnId = recordArrivalReply(phone, yes);
    const txn = txnId ? getTxn(txnId) : null;
    if (txn) {
      reply = yes ? "Paisa Kahan: Thank you for confirming. We are glad your money arrived." : "Paisa Kahan: Thank you. Our team will call you about this payment. Never share a PIN or OTP.";
      if (no) createCase({ txnId: txn.id, callId: null, kind: "HUMAN_CALLBACK", amount: txn.amount,
        callerPhone: phone, language: "hi", summaryLine1: `Money not received after a week: Rs ${txn.amount} at ${txn.shopName}.`,
        summaryLine2: `Caller replied NO to the arrival follow-up. Reference ends ${txn.utr.slice(-4)}.` });
    } else reply = "Paisa Kahan: We could not find an open follow-up for this number. Please call our helpline.";
  }
  res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response><Message>${xml(reply)}</Message></Response>`);
});

const whatsappSessions = new Map<string, { sessionId: string; touchedAt: number }>();

/** WhatsApp voice notes use the same dialogue engine as web and phone calls. */
twilioRouter.post("/whatsapp", async (req, res) => {
  const from = String(req.body.From ?? "");
  const phone = config.demoPhoneOverride || fromE164(from);
  if (!phone || !config.twilioEnabled || !config.publicBaseUrl || !config.sttProviders.length) {
    return res.type("text/xml").send(`<?xml version="1.0"?><Response><Message>Voice-note help is not available right now. Please call our helpline.</Message></Response>`);
  }
  try {
    let entry = whatsappSessions.get(from);
    const redisId = await whatsappSessionFor(from);
    if (redisId && (!entry || entry.sessionId !== redisId)) entry = { sessionId: redisId, touchedAt: Date.now() };
    if (!entry || Date.now() - entry.touchedAt > 20 * 60000 || !await loadSession(entry.sessionId)) {
      const started = await startSession({ channel: "web", callerPhone: phone });
      entry = { sessionId: started.session.id, touchedAt: Date.now() };
      whatsappSessions.set(from, entry);
      await saveWhatsappSession(from, entry.sessionId);
    }
    const mediaUrl = String(req.body.MediaUrl0 ?? "");
    let out: TurnOutput;
    if (Number(req.body.NumMedia ?? 0) > 0 && mediaUrl) {
      const url = new URL(mediaUrl);
      if (url.protocol !== "https:" || !(url.hostname === "twilio.com" || url.hostname.endsWith(".twilio.com"))) throw new Error("unexpected media host");
      const downloaded = await fetch(url, { redirect: "error", headers: { Authorization: `Basic ${Buffer.from(`${config.twilioSid}:${config.twilioToken}`).toString("base64")}` }, signal: AbortSignal.timeout(15000) });
      if (!downloaded.ok) throw new Error(`media download failed: ${downloaded.status}`);
      const audio = Buffer.from(await downloaded.arrayBuffer());
      if (audio.length > 5 * 1024 * 1024) throw new Error("voice note too large");
      const stt = await transcribe(audio, downloaded.headers.get("content-type") || String(req.body.MediaContentType0 || "audio/ogg"), (await loadSession(entry.sessionId))?.lang ?? null);
      out = await handleTurn(entry.sessionId, { text: stt.text, confidence: stt.confidence, language: stt.language, silence: !stt.text.trim() });
    } else {
      out = await handleTurn(entry.sessionId, { text: String(req.body.Body ?? ""), confidence: 0.95 });
    }
    entry.touchedAt = Date.now();
    if (out.ended) { whatsappSessions.delete(from); await clearWhatsappSession(from); }
    else await saveWhatsappSession(from, entry.sessionId);
    const clip = await synthesize(out.reply, out.lang);
    const message = clip ? `<Message><Body>${xml(out.reply)}</Body><Media>${config.publicBaseUrl}/audio/${clip.id}.mp3</Media></Message>` : `<Message>${xml(out.reply)}</Message>`;
    res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response>${message}</Response>`);
  } catch (error) {
    console.warn(`[whatsapp] ${(error as Error).message}`);
    res.type("text/xml").send(`<?xml version="1.0"?><Response><Message>Sorry, I could not hear that note. Please send it again or call our helpline.</Message></Response>`);
  }
});
