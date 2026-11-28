// Twilio SMS and outbound calls. Without keys, SMS goes to the console and the sms_log table.
// India go-live: swap this file's internals for Exotel/Plivo (voice) and MSG91 with DLT templates (SMS).
import twilio from "twilio";
import { config } from "../config.js";
import { logSms } from "../db.js";
import { DEMO_PHONE } from "../seed.js";

let client: ReturnType<typeof twilio> | null = null;
function getClient() {
  if (!client) client = twilio(config.twilioSid, config.twilioToken);
  return client;
}

/** 10-digit Indian mobile → E.164. The seeded demo phone is fake, so route it to DEMO_DELIVER_TO if set. */
export function toE164(phone: string): string | null {
  if (phone === DEMO_PHONE) return config.demoDeliverTo || null;
  const d = phone.replace(/\D/g, "");
  if (/^[6-9]\d{9}$/.test(d)) return `+91${d}`;
  if (/^91[6-9]\d{9}$/.test(d)) return `+${d}`;
  if (phone.startsWith("+")) return phone;
  return null;
}

/** "+919000000001" / "09000000001" → "9000000001" */
export function fromE164(phone: string): string {
  const d = phone.replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

export async function sendSms(phone: string, body: string): Promise<{ provider: string; id: string | null }> {
  const to = toE164(phone);
  if (config.msg91Enabled && to) {
    try {
      const response = await fetch("https://control.msg91.com/api/v5/flow", {
        method: "POST", signal: AbortSignal.timeout(10000),
        headers: { authkey: config.msg91Key, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ template_id: config.msg91Template, short_url: "0", recipients: [{ mobiles: to.replace(/\D/g, ""), VAR1: body }] }),
      });
      const result = await response.json() as { type?: string; message?: string; request_id?: string };
      if (!response.ok || result.type === "error") throw new Error(result.message || `HTTP ${response.status}`);
      logSms(phone, body, "msg91", result.request_id ?? null);
      return { provider: "msg91", id: result.request_id ?? null };
    } catch (err) { console.warn(`[sms] msg91 failed: ${(err as Error).message}`); }
  }
  if (config.twilioEnabled && to) {
    try {
      const msg = await getClient().messages.create({ to, from: config.twilioNumber, body });
      logSms(phone, body, "twilio", msg.sid);
      return { provider: "twilio", id: msg.sid };
    } catch (err) {
      console.warn(`[sms] twilio failed: ${(err as Error).message}`);
    }
  }
  console.log(`[sms → ${phone}] ${body}`);
  logSms(phone, body, "console", null);
  return { provider: "console", id: null };
}

/** Outbound call that starts our voice flow in callback mode for one transaction. */
export async function placeCallback(phone: string, txnId: string): Promise<{ provider: string; id: string | null }> {
  const to = toE164(phone);
  if (config.exotelEnabled && to) {
    const form = new URLSearchParams({ From: to, CallerId: config.exotelPhone, Url: config.exotelFlowUrl, CallType: "trans" });
    const response = await fetch(`https://api.in.exotel.com/v1/Accounts/${encodeURIComponent(config.exotelSid)}/Calls/connect.json`, {
      method: "POST", signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Basic ${Buffer.from(`${config.exotelKey}:${config.exotelToken}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded" }, body: form,
    });
    const result = await response.json() as { Call?: { Sid?: string }; error?: string };
    if (!response.ok) throw new Error(result.error || `Exotel HTTP ${response.status}`);
    return { provider: "exotel", id: result.Call?.Sid ?? null };
  }
  if (!config.twilioEnabled || !to || !config.publicBaseUrl) {
    console.log(`[voice] would call ${phone} back about ${txnId} (twilio ${config.twilioEnabled ? "on" : "off"}, public url ${config.publicBaseUrl || "unset"})`);
    return { provider: "off", id: null };
  }
  const call = await getClient().calls.create({
    to,
    from: config.twilioNumber,
    url: `${config.publicBaseUrl}/twilio/voice?mode=callback&txn=${encodeURIComponent(txnId)}`,
  });
  return { provider: "twilio", id: call.sid };
}

export function validateTwilioSignature(signature: string | undefined, url: string, params: Record<string, string>): boolean {
  if (!config.twilioToken) return true; // nothing to validate against in local dev
  return !!signature && twilio.validateRequest(config.twilioToken, signature, url, params);
}
