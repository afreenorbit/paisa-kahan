import { createClient } from "redis";
import { createHash } from "node:crypto";
import { protect, reveal } from "./privacy.js";
import type { SessionState } from "./engine/types.js";

const url = process.env.REDIS_URL?.trim();
const client = url ? createClient({ url }) : null;
let ready = false;
if (client) client.on("error", (error) => console.warn(`[redis] ${(error as Error).message}`));

export async function initSessionStore(): Promise<void> {
  if (!client || ready) return;
  await client.connect();
  ready = true;
}

export async function saveSession(session: SessionState): Promise<void> {
  if (!client) return;
  if (!ready) throw new Error("Redis is not connected.");
  await client.set(`pk:session:${session.id}`, protect(JSON.stringify(session)), { EX: 2 * 3600 });
}

export async function restoreSession(id: string): Promise<SessionState | null> {
  if (!client) return null;
  if (!ready) throw new Error("Redis is not connected.");
  const raw = await client.get(`pk:session:${id}`);
  return raw ? JSON.parse(reveal(raw)) as SessionState : null;
}

const senderKey = (sender: string) => `pk:whatsapp:${createHash("sha256").update(sender).digest("hex")}`;
export async function whatsappSessionFor(sender: string): Promise<string | null> {
  return client && ready ? await client.get(senderKey(sender)) : null;
}
export async function saveWhatsappSession(sender: string, sessionId: string): Promise<void> {
  if (client && ready) await client.set(senderKey(sender), sessionId, { EX: 20 * 60 });
}
export async function clearWhatsappSession(sender: string): Promise<void> {
  if (client && ready) await client.del(senderKey(sender));
}
