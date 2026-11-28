// Reads env once per call so tests can flip modes. Every key is optional.
const env = (k: string) => (process.env[k] ?? "").trim();

export const config = {
  get port() { return Number(env("PORT") || 8787); },
  get publicBaseUrl() { return env("PUBLIC_BASE_URL").replace(/\/$/, ""); },
  get callbackNumber() { return env("CALLBACK_NUMBER") || "1800-000-0000"; },
  get operationsPhone() { return env("OPERATIONS_PHONE"); },
  get demoPhoneOverride() { return env("DEMO_PHONE_OVERRIDE"); },
  /** Real number that demo callbacks/SMS for the fake seed phone 9000000001 are routed to. */
  get demoDeliverTo() { return env("DEMO_DELIVER_TO"); },

  get groqKey() { return env("GROQ_API_KEY"); },
  get groqModel() { return env("GROQ_MODEL") || "openai/gpt-oss-20b"; },
  get groqSttModel() { return env("GROQ_STT_MODEL") || "whisper-large-v3"; },
  get groqEnabled() { return !!env("GROQ_API_KEY"); },

  get sarvamKey() { return env("SARVAM_API_KEY"); },
  get sarvamLlmModel() { return env("SARVAM_LLM_MODEL") || "sarvam-105b"; },
  get sarvamSpeaker() { return env("SARVAM_TTS_SPEAKER") || "priya"; },
  get sarvamEnabled() { return !!env("SARVAM_API_KEY"); },

  /** LLM providers to try, in order, among those whose key is set. LLM_PROVIDER=off → rules only. */
  get llmProviders(): LlmProvider[] {
    return pickProviders(env("LLM_PROVIDER"), ["groq", "sarvam"], { groq: this.groqEnabled, sarvam: this.sarvamEnabled });
  },
  get llmEnabled() { return this.llmProviders.length > 0; },

  /** Server-side speech-to-text providers to try, in order. Empty → the browser listens. */
  get sttProviders(): SttProvider[] {
    return pickProviders(env("STT_PROVIDER"), ["sarvam", "groq"], { sarvam: this.sarvamEnabled, groq: this.groqEnabled });
  },

  get twilioSid() { return env("TWILIO_ACCOUNT_SID"); },
  get twilioToken() { return env("TWILIO_AUTH_TOKEN"); },
  get twilioNumber() { return env("TWILIO_PHONE_NUMBER"); },
  get twilioEnabled() { return !!(env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && env("TWILIO_PHONE_NUMBER")); },
  get msg91Key() { return env("MSG91_AUTH_KEY"); },
  get msg91Template() { return env("MSG91_TEMPLATE_ID"); },
  get msg91Enabled() { return !!(this.msg91Key && this.msg91Template); },
  get exotelSid() { return env("EXOTEL_ACCOUNT_SID"); },
  get exotelKey() { return env("EXOTEL_API_KEY"); },
  get exotelToken() { return env("EXOTEL_API_TOKEN"); },
  get exotelPhone() { return env("EXOTEL_EXOPHONE"); },
  get exotelFlowUrl() { return env("EXOTEL_FLOW_URL"); },
  get exotelEnabled() { return !!(this.exotelSid && this.exotelKey && this.exotelToken && this.exotelPhone && this.exotelFlowUrl); },

  get razorpayKeyId() { return env("RAZORPAY_KEY_ID"); },
  get razorpaySecret() { return env("RAZORPAY_KEY_SECRET"); },
  get razorpayWebhookSecret() { return env("RAZORPAY_WEBHOOK_SECRET"); },
  get razorpayEnabled() { return !!(env("RAZORPAY_KEY_ID") && env("RAZORPAY_KEY_SECRET")); },
  get gatewaySync() { return env("GATEWAY_SYNC") === "razorpay"; },

  get instantRefundLimit() { return Number(env("INSTANT_REFUND_LIMIT") || 500); },
  get schedulerEnabled() { return env("SCHEDULER") !== "off"; },
};

export type LlmProvider = "groq" | "sarvam";
export type SttProvider = "sarvam" | "groq";

/**
 * `setting` is "auto" / empty (default order), "off", or a comma list like "sarvam,groq".
 * Providers without a key are always skipped.
 */
function pickProviders<P extends string>(setting: string, defaultOrder: P[], available: Record<P, boolean>): P[] {
  const s = setting.toLowerCase();
  if (s === "off" || s === "none" || s === "rules" || s === "browser") return [];
  const wanted = !s || s === "auto" ? defaultOrder : (s.split(",").map((x) => x.trim()).filter((x) => defaultOrder.includes(x as P)) as P[]);
  return wanted.filter((p) => available[p]);
}

const LLM_LABEL = { groq: () => `groq (${config.groqModel})`, sarvam: () => `sarvam (${config.sarvamLlmModel})` };
const STT_LABEL = { sarvam: () => "sarvam saaras:v4", groq: () => `groq (${config.groqSttModel})` };

export function providerModes() {
  return {
    llm: config.llmProviders.length ? `${config.llmProviders.map((p) => LLM_LABEL[p]()).join(" → ")} → rules` : "rules only",
    stt: config.sttProviders.length ? config.sttProviders.map((p) => STT_LABEL[p]()).join(" → ") : "browser",
    tts: config.sarvamEnabled ? `sarvam bulbul:v3 (${config.sarvamSpeaker})` : "browser",
    sms: config.msg91Enabled ? "msg91" : config.twilioEnabled ? "twilio" : "console",
    voice: config.exotelEnabled ? "exotel flow" : config.twilioEnabled ? "twilio" : "off",
    refunds: config.razorpayEnabled ? "razorpay" : "mock",
    gateway: config.gatewaySync && config.razorpayEnabled ? "razorpay sync" : "seed data",
    publicBaseUrl: config.publicBaseUrl || null,
  };
}
