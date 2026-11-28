# Paisa Kahan? Build plan

A voice helpline that tells a first-time UPI user where their money went after a failed payment to a shop: in Hindi, Kannada or Tamil, in under two minutes, with no UTR, and never asking for a PIN.

This file is the source of truth for what we build and in what order. Each phase ends in something that runs and can be demoed. Later phases only add real-world integrations behind interfaces that earlier phases already defined, so the demo never breaks when a key is missing.

---

## 0. Guiding rules (apply to every phase)

1. **Voice only for the caller.** Nothing in the caller flow needs reading or typing. Every reply is spoken; the one-line text and the coloured card are a backup for whoever is standing next to them.
2. **Never guess.** Speech-to-text confidence below 0.6 means we ask again. The amount is always read back before we act on it.
3. **Never touch secrets.** If the caller starts saying a PIN, OTP, CVV or card number, we interrupt, and the digits are removed *before* the text is stored, logged, shown or sent to any model or third party.
4. **Money only flows in.** The system can issue refunds to the payer. It has no code path that collects money from a caller.
5. **Every provider is swappable and optional.** Each real service (Groq, Sarvam, Twilio, Razorpay) sits behind an interface with a local fallback. No keys means the prototype still works end to end with mock or browser providers.
6. **The rule engine owns the conversation; the LLM only extracts.** The dialogue is a deterministic state machine we can test. An LLM (Groq or Sarvam) turns a messy code-mixed sentence into `{intent, amount, shop_name, time_hint, language}`; the state machine decides what to say. That keeps replies predictable and auditable, and the tests run offline.

---

## 1. Architecture

```
                         ┌──────────────────────────── server (Node 24 + Express + TypeScript) ────────────────────────────┐
 Browser caller screen ──┤ /api/session, /api/session/:id/turn, /api/session/:id/audio                                    │
 (Web Speech / mic)      │                                                                                                  │
                         │   Dialogue engine (state machine)  ◄── NLU: rules (always)  +  Groq / Sarvam LLM (when key set) │
 Phone call (Twilio) ────┤ /twilio/voice, /twilio/gather          │                                                         │
                         │                                         ├── Matcher: last 10 days of transactions for caller     │
 Razorpay webhooks ──────┤ /webhooks/razorpay                      ├── Actions: refund (Razorpay | mock), case, SMS, callback│
                         │                                         └── Replies: hi / kn / ta / en templates                 │
 Shop owner dashboard ───┤ /api/cases, /api/cases/:id/approve                                                              │
                         │                                                                                                  │
                         │   Providers: STT (Sarvam | browser) · TTS (Sarvam | browser) · SMS (Twilio | console)             │
                         │              Voice (Twilio) · Refunds (Razorpay | mock) · LLM (Groq | Sarvam | rules)             │
                         │   Storage: node:sqlite (transactions, cases, calls, turns, sms_log, refunds)                      │
                         │   Scheduler: deadline watcher → callback + SMS when a bank misses T+1                             │
                         └──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Repository layout

```
paisa-kahan/
  BUILDPLAN.md            this file
  README.md               how to run, env vars, demo script
  package.json            npm workspaces: server, web
  .env.example            every key, all optional
  server/
    src/
      index.ts            Express app, routes, scheduler start
      config.ts           env parsing, provider mode report
      db.ts               node:sqlite schema + queries
      seed.ts             T1–T5 relative to "now" (IST)
      time.ts             IST helpers, "kal shaam 7:40" phrasing
      engine/
        types.ts          session state, turn input/output
        engine.ts         the dialogue state machine
        nlu.ts            rule-based extraction (amounts, shops, time, yes/no, intents)
        numbers.ts        spoken numbers: "saade chaar sau", "naanooru aivattu", "four fifty"
        sensitive.ts      PIN/OTP/card detection and redaction
        matcher.ts        transaction matching + disambiguation
        replies.ts        all spoken lines in hi, kn, ta, en
        summary.ts        2-line case summary for the dashboard
      providers/
        llm.ts            Groq → Sarvam JSON extraction (+ timeout, fallback to rules)
        speech.ts         STT: Sarvam saaras:v4 → Groq Whisper; TTS: Sarvam bulbul + Hindi transliteration
        sms.ts            Twilio SMS | console log
        voice.ts          Twilio outbound callback
        refunds.ts        Razorpay refunds | mock
        gateway.ts        Razorpay payment lookup → our transaction statuses
      routes/
        api.ts            web caller + dashboard API
        twilio.ts         TwiML voice webhooks (real phone calls)
        razorpay.ts       refund webhooks (signature verified)
      scheduler.ts        deadline watcher
    test/
      acceptance.test.ts  the DONE WHEN list, as scripted conversations
      nlu.test.ts         numbers, shops, time hints, redaction
  web/
    src/
      main.tsx, App.tsx   routes: / (caller), /dashboard
      caller/             CallerScreen, MicButton, Waveform, StatusCard, useCall (speech loop)
      dashboard/          Dashboard, CaseCard
      lib/                api client, speech helpers, client-side redaction
```

### Data model (SQLite)

| table | key columns |
|---|---|
| `transactions` | id, payer_phone, amount (rupees), shop_id, shop_name, paid_at, status (`DEBITED_NOT_RECEIVED` \| `RECEIVED_ORDER_FAILED` \| `SUCCESS` \| `REFUNDED`), reversal_deadline, gateway_payment_id, utr |
| `shops` | id, name, category, aliases (JSON), owner_phone |
| `calls` | id, channel (`web` \| `phone`), caller_phone, language, started_at, ended_at, outcome, resolved_without_human, seconds_to_answer |
| `turns` | call_id, role, text (**always redacted**), confidence, created_at |
| `cases` | id, txn_id, call_id, kind (`REFUND_APPROVAL` \| `HUMAN_CALLBACK` \| `BANK_DELAY`), status, amount, summary_line1, summary_line2, created_at, resolved_at |
| `refunds` | id, txn_id, amount, provider, provider_refund_id, status |
| `sms_log` | to, body, provider, provider_id, created_at |

### Transaction statuses → what the caller hears

| status | condition | reply (Hindi) | card | side effect |
|---|---|---|---|---|
| `DEBITED_NOT_RECEIVED` | before deadline | "Aapka paisa surakshit hai. Shop ko nahi mila. Bank [date] tak wapas karega. Dobara payment mat kijiye." | green | none |
| `RECEIVED_ORDER_FAILED` | amount ≤ Rs 500 | "...120 rupaye abhi wapas bhej diye, 1-2 ghante mein aa jayenge." | green | refund now |
| `RECEIVED_ORDER_FAILED` | amount > Rs 500 | "Ye shop owner ko bhej diya hai. Wo 24 ghante mein wapas karenge..." | amber | dashboard case |
| `DEBITED_NOT_RECEIVED` | deadline passed | "Bank ne der ki hai. Aapko [days × Rs 100] muavza milega." + step-by-step complaint guide | red | SMS reference, case |
| `SUCCESS` | — | "Ye payment safal tha, shop ko paisa mil gaya." | green | none |

Every call closes with: "Hum kabhi PIN ya OTP nahi maangenge. Aur kuch?"

---

## 2. Phases

### Phase 1 — Core engine, offline (no keys needed)
Goal: the whole conversation works as text in, text out, and is covered by tests.

- [x] SQLite schema + seed T1–T5 for 9000000001, dates relative to now in IST
- [x] Rule NLU: amounts in digits and spoken words (Hindi, Kannada, Tamil, English), shop aliases in Latin and native scripts, time hints (aaj/kal/parson, ninne/monne, nethu/munthanaal, shaam/raat), yes/no in all four languages ("haan / howdu / aamaam / yes / correct"), "ho gaya", human request, panic/anger words
- [x] Language detection from first sentence (script + keyword votes), then sticky
- [x] Matcher over last 10 days; one match → confirm; two → one distinguishing question ("Medical store ya bakery?"); none → "Kis number se pay kiya tha?" → then offer a human callback
- [x] State machine with every rule from the spec: low confidence (< 0.6) re-ask, yes/no-only mode after two failures, amount read-back and re-ask on "nahi", 8-second silence prompt, end + SMS after three silences, reassurance on panic, human handoff case, closing line
- [x] Sensitive-data guard: interrupt on PIN/OTP/card, strip digits before storage, logs, UI and LLM
- [x] Status replies + side effects (refund, case, SMS, compensation maths)
- [x] Acceptance tests for every DONE WHEN item

**Exit:** `npm test` green.

### Phase 2 — Web prototype (browser voice)
Goal: the demo from the brief, on a phone-sized screen, using the browser's own speech.

> The UI talks to the server only through the contract in [`docs/API.md`](docs/API.md). The checklist below is the spec the UI must meet.

- [x] Caller screen: one big round mic button, live waveform (Web Audio analyser), transcript, big status card (green/amber/red), one-line reply
- [x] Call loop: tap once → greeting spoken → listens automatically → sends final transcript + confidence → speaks reply (slow rate) → listens again; 8 s silence timer starts after each reply
- [x] Browser speech recognition in the caller's language (`hi-IN`, `kn-IN`, `ta-IN`), switching after the first sentence
- [x] Transcript shows only server-redacted text; interim results are never displayed raw
- [x] Shop owner dashboard: escalated cases with amount, time, two-line summary, **Approve refund**; human callbacks get **Mark called**; polls every 3 s
- [x] Hidden dev panel (`?dev=1`): quick phrases for T1–T5, confidence slider, silence button, reset seed. For testers only; the caller never needs it.

**Exit:** backend paths verified by `server/test/acceptance.test.ts`; browser microphone and live provider checks remain for the key-enabled validation pass. The `?dev=1&manual=1` route resolves seeded cases without a microphone.

### Phase 3 — Real AI providers
Goal: better understanding and natural Indian-language voices.

- [x] **LLM extraction, whichever key is present:** Groq (`openai/gpt-oss-20b` by default, JSON mode) first, then Sarvam (`sarvam-105b`, reasoning off), then rules. Each call has a hard 4 s timeout; invalid JSON or an error moves to the next provider. Output is validated with a Zod schema. Rules always run too; a digit amount from rules wins over the LLM if they disagree. Text containing PIN/OTP is never sent.
- [x] **Speech-to-text chain:** Sarvam `saaras:v4` first, then Groq Whisper (`whisper-large-v3`, `verbose_json`, confidence from segment `avg_logprob` and `no_speech_prob`), then the browser.
- [x] **Sarvam speech-to-text** (`saaras:v4`, `language_code: unknown` so it detects Hindi/Kannada/Tamil; built for code-mixed Indian speech). The browser records with MediaRecorder and uploads when the server reports Sarvam is on. Sarvam returns no word confidence, so confidence = f(language_probability, transcript length, empty result) — documented in `stt.ts` and tunable.
- [x] **Sarvam text-to-speech** (`bulbul:v3`, pace 0.85, calm female voice, `hi-IN`/`kn-IN`/`ta-IN`). Hindi replies are written in romanised Hinglish for display, so they go through Sarvam **transliterate** to Devanagari before speaking. Falls back to browser `speechSynthesis`.
- [ ] Later: Sarvam streaming STT over WebSocket to cut latency; keyterms list (shop names) for better recognition.

**Status:** adapters built and typechecked; not yet run against live keys. The web UI uploads audio to `/api/session/:id/audio` when `/api/health` reports `serverStt: true`.

**Exit:** with `GROQ_API_KEY` and/or `SARVAM_API_KEY` set, a Kannada sentence is understood and the reply is spoken in Kannada.

### Phase 4 — Real phone calls and SMS (Twilio)
Goal: call a real number from a keypad phone.

- [x] `POST /twilio/voice`: greeting via `<Say>` (or `<Play>` of Sarvam audio when configured) inside `<Gather input="speech dtmf" language="hi-IN" speechTimeout="auto" timeout="8" actionOnEmptyResult="true">`. "Kannada ke liye 2, Tamil ke liye 3" sets the recognition language for the rest of the call.
- [x] `POST /twilio/gather`: `SpeechResult` + `Confidence` → engine turn → TwiML reply → next `<Gather>`. Empty result = silence. `end` → `<Hangup/>`.
- [x] Twilio request signature validation (`twilio.validateRequest`) when `TWILIO_AUTH_TOKEN` is set
- [x] Caller ID → payer phone (`+91XXXXXXXXXX` → 10 digits); `DEMO_PHONE_OVERRIDE` maps any caller to 9000000001 for demos
- [x] SMS via Twilio Messages API (reference number, callback number), console fallback
- [x] Outbound callback (`calls.create`) from the deadline scheduler
- [x] WhatsApp voice notes (Twilio WhatsApp sender → media URL → Sarvam or Groq STT → engine → Sarvam TTS audio reply). Live provider validation waits for keys.

**India go-live note.** Twilio cannot easily give us an Indian local number, and transactional SMS in India needs DLT registration (entity, header, template IDs). For the Bengaluru pilot we keep the `voice` and `sms` interfaces and add an **Exotel** (or Plivo) voice adapter and an **MSG91** SMS adapter with DLT templates. Twilio is used for development with a verified test number.

**Status:** TwiML routes built; not yet tested on a live Twilio number.

**Exit:** calling the Twilio number and saying "Kal shaam medical store pe 450 kata" gets the T1 reply spoken back.

### Phase 5 — Real payments (Razorpay)
Goal: refunds and lookups against the payment gateway, the partner that hosts the helpline.

- [x] Refunds: `payments.refund(paymentId, {amount, speed: "optimum", receipt, notes})` for ≤ Rs 500 on the call and for owner-approved cases. Mock provider records the refund locally when keys are absent.
- [x] Webhook `/webhooks/razorpay`: HMAC-SHA256 signature check on the raw body; `refund.processed` / `refund.failed` update our refund + transaction rows
- [x] Gateway sync (`gateway.ts`): pull recent payments for the merchant, match by `contact` (payer phone) and map to our statuses: `failed` after a customer-reported debit → `DEBITED_NOT_RECEIVED`; `captured` with an order marked failed in `notes` → `RECEIVED_ORDER_FAILED`; `captured` otherwise → `SUCCESS`. Seed data is used when sync is off.
- [ ] Razorpay Route/linked accounts so each shop's refunds come from its own balance (requires partner account mapping and Route activation).
- [x] Stable idempotency key per transaction for refund retries, persisted before calling Razorpay.

**Status:** refund, webhook and sync code built; live refunds need `RAZORPAY_TEST_PAYMENT_T2/T3` set to real test-mode payment ids.

**Exit:** in Razorpay test mode, a T2-style call produces a real test refund visible in the Razorpay dashboard.

### Phase 6 — Bank-delay follow-up
- [x] Scheduler every minute: `DEBITED_NOT_RECEIVED` past `reversal_deadline` and not yet followed up → SMS + outbound callback + `BANK_DELAY` case
- [x] Compensation: Rs 100 × full days past deadline (RBI TAT framework for failed transactions, T+1 reversal for UPI)
- [x] Voice-guided complaint, one step at a time, waiting for "ho gaya": open UPI app → find this payment in History → tap Help / Raise complaint → choose "money debited, not received" → submit
- [ ] Later: raise the dispute directly through the gateway partner's NPCI UDIR integration instead of guiding the caller

### Phase 7 — Pilot hardening
- [x] Auth for the dashboard (shop owner login via OTP to *the owner's* phone; never the caller's)
- [x] Metrics page: seconds from call start to "where is my money" answer (target < 120 s for 90% of calls), share resolved with no human, estimated duplicate payments avoided (same payer, same shop, same amount within 30 min of a stuck payment), week-later SMS follow-up "did it arrive?"
- [ ] Postgres instead of SQLite, Redis for sessions, horizontal Twilio webhooks
- [x] PII: encrypt phone numbers and stored conversation/SMS text at rest when the required production key is set, 30-day retention for turns, audit log of refunds
- [ ] Anti-impersonation: number printed only on QR stands and inside gateway SMS; caller-facing script never asks for anything secret; outbound calls always start with the shop name + last 4 digits of the transaction reference the caller already got by SMS
- [ ] Noise: VAD + noise suppression before STT; field-test recordings from real shop counters
- [ ] Load test: 100 concurrent calls (load harness ready; run after provider keys and pilot infrastructure are configured)

---

## 3. Environment variables

All optional. Missing keys switch that provider to its local fallback. `GET /api/health` reports which mode each provider is in.

| var | used for |
|---|---|
| `PORT` | server port (default 8787) |
| `PUBLIC_BASE_URL` | public https URL (ngrok) for Twilio + Razorpay webhooks |
| `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_STT_MODEL` | LLM extraction (first choice), Whisper speech-to-text (fallback) |
| `SARVAM_LLM_MODEL`, `LLM_PROVIDER`, `STT_PROVIDER` | Sarvam LLM model; provider order or `off` |
| `SARVAM_API_KEY`, `SARVAM_TTS_SPEAKER` | Indian-language STT + TTS (first choice), LLM (fallback) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` | calls + SMS |
| `DEMO_PHONE_OVERRIDE` | treat every caller as this phone (demo) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | refunds + webhooks |
| `GATEWAY_SYNC` | `razorpay` to pull real payments instead of seed |
| `CALLBACK_NUMBER` | number read out / SMSed for human callback |

---

## 4. Acceptance checklist (DONE WHEN)

- [x] Spoken requests for T1–T5 each get the correct reply and card colour
- [x] "450" alone triggers "Medical store ya bakery?"
- [x] T3 appears on the dashboard
- [x] "mera PIN 4..." triggers the interruption and no digits appear in the transcript
- [x] Low confidence never guesses; two failures → yes/no questions
- [x] "nahi" at confirmation re-asks only the amount; "saade chaar sau" = 450
- [x] No match → asks for the other number → offers a human callback
- [x] 8 s silence → "Main sun raha hoon"; 3 silences → end + SMS callback number
- [x] Asking for a human creates a dashboard case

## 5. Success metrics (pilot)

1. Minutes from first worry to knowing where the money is: < 2 min for 9 in 10 calls
2. Paid twice: half as many repeat payments in pilot shops
3. Money confirmed back on the week-later call: 85%, and zero callers who shared a PIN/OTP
