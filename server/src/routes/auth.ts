import { createHash, randomInt, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { Router } from "express";
import { config } from "../config.js";
import { clearOtp, deleteOwnerSession, failOtp, getOtp, getOwnerSession, isShopOwner, putOwnerSession, setOtp } from "../db.js";
import { sendSms } from "../providers/telephony.js";

const COOKIE = "pk_owner";
const TOKEN_TTL = 7 * 86400000;
const OTP_TTL = 5 * 60000;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const normalPhone = (value: unknown) => typeof value === "string" ? value.replace(/\D/g, "").slice(-10) : "";
const tokenFrom = (req: Request) => req.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? "";
const cookieOptions = `HttpOnly; SameSite=Strict; Path=/api; ${config.publicBaseUrl.startsWith("https://") ? "Secure; " : ""}`;

export function actor(req: Request): string | null {
  const token = tokenFrom(req);
  return /^[a-f0-9]{64}$/.test(token) ? getOwnerSession(hash(token)) : null;
}
export function isOperator(phone: string): boolean { return !!config.operationsPhone && phone === config.operationsPhone; }
export function requireOwner(req: Request, res: Response, next: NextFunction): void {
  const phone = actor(req);
  if (!phone) { res.status(401).json({ error: "Sign in to the partner dashboard." }); return; }
  res.locals.actorPhone = phone;
  next();
}

export const auth = Router();
auth.post("/request", async (req, res) => {
  const phone = normalPhone(req.body?.phone);
  // Same response for unknown numbers so the endpoint cannot enumerate shop owners.
  if (!/^[6-9]\d{9}$/.test(phone)) return res.status(400).json({ error: "Enter a valid 10-digit mobile number." });
  // DEMO_SIGNIN=on (public hackathon demo only): the fake seeded shop owners 90000001xx get their code on screen.
  const demoOwner = process.env.DEMO_SIGNIN === "on" && /^90000001\d\d$/.test(phone) && isShopOwner(phone);
  if (process.env.NODE_ENV === "production" && !demoOwner && !config.twilioEnabled && !config.msg91Enabled) return res.status(503).json({ error: "Partner SMS sign-in is not configured." });
  if (!isShopOwner(phone) && !isOperator(phone)) return res.json({ ok: true });
  const previous = getOtp(phone);
  if (previous && Date.now() - previous.requested_at < 60000) return res.status(429).json({ error: "Please wait a minute before requesting another code." });
  const code = String(randomInt(0, 1000000)).padStart(6, "0");
  setOtp(phone, hash(`${phone}:${code}`), Date.now() + OTP_TTL);
  if (demoOwner) return res.json({ ok: true, demoCode: code });
  await sendSms(phone, `Paisa Kahan partner sign-in code: ${code}. Expires in 5 minutes. Never share this code.`);
  res.json({ ok: true });
});
auth.post("/verify", (req, res) => {
  const phone = normalPhone(req.body?.phone);
  const code = String(req.body?.code ?? "");
  const saved = getOtp(phone);
  if (!saved || saved.expires_at < Date.now() || saved.attempts >= 5 || !/^\d{6}$/.test(code)) return res.status(401).json({ error: "The code is invalid or expired." });
  const expected = Buffer.from(saved.code_hash, "hex");
  const given = Buffer.from(hash(`${phone}:${code}`), "hex");
  if (!timingSafeEqual(expected, given)) { failOtp(phone); return res.status(401).json({ error: "The code is invalid or expired." }); }
  clearOtp(phone);
  const token = randomBytes(32).toString("hex");
  putOwnerSession(hash(token), phone, Date.now() + TOKEN_TTL);
  res.setHeader("Set-Cookie", `${COOKIE}=${token}; Max-Age=${TOKEN_TTL / 1000}; ${cookieOptions}`);
  res.json({ ok: true, phone, role: isOperator(phone) ? "operator" : "owner" });
});
auth.get("/me", (req, res) => {
  const phone = actor(req);
  if (!phone) return res.status(401).json({ error: "Not signed in." });
  res.json({ phone, role: isOperator(phone) ? "operator" : "owner" });
});
auth.post("/logout", (req, res) => {
  const token = tokenFrom(req);
  if (token) deleteOwnerSession(hash(token));
  res.setHeader("Set-Cookie", `${COOKIE}=; Max-Age=0; ${cookieOptions}`);
  res.json({ ok: true });
});
