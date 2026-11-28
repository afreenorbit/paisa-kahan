import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

const supplied = process.env.PII_ENCRYPTION_KEY?.trim();
const key = supplied ? Buffer.from(supplied, "base64") : null;
if (key && key.length !== 32) throw new Error("PII_ENCRYPTION_KEY must be 32 random bytes in base64.");
if (!key && process.env.NODE_ENV === "production") throw new Error("PII_ENCRYPTION_KEY is required in production.");

const PREFIX = "enc1:";
const phoneHash = (phone: string) => createHmac("sha256", key!).update(`phone:${phone}`).digest("hex");

export function protect(value: string): string {
  if (!key || value.startsWith(PREFIX)) return value;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `${PREFIX}${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${data.toString("base64url")}`;
}

export function reveal(value: string): string {
  if (!value.startsWith(PREFIX)) return value;
  if (!key) throw new Error("Encrypted data requires PII_ENCRYPTION_KEY.");
  const [iv, tag, data] = value.slice(PREFIX.length).split(":");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

// Phone fields keep a keyed lookup prefix and random-IV ciphertext. The prefix supports
// equality searches without storing a reversible deterministic encryption.
export function protectPhone(phone: string): string {
  if (!key || phone.startsWith("phone1:")) return phone;
  return `phone1:${phoneHash(phone)}:${protect(phone)}`;
}
export function revealPhone(value: string): string {
  if (!value.startsWith("phone1:")) return value;
  return reveal(value.slice("phone1:".length + 65));
}
export function phoneLookup(phone: string): string {
  return key ? `phone1:${phoneHash(phone)}:%` : phone;
}
export const phoneMatchOperator = key ? "LIKE" : "=";
export const phoneComparison = key ? "substr(other.payer_phone,1,71)=substr(t.payer_phone,1,71)" : "other.payer_phone=t.payer_phone";
export const piiEnabled = !!key;
