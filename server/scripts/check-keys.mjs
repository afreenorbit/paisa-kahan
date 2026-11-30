// Checks every provider key set in ../.env with a cheap, read-only (or tiny) request.
// Run: npm run check-keys -w server   — never prints key values, never sends SMS/calls/refunds.
const env = (k) => (process.env[k] ?? "").trim();
const basic = (u, p) => `Basic ${Buffer.from(`${u}:${p}`).toString("base64")}`;

async function call(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

const checks = {
  async groq() {
    if (!env("GROQ_API_KEY")) return null;
    const model = env("GROQ_MODEL") || "openai/gpt-oss-20b";
    const r = await call("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${env("GROQ_API_KEY")}`, "content-type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply with just: ok" }], max_completion_tokens: 50 }),
    });
    return `${model} replied "${(r.choices?.[0]?.message?.content ?? "").trim().slice(0, 30)}"`;
  },
  async sarvam() {
    if (!env("SARVAM_API_KEY")) return null;
    const model = env("SARVAM_LLM_MODEL") || "sarvam-105b";
    const h = { "api-subscription-key": env("SARVAM_API_KEY"), "content-type": "application/json" };
    const r = await call("https://api.sarvam.ai/v1/chat/completions", {
      method: "POST", headers: h,
      body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply with just: ok" }], max_tokens: 50 }),
    });
    const tts = await call("https://api.sarvam.ai/text-to-speech", {
      method: "POST", headers: h,
      body: JSON.stringify({ text: "नमस्ते", target_language_code: "hi-IN", model: "bulbul:v3", speaker: env("SARVAM_TTS_SPEAKER") || "priya" }),
    });
    return `${model} replied "${(r.choices?.[0]?.message?.content ?? "").trim().slice(0, 30)}", TTS returned ${tts.audios?.length ?? 0} clip(s)`;
  },
  async twilio() {
    const sid = env("TWILIO_ACCOUNT_SID"), tok = env("TWILIO_AUTH_TOKEN"), num = env("TWILIO_PHONE_NUMBER");
    if (!sid && !tok) return null;
    const auth = { authorization: basic(sid, tok) };
    const acct = await call(`https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, { headers: auth });
    let numberNote = "TWILIO_PHONE_NUMBER not set";
    if (num) {
      const nums = await call(`https://api.twilio.com/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(num)}`, { headers: auth });
      numberNote = nums.incoming_phone_numbers?.length ? "number is on this account" : "number NOT found on this account";
    }
    return `account ${acct.status} (${acct.type}), ${numberNote}`;
  },
  async razorpay() {
    const id = env("RAZORPAY_KEY_ID"), secret = env("RAZORPAY_KEY_SECRET");
    if (!id && !secret) return null;
    const r = await call("https://api.razorpay.com/v1/payments?count=1", { headers: { authorization: basic(id, secret) } });
    return `${id.startsWith("rzp_test_") ? "TEST" : "LIVE (!)"} mode, ${r.count ?? 0} recent payment(s) visible`;
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(checks)) {
  try {
    const out = await fn();
    console.log(out === null ? `-  ${name.padEnd(9)} not set (local fallback)` : `OK ${name.padEnd(9)} ${out}`);
  } catch (e) {
    failed++;
    console.log(`XX ${name.padEnd(9)} ${e.message}`);
  }
}
process.exit(failed ? 1 : 0);
