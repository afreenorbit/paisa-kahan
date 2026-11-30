# Paisa Kahan?

A voice helpline for money stuck in a failed UPI payment. The caller says what happened in Hindi, Kannada or Tamil; within two minutes they hear whether the shop got the money, when it comes back, and "don't pay again". Small refunds happen on the call. It never asks for a PIN or OTP.

- **Plan and phases:** [BUILDPLAN.md](BUILDPLAN.md)
- **Backend API for the UI:** [docs/API.md](docs/API.md)
- **Local setup, sign-in, and simulated data:** [docs/SETUP.md](docs/SETUP.md)
- **Provider keys, webhooks, and remaining partner setup:** [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md)

## Run it

**Quickest: Docker Compose.** No `.env` and no keys needed.

```bash
docker compose up --build   # open http://localhost:8787
```

Open `http://localhost:8787/?dev=1` for demo controls (sample phrases for cases T1–T5, no microphone needed). To turn on real providers, copy `.env.example` to `.env` and fill in any keys before `docker compose up`.

**Without Docker:** needs Node 22.13+ (uses the built-in `node:sqlite`).

```bash
npm install
cp .env.example .env      # optional: every key is optional
npm run dev               # server on :8787, web on :5173
npm test                  # acceptance tests for the brief's DONE WHEN list
```

Every key is optional, and the server uses whichever ones are present (see the comments in `.env.example`). With no keys the whole flow works offline: rule-based understanding, browser speech, console SMS, mock refunds. `GET /api/health` shows which provider each part is using.

The partner dashboard at `/dashboard` uses a six-digit SMS sign-in code sent only to a registered shop owner's number. Set `OPERATIONS_PHONE` for an operations login that can see all cases and metrics. In local development without an SMS provider, the code appears in the server console; production requires an SMS provider.

Production also requires `PII_ENCRYPTION_KEY` (32 random bytes, base64). With it, phone numbers and stored conversation/SMS text use AES-GCM encryption at rest; phone lookups use a keyed index prefix. Existing plaintext rows are migrated on startup. Keep the key backed up: losing it makes those rows unreadable. The scheduler deletes stored turns after 30 days.

## Deploy (Docker)

**Live demo:** https://paisa-kahan.80ysb56q7g32a.ap-south-1.cs.amazonlightsail.com/ (AWS Lightsail containers, Mumbai). Redeploy the current commit with `bash scripts/deploy-lightsail.sh`.

```bash
docker build -t paisa-kahan .
docker run -p 8787:8787 --env-file .env -e DEMO_SIGNIN=on paisa-kahan
```

One image builds the web app and runs the server on `$PORT` (default 8787), with `NODE_ENV=production`, so `PII_ENCRYPTION_KEY` is required. On Render: **New → Blueprint**, pick this repo (`render.yaml`), then paste the secrets. After the first deploy, set `PUBLIC_BASE_URL` to the `https://…onrender.com` URL.

`DEMO_SIGNIN=on` is for the public demo only. The seeded, fake shop owners `9000000101`–`9000000104` get their sign-in code on screen. Real numbers still need SMS. Without it, production dashboard sign-in needs Twilio or MSG91.

## Real integrations

| service | what it does here | turn on with |
|---|---|---|
| Groq | LLM extraction of `{intent, amount, shop, time, language}` from code-mixed speech (first choice); Whisper speech-to-text (fallback) | `GROQ_API_KEY` |
| Sarvam AI | Speech-to-text (`saaras:v4`, auto language detection) and calm Indian-language voices (`bulbul:v3`, pace 0.85) (first choice); LLM extraction (fallback) | `SARVAM_API_KEY` |
| Twilio | Real phone calls (`/twilio/voice` webhook, `<Gather input="speech">`), SMS, outbound callbacks | `TWILIO_*`, `PUBLIC_BASE_URL` |
| Razorpay | Refunds on the call (≤ Rs 500) and on owner approval, refund webhooks, payment sync | `RAZORPAY_*` (test keys) |

### Phone calls with Twilio

1. `ngrok http 8787` and put the https URL in `PUBLIC_BASE_URL`.
2. In the Twilio console set your number's Voice webhook to `POST {PUBLIC_BASE_URL}/twilio/voice`.
3. Set `DEMO_PHONE_OVERRIDE=9000000001` so your own phone sees the seeded payments, and `DEMO_DELIVER_TO` to your number to receive the SMS.
4. Call and say "Kal shaam medical store pe 450 kata". Press 2 for Kannada, 3 for Tamil.

For the seven-day "did it arrive?" follow-up, also point the number's Messaging webhook to `POST {PUBLIC_BASE_URL}/twilio/sms`. The operations login can see answer time, share resolved without a person, possible repeat payments avoided, and confirmed arrival at `/dashboard/metrics`.

WhatsApp voice notes use `POST {PUBLIC_BASE_URL}/twilio/whatsapp` as the Twilio WhatsApp sender's inbound webhook. They need Twilio, a server-side STT provider (Sarvam or Groq), and a public HTTPS URL. If Sarvam TTS is configured, the reply includes a voice clip.

For India SMS delivery, set `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID` after configuring a matching approved DLT template in MSG91. The template must have a `VAR1` slot for the message body. Without these values, Twilio or the console fallback remains in use. Razorpay refunds use a persisted idempotency key so a retry sends the same request.

For an India pilot, replace Twilio with an Indian voice provider (Exotel / Plivo) and DLT-registered SMS (MSG91); see BUILDPLAN Phase 4.

### Refunds with Razorpay test mode

Create two test payments (Rs 120 and Rs 2,400) in Razorpay test mode, put their ids in `RAZORPAY_TEST_PAYMENT_T2` / `_T3`, and add a webhook to `{PUBLIC_BASE_URL}/webhooks/razorpay` for `refund.processed` and `refund.failed`. Without real ids, refunds are recorded as mock refunds.

## Layout

```
server/   Express + TypeScript: dialogue engine, providers, routes, scheduler, tests
web/      React caller screen (mobile) + shop owner dashboard
docs/     API contract
```

## Safety rules built into the engine

- Anything that looks like a PIN, OTP, CVV or card number is cut out **before** it is stored, logged, shown, or sent to any LLM or other service, and the caller is interrupted.
- Below 0.6 speech confidence it asks again, never guesses; the amount is always read back before acting.
- It can only send money back to the payer.
