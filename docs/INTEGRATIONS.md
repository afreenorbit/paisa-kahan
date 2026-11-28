# Provider setup and boundaries

Start with [SETUP.md](SETUP.md) to use the complete local demo. Add keys to `.env` only after the matching provider account, sandbox, and webhook are ready. Never commit `.env`.

## Groq and Sarvam

`GROQ_API_KEY` enables structured extraction and Whisper speech-to-text. `SARVAM_API_KEY` enables Saaras speech-to-text, Bulbul text-to-speech, and language extraction fallback. `LLM_PROVIDER` and `STT_PROVIDER` can set a comma-separated provider order or `off`; `GET /api/health` reports the active order. Local rules always remain the last understanding fallback.

The browser sends recorded audio to `/api/session/:id/audio` only when server STT is available. The frontend uses microphone noise suppression and a simple voice-activity threshold. A future field test should tune that threshold using consented recordings from actual shop counters.

## Twilio phone, SMS, and WhatsApp

Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, and a public HTTPS `PUBLIC_BASE_URL`. Configure these webhooks on the Twilio number:

| Channel | Method and URL |
|---|---|
| Voice | `POST {PUBLIC_BASE_URL}/twilio/voice` |
| Incoming SMS for week-later YES/NO | `POST {PUBLIC_BASE_URL}/twilio/sms` |
| WhatsApp voice notes | `POST {PUBLIC_BASE_URL}/twilio/whatsapp` |

The app validates Twilio signatures when the auth token is set. WhatsApp voice notes also require a server STT key. With Sarvam TTS, a voice reply is attached to the WhatsApp response. `DEMO_PHONE_OVERRIDE=9000000001` lets a real test caller see seed payments; set `DEMO_DELIVER_TO` to a real test number to receive demo SMS and callbacks.

## MSG91 and Exotel for India

Set `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID` to use the MSG91 flow API instead of Twilio SMS. The current adapter sends the message as `VAR1`; the MSG91 account must have a matching approved DLT template, sender, and entity. Verify the exact template and localization with MSG91 before real delivery.

Set `EXOTEL_ACCOUNT_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_EXOPHONE`, and `EXOTEL_FLOW_URL` to originate bank-delay callbacks through an Exotel flow. The flow URL must be configured in Exotel to reach a voice bot. The current Exotel adapter starts that flow; Exotel's flow/stream configuration remains a partner setup step. Twilio continues to handle direct programmable voice in the repo.

## Razorpay refunds

Use `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` from a **test mode** account first. Set `RAZORPAY_TEST_PAYMENT_T2` and `RAZORPAY_TEST_PAYMENT_T3` to real captured test payment IDs; seed IDs beginning `pay_demo` always create local mock refunds. Set `RAZORPAY_WEBHOOK_SECRET` and configure `POST {PUBLIC_BASE_URL}/webhooks/razorpay` for refund events.

The app persists an idempotency key before each refund request and sends it as Razorpay's `X-Refund-Idempotency` header. A retry uses the same key, receipt, amount, and reason. The dashboard audit records the approving actor. Razorpay Route linked-account reversal has not been enabled: it needs the partner's linked-account mapping, Route activation, and confirmed transfer model.

## Storage and pilot operations

`PII_ENCRYPTION_KEY` must be a stable base64-encoded 32-byte key in production. It protects stored phone numbers, SMS bodies, transcripts, and case summaries. Existing plaintext rows migrate when a key is first supplied. `REDIS_URL` stores active dialogue sessions for two hours so another server process can restore a call; without Redis they remain in process memory.

SQLite remains the transaction and case database. Redis alone does not make the whole application horizontally scalable because cases, calls, and refunds still use local SQLite. A PostgreSQL primary-store migration is still required before running multiple server instances. Keep `SEED_ON_START=off` outside the local demo.

NPCI UDIR direct complaint submission also remains partner-gated. Public NPCI material confirms UDIR's role, but it does not publish the gateway partner's request, authentication, and callback contract. The caller still receives the complete guided complaint flow until those private API details are supplied.
