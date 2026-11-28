// Reads env once per call so tests can flip modes. Every key is optional.
const env = (k: string) => (process.env[k] ?? "").trim();

export const config = {
  get port() { return Number(env("PORT") || 8787); },
  get publicBaseUrl() { return env("PUBLIC_BASE_URL").replace(/\/$/, ""); },
  get callbackNumber() { return env("CALLBACK_NUMBER") || "1800-000-0000"; },
  get demoPhoneOverride() { return env("DEMO_PHONE_OVERRIDE"); },
  /** Real number that demo callbacks/SMS for the fake seed phone 9000000001 are routed to. */
  get demoDeliverTo() { return env("DEMO_DELIVER_TO"); },

  get anthropicKey() { return env("ANTHROPIC_API_KEY"); },
  get claudeModel() { return env("CLAUDE_MODEL") || "claude-opus-5-5"; },
  get llmEnabled() { return !!env("ANTHROPIC_API_KEY") && env("LLM_MODE") !== "off"; },

  get sarvamKey() { return env("SARVAM_API_KEY"); },
  get sarvamSpeaker() { return env("SARVAM_TTS_SPEAKER") || "priya"; },
  get sarvamEnabled() { return !!env("SARVAM_API_KEY"); },

  get twilioSid() { return env("TWILIO_ACCOUNT_SID"); },
  get twilioToken() { return env("TWILIO_AUTH_TOKEN"); },
  get twilioNumber() { return env("TWILIO_PHONE_NUMBER"); },
  get twilioEnabled() { return !!(env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && env("TWILIO_PHONE_NUMBER")); },

  get razorpayKeyId() { return env("RAZORPAY_KEY_ID"); },
  get razorpaySecret() { return env("RAZORPAY_KEY_SECRET"); },
  get razorpayWebhookSecret() { return env("RAZORPAY_WEBHOOK_SECRET"); },
  get razorpayEnabled() { return !!(env("RAZORPAY_KEY_ID") && env("RAZORPAY_KEY_SECRET")); },
  get gatewaySync() { return env("GATEWAY_SYNC") === "razorpay"; },

  get instantRefundLimit() { return Number(env("INSTANT_REFUND_LIMIT") || 500); },
  get schedulerEnabled() { return env("SCHEDULER") !== "off"; },
};

export function providerModes() {
  return {
    llm: config.llmEnabled ? `claude (${config.claudeModel})` : "rules only",
    stt: config.sarvamEnabled ? "sarvam saaras:v4" : "browser",
    tts: config.sarvamEnabled ? `sarvam bulbul:v3 (${config.sarvamSpeaker})` : "browser",
    sms: config.twilioEnabled ? "twilio" : "console",
    voice: config.twilioEnabled ? "twilio" : "off",
    refunds: config.razorpayEnabled ? "razorpay" : "mock",
    gateway: config.gatewaySync && config.razorpayEnabled ? "razorpay sync" : "seed data",
    publicBaseUrl: config.publicBaseUrl || null,
  };
}
