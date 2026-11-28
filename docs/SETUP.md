# Local setup and demo

This guide uses the seeded data and no paid API keys. The frontend, dialogue rules, mock refunds, and console SMS all work locally. Live calls, speech services, and payment refunds need their provider keys and setup described in [INTEGRATIONS.md](INTEGRATIONS.md).

## Start the app

Requirements: Node 22.13+ and npm. From the repository root:

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Open <http://localhost:5173/> for the caller screen and <http://localhost:5173/dashboard> for the partner dashboard. The API runs on port 8787. Leave the terminal open: local SMS sign-in codes appear there.

The demo uses caller `9000000001` and five transactions. By default the server reseeds them on startup. Set `SEED_ON_START=off` in `.env` to preserve locally created cases, refunds, and call records across restarts. `POST /api/dev/reset` resets the seed in development only.

## Sign in to the partner dashboard

Open `/dashboard` and enter the **shop owner's number**, not the caller's number. The seeded owners are:

| Shop | Owner sign-in number | Seeded payment |
|---|---|---|
| Shree Medical | `9000000101` | T1, ₹450 bank reversal |
| Ravi Kirana | `9000000102` | T2, ₹120 refund; T5, ₹300 bank delay |
| Lakshmi Mobiles | `9000000103` | T3, ₹2,400 owner approval |
| Ganesh Bakery | `9000000104` | T4, ₹450 successful payment |

Click **Send code**. Without SMS keys, the server terminal prints a line such as `[sms → 9000000103] Paisa Kahan partner sign-in code: 123456`. Enter that six-digit code on the page. It expires in five minutes, allows five attempts, and can be requested again after one minute. Sign out from the dashboard header when done.

An owner sees only cases belonging to their shop. A case with no matched transaction is reserved for operations. For an operations login, set `OPERATIONS_PHONE=9000000999` in `.env`, restart the server, request a code for that number, and read it from the terminal. Operations can see all cases and `/dashboard/metrics`.

## Create demo cases without a microphone

Open <http://localhost:5173/?dev=1&manual=1>. The `manual` flag uses sample phrase buttons instead of microphone input; replies can still be spoken by the browser. Open **Demo controls**, tap the microphone button once to start, and use the sample phrase buttons:

1. Select **T3 · Owner review**.
2. Select **Yes · Confirm**.
3. Sign in as `9000000103`. A ₹2,400 refund approval case appears. **Approve refund** records a mock refund when Razorpay test keys are absent.

For T1, T2, T4, or T5, start a fresh call and select the matching phrase, then **Yes · Confirm**. T5 continues through the guided complaint with **Done · Next step**. The dashboard refreshes cases every three seconds. The **Reset demo data** control clears local cases and recreates T1–T5; it is unavailable in production.

To try voice input, open the caller screen without `manual=1` in Chrome or Edge and allow microphone access. Replies use the browser voice when Sarvam TTS is not configured. The app displays only the server's redacted final transcript; it never displays raw interim recognition text.

## Check the code before adding keys

```powershell
npm run build       # frontend production build and server typecheck
npm test            # offline dialogue and storage tests
```

The 100-conversation load harness is prepared but should be run against a disposable local or test environment only:

```powershell
npm run load -w server
```

The harness uses T1 and makes no refund calls. It reports success count and p50/p90/p99 answer latency. Live-provider validation can wait until the keys and sandbox accounts are configured.

## Review and publish a code change

The project uses `main` directly. After editing a component or provider, check the local change and keep the commit message tied to that piece of work:

```powershell
git status --short
git -c core.whitespace=cr-at-eol diff --check
npm run build
npm test
git add <files-you-changed>
git commit -m "Describe the completed change"
git push origin main
```

Only commit the files for the finished change. Keep `.env`, database files, and provider keys out of Git. For local demos after a pull, run `npm install` if the lockfile changed, then `npm run dev`.

## What the local demo simulates

| Feature | Without keys | With provider setup |
|---|---|---|
| Language understanding | Local rules | Groq, then Sarvam, then rules |
| Speech input | Browser recognition | Sarvam or Groq server STT |
| Spoken reply | Browser speech synthesis | Sarvam TTS |
| SMS / OTP | Printed to server terminal | MSG91 or Twilio |
| Refund | Mock record in SQLite | Razorpay test or live account |
| Phone call | Off | Twilio; Exotel outbound flow is optional |
| Storage | Local SQLite, in-memory sessions | Encrypted SQLite with optional Redis session sharing |

In production, configure a stable `PII_ENCRYPTION_KEY` and an SMS provider before starting. The key is required to decrypt existing private rows on later restarts. Keep it in a secret manager and back it up. See [INTEGRATIONS.md](INTEGRATIONS.md) for each key and webhook.
