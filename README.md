# Paisa Kahan · पैसा कहाँ?

**A voice helpline for money stuck in a failed UPI payment.**
You paid at the counter, the money left your account, and the shop says *not received*. Say what happened in your own words, in Hindi, Tamil, Kannada or English. In about two minutes you hear where the money is, when it comes back, and one clear instruction: **don't pay again yet.**

**[▶ Try the live demo](https://paisa-kahan.80ysb56q7g32a.ap-south-1.cs.amazonlightsail.com/)** · [How it works](#how-it-works) · [Run it locally](#run-it) · [API](docs/API.md) · [Build plan](BUILDPLAN.md)

![Paisa Kahan home: "Paid at the counter. Shop says not received?" with the helpline asking which language you speak](docs/screenshots/hero.png)

---

## Why

Most failed UPI payments sort themselves out: the bank reverses them within a few days, or the shop really did get the money. But at the counter, a worried first-time UPI user can't tell which. So they pay again, or they hand their PIN to whoever offers to "check". Paisa Kahan answers the one question they have, in their language, with no app, no form and no reference number.

- **No app, no typing.** Pick a language and talk.
- **Four languages.** हिंदी · தமிழ் · ಕನ್ನಡ · English, including code-mixed speech ("kal shaam medical store pe 450 kata").
- **An answer, not a ticket.** Safe and on its way back, refunded on the call, sent to the shop owner, or stop.
- **Never asks for a PIN or OTP.** If a caller starts saying one, it is cut out before anything is stored and the caller is stopped.

## The caller's three steps

Onboarding is built for a stressed person at a counter with a phone in one hand. It asks for the language first, then says in that language exactly what is enough to say, then shows the answer as a stamped receipt they can hold up to the shopkeeper.

![Step 1: pick your language. Step 2: "Don't worry, just tell us what happened" in Hindi, with hints. Step 3: the answer as a green receipt](docs/screenshots/onboarding.png)

## Four real calls

Every outcome below is a real conversation through the live engine. Each one replays in a single tap on the live site under **Meet the callers**, so it works without a microphone.

![Four answers: Sunita (Hindi) told her ₹450 is safe; Murugan (Tamil) refunded ₹120 on the call; Ramesh (Kannada) sent to the shop owner; Kamla Dadi stopped before she says her PIN](docs/screenshots/four-calls.png)

| Caller | What happened | What Paisa Kahan did |
|---|---|---|
| **Sunita** · Hindi | ₹450 debited at Shree Medical; the shop never got it | 🟢 Money is safe; the bank returns it by 4 Dec. **Don't pay again.** |
| **Murugan** · Tamil | ₹120 at Ravi Kirana; the shop got it but the order failed | 🟢 **Refunded during the call** (Razorpay), arrives in 1–2 hours |
| **Ramesh** · Kannada | ₹2,400 at Lakshmi Mobiles, above the auto-refund limit | 🟡 Case sent to the shop owner, who refunds within 24 h; callback scheduled |
| **Kamla Dadi** · Hindi | Starts reading out her UPI PIN | 🔴 **Stopped mid-sentence.** The digits are wiped before anything is stored, logged or sent to an AI |

![Meet the callers: four story cards, each with a one-tap "Play the call" button](docs/screenshots/meet-the-callers.png)

## For shop owners

Refunds above the on-call limit go to the shop owner's dashboard: one card per case, written in plain words, with a one-tap **Approve refund**. The owner signs in with a one-time code sent to their registered number.

![Shop owner dashboard: one open case, "Rs 2,400 to Lakshmi Mobiles, 2 days ago, 4:05 pm. Money reached the shop but the order failed", with an Approve refund button](docs/screenshots/dashboard.png)

<table><tr>
<td width="34%"><img src="docs/screenshots/mobile.png" alt="Phone view: headline then the helpline language step"></td>
<td>

### Made for the phone in your hand

On a phone, the headline comes first and the helpline sits directly under it. Nothing scrolls sideways, the tap targets are large, and the native-script fonts (Baloo, Mukta) render Devanagari, Tamil and Kannada cleanly.

### Try it in 60 seconds

1. Open the **[live demo](https://paisa-kahan.80ysb56q7g32a.ap-south-1.cs.amazonlightsail.com/)**.
2. No mic? Scroll to **Meet the callers** and tap **Play Sunita's call**.
3. With a mic: pick a language, tap the mic and say *"Kal shaam medical store pe 450 kata"*.
4. Shop owner view: **For shop owners** → sign in as `9000000103`. In the demo, the code fills in for you.

</td></tr></table>

## How it works

**The AI listens. Tested rules decide.** The language model only turns a messy sentence into structured fields. A deterministic state machine owns the conversation, so every reply is predictable, auditable and covered by tests that run offline. Every provider sits behind an interface with a local fallback, so the call never breaks.

```mermaid
flowchart LR
  A["Caller's voice<br/>Hindi · Tamil · Kannada · English"] --> B["Speech to text<br/>Sarvam Saaras → Groq Whisper"]
  B --> C["PIN guard<br/>digits wiped first"]
  C --> D["Understanding<br/>Groq LLM → Sarvam → rules"]
  D --> E["Rules engine<br/>decides every reply"]
  E --> F["Action<br/>Razorpay refund · owner case · callback"]
  E --> G["Voice reply<br/>Sarvam Bulbul → browser voice"]
```

| Layer | What it does | First choice → fallback |
|---|---|---|
| Speech to text | Auto-detects the language, handles code-mixing | Sarvam `saaras:v4` → Groq Whisper → browser speech |
| PIN guard | Strips anything that looks like a PIN, OTP, CVV or card number **before** it is stored, logged, shown or sent to any service | always on, no provider |
| Understanding | Extracts `{intent, amount, shop, time, language}` | Groq LLM → Sarvam LLM → rule-based |
| Rules engine | Matches the payment, picks the outcome, reads the amount back before acting | deterministic, 53 tests |
| Action | Refunds ≤ ₹500 on the call; larger ones to the owner; deadline scheduler and callbacks | Razorpay (test mode) → mock refund |
| Voice reply | Calm Indian-language voice at a slower pace | Sarvam `bulbul:v3` → browser voice |

### Safety rules built into the engine

- Anything that looks like a PIN, OTP, CVV or card number is cut out **before** it is stored, logged, shown, or sent to any LLM or other service, and the caller is interrupted.
- Below 0.6 speech confidence it asks again and never guesses. The amount is always read back before acting.
- It can only send money back to the payer. Refunds use a persisted idempotency key, so a retry repeats the same request.
- Phone numbers and stored conversation text are AES-GCM encrypted at rest. Stored turns are deleted after 30 days.

## Run it

**Quickest: Docker Compose.** No `.env` and no keys needed.

```bash
docker compose up --build   # open http://localhost:8787
```

Open `http://localhost:8787/?dev=1` for demo controls: sample phrases for cases T1–T5, no microphone needed. To turn on real providers, copy `.env.example` to `.env` and fill in any keys before `docker compose up`.

**Without Docker:** needs Node 22.13+ (it uses the built-in `node:sqlite`).

```bash
npm install
cp .env.example .env      # optional: every key is optional
npm run dev               # server on :8787, web on :5173
npm test                  # 53 acceptance tests for the brief's DONE WHEN list
```

Every key is optional. The server uses whichever keys are present (see the comments in `.env.example`). With no keys, the whole flow works offline: rule-based understanding, browser speech, console SMS and mock refunds. `GET /api/health` shows which provider each part is using.

The shop owner dashboard at `/dashboard` uses a six-digit SMS sign-in code, sent only to a registered shop owner's number. Set `OPERATIONS_PHONE` for an operations login that can see all cases and metrics (`/dashboard/metrics`: answer time, share resolved without a person, repeat payments avoided, confirmed arrival). In local development without an SMS provider, the code appears in the server console.

Production also requires `PII_ENCRYPTION_KEY` (32 random bytes, base64). Keep it backed up: losing it makes the encrypted rows unreadable. Existing plaintext rows are migrated on startup.

More detail: [local setup, sign-in and simulated data](docs/SETUP.md) · [provider keys and webhooks](docs/INTEGRATIONS.md) · [API contract](docs/API.md)

## Deploy (Docker)

**Live demo:** https://paisa-kahan.80ysb56q7g32a.ap-south-1.cs.amazonlightsail.com/ (AWS Lightsail containers, Mumbai). Redeploy the current commit with `bash scripts/deploy-lightsail.sh`.

```bash
docker build -t paisa-kahan .
docker run -p 8787:8787 --env-file .env -e DEMO_SIGNIN=on paisa-kahan
```

One image builds the web app and runs the server on `$PORT` (default 8787) with `NODE_ENV=production`, so `PII_ENCRYPTION_KEY` is required. On Render: **New → Blueprint**, pick this repo (`render.yaml`), then paste the secrets. After the first deploy, set `PUBLIC_BASE_URL` to the `https://…onrender.com` URL.

`DEMO_SIGNIN=on` is for the public demo only: the seeded, fake shop owners `9000000101`–`9000000104` get their sign-in code on screen. Real numbers still need SMS (Twilio or MSG91).

## Real integrations

| Service | What it does here | Turn on with |
|---|---|---|
| Groq | LLM extraction from code-mixed speech (first choice); Whisper speech-to-text (fallback) | `GROQ_API_KEY` |
| Sarvam AI | Speech-to-text (`saaras:v4`, auto language detection) and calm Indian-language voices (`bulbul:v3`, pace 0.85) (first choice); LLM extraction (fallback) | `SARVAM_API_KEY` |
| Twilio | Phone calls (`/twilio/voice`, `<Gather input="speech">`), SMS, outbound callbacks, WhatsApp voice notes | `TWILIO_*`, `PUBLIC_BASE_URL` |
| Razorpay | Refunds on the call (≤ ₹500) and on owner approval, refund webhooks, payment sync | `RAZORPAY_*` (test keys) |
| MSG91 | DLT-registered SMS for India | `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` |

The live demo runs as a web helpline. The Twilio voice and SMS routes are built and tested, but the trial account has no Indian number yet. For an India pilot, the plan swaps in an Indian voice provider (Exotel or Plivo) and MSG91 DLT SMS; see BUILDPLAN Phase 4.

<details>
<summary><b>Phone calls with Twilio</b></summary>

1. Run `ngrok http 8787` and put the https URL in `PUBLIC_BASE_URL`.
2. In the Twilio console, set your number's Voice webhook to `POST {PUBLIC_BASE_URL}/twilio/voice`.
3. Set `DEMO_PHONE_OVERRIDE=9000000001` so your own phone sees the seeded payments, and set `DEMO_DELIVER_TO` to your number to receive the SMS.
4. Call and say "Kal shaam medical store pe 450 kata". Press 2 for Kannada or 3 for Tamil.

For the seven-day "did it arrive?" follow-up, also point the number's Messaging webhook to `POST {PUBLIC_BASE_URL}/twilio/sms`. WhatsApp voice notes use `POST {PUBLIC_BASE_URL}/twilio/whatsapp` as the WhatsApp sender's inbound webhook. They need a server-side STT provider (Sarvam or Groq) and a public HTTPS URL.
</details>

<details>
<summary><b>Refunds with Razorpay test mode</b></summary>

Create two test payments (₹120 and ₹2,400) in Razorpay test mode and put their ids in `RAZORPAY_TEST_PAYMENT_T2` / `_T3`. Then add a webhook to `{PUBLIC_BASE_URL}/webhooks/razorpay` for `refund.processed` and `refund.failed`. Without real ids, refunds are recorded as mock refunds.
</details>

## Walkthrough video

<a href="video/"><img src="docs/screenshots/video-poster.jpg" alt="Walkthrough video still: Sunita's call answered in Hindi" width="640"></a>

A 2:42 walkthrough that follows the four callers through the real UI. It is built in code with [Remotion](https://www.remotion.dev/) from screenshots of the app, with Sarvam voices and captions in each caller's script plus English. To rebuild it, run `cd video && npm install && npx remotion render src/index.ts PaisaKahanStory out/paisa-kahan-story.mp4`.

## Repo layout

```
server/            Express + TypeScript: dialogue engine, providers, routes, scheduler, 53 tests
web/               React + Vite: caller helpline (mobile first) + shop owner dashboard
docs/              API contract, setup, integrations, README screenshots
video/             Remotion project for the walkthrough video (scripts/readme-shots.mjs retakes these screenshots)
scripts/           Lightsail deploy
Dockerfile         One image: builds the web app, runs the server
docker-compose.yml No-keys local run
```
