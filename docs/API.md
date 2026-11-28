# Backend API contract (for the web UI)

Server: `npm run dev -w server` → http://localhost:8787. The Vite dev server should proxy `/api` and `/audio` to it.

## Types

```ts
type Lang = "hi" | "kn" | "ta" | "en";
type CardColour = "green" | "amber" | "red" | "neutral";

interface Turn {
  reply: string;        // speak this, and show it (or its key sentence) as the one-line reply
  lang: Lang;           // the caller's language; switches after the first sentence, then sticks
  card: CardColour;     // status card colour
  cardTitle: string;    // status card headline, already in the caller's language
  transcript: string;   // what the caller said, ALREADY REDACTED (PIN/OTP removed). Show only this.
  phase: string;        // collect | ask_amount | confirm | disambiguate | ask_other_number | offer_human | yesno | guide | closing | ended
  ended: boolean;       // true → hang up after speaking `reply`
  events: string[];     // e.g. "pin:blocked", "refund:mock", "refund:razorpay", "case:refund_approval", "sms:reference"
  audio: { base64: string; mime: string } | null; // Sarvam TTS when SARVAM_API_KEY is set; otherwise null → use speechSynthesis
}
```

## Caller

| method | path | body | returns |
|---|---|---|---|
| GET | `/api/health` | | `{ ok, serverStt, providers: { llm, stt, tts, sms, voice, refunds, gateway, publicBaseUrl } }` |
| POST | `/api/session` | `{ phone?, lang? }` (phone defaults to 9000000001) | `{ sessionId, output: Turn, ...Turn }` (greeting) |
| POST | `/api/session/:id/turn` | `{ text, confidence?, language?, silence? }` | `Turn` |
| POST | `/api/session/:id/audio` | multipart, field `audio` (webm/ogg/wav) | `Turn & { stt: { provider, confidence, language } }` — only when health `serverStt` is `true` (Sarvam or Groq Whisper configured) |
| GET | `/api/session/:id/turns` | | redacted call log |

Rules the UI must keep:
- Never display interim/raw speech-recognition text. A caller may be reading out a PIN. Show `transcript` from the response only.
- After each reply finishes playing, listen again automatically. If 8 s pass with no speech, send `{ silence: true }`. The server ends the call after 3 silences.
- `confidence`: pass the recogniser's value (0–1). Below 0.6 the server re-asks instead of guessing. Omit it if the browser reports 0/unknown.
- Speech playback: if `audio` is set, play it; otherwise `speechSynthesis` with `hi-IN` / `kn-IN` / `ta-IN`, rate ≈ 0.85.
- Recognition language: `hi-IN` until the first reply, then `Turn.lang`.

## Partner sign-in

The dashboard uses a six-digit code sent to the registered shop owner's phone. Without an SMS provider, the code is printed in the server terminal. The verified session is carried by an HttpOnly, SameSite Strict cookie. Set `OPERATIONS_PHONE` for an operations login that can see all shops and pilot metrics. See [SETUP.md](SETUP.md) for seeded numbers and a walkthrough.

| method | path | body | returns |
|---|---|---|---|
| POST | `/api/auth/request` | `{ phone }` | `{ ok: true }` |
| POST | `/api/auth/verify` | `{ phone, code }` | `{ phone, role }` and session cookie |
| GET | `/api/auth/me` | | `{ phone, role }` or 401 |
| POST | `/api/auth/logout` | | `{ ok: true }` and clears cookie |

## Shop owner dashboard

| method | path | returns |
|---|---|---|
| GET | `/api/cases` | `Case[]` (open first; scoped to the signed-in owner's shops) |
| POST | `/api/cases/:id/approve` | refunds via Razorpay (or mock) and SMSes the caller. `REFUND_APPROVAL` cases only. 409 if not open |
| POST | `/api/cases/:id/called` | marks `HUMAN_CALLBACK` as CALLED, others as CLOSED |
| GET | `/api/metrics` | Pilot metrics (operations login only) |
| GET | `/api/transactions`, `/api/refunds`, `/api/sms` | debug lists (operations login only) |
| POST | `/api/dev/reset` | re-seed T1–T5 relative to now |

```ts
interface Case {
  id: string; txnId: string | null;
  kind: "REFUND_APPROVAL" | "HUMAN_CALLBACK" | "BANK_DELAY";
  status: "OPEN" | "REFUNDED" | "CALLED" | "CLOSED";
  amount: number | null; callerPhone: string; language: string | null;
  summaryLine1: string; summaryLine2: string;
  shopName: string | null; when: string | null; createdWhen: string; createdAt: number; resolvedAt: number | null;
}
```

## Test phrases that match the seed exactly

| case | say | then | expected |
|---|---|---|---|
| T1 | Kal shaam medical store pe 450 kata, unko mila nahi | haan | green, "Aapka paisa surakshit hai…" |
| T2 | Ravi angadi alli 120 rupees cut aaytu, item sikkilla | howdu | green, refunded on the call (Kannada) |
| T3 | Lakshmi mobiles mein 2400 rupaye gaye, recharge nahi hua | haan | amber, case on dashboard |
| T4 | Ganesh bakery pe kal raat 450 diye the | haan | green, payment went through |
| T5 | Ek hafte pehle Ravi kirana pe 300 kata, unko mila nahi | haan, then "ho gaya" ×4 | red, Rs 200 compensation, step-by-step guide |
| ambiguity | 450 | medical | "Medical store ya bakery?" then confirm T1 |
| PIN | mera PIN 4 5 6 7 hai | | "Ruk jaiye!…", `events` has `pin:blocked`, transcript has no digits |
| human | mujhe kisi insaan se baat karni hai | | amber, HUMAN_CALLBACK case |
