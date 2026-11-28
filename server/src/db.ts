// SQLite storage using Node's built-in driver (node:sqlite, Node 22.13+).
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import type { Shop, ShopCategory, Transaction, TxnStatus } from "./engine/types.js";
import { now } from "./time.js";
import { phoneComparison, phoneLookup, phoneMatchOperator, piiEnabled, protect, protectPhone, reveal, revealPhone } from "./privacy.js";

let db: DatabaseSync;

export function openDb(path = process.env.DB_PATH ?? "data/paisa-kahan.db"): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS shops (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
      aliases TEXT NOT NULL, owner_phone TEXT
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY, payer_phone TEXT NOT NULL, amount INTEGER NOT NULL,
      shop_id TEXT NOT NULL REFERENCES shops(id), paid_at INTEGER NOT NULL,
      status TEXT NOT NULL, reversal_deadline INTEGER, gateway_payment_id TEXT,
      utr TEXT NOT NULL, followed_up_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_txn_payer ON transactions(payer_phone, paid_at);
    CREATE TABLE IF NOT EXISTS calls (
      id TEXT PRIMARY KEY, channel TEXT NOT NULL, caller_phone TEXT NOT NULL,
      language TEXT, started_at INTEGER NOT NULL, ended_at INTEGER,
      answered_at INTEGER, outcome TEXT, human_needed INTEGER NOT NULL DEFAULT 0,
      txn_id TEXT
    );
    CREATE TABLE IF NOT EXISTS turns (
      id INTEGER PRIMARY KEY AUTOINCREMENT, call_id TEXT NOT NULL, role TEXT NOT NULL,
      text TEXT NOT NULL, confidence REAL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY, txn_id TEXT, call_id TEXT, kind TEXT NOT NULL,
      status TEXT NOT NULL, amount INTEGER, caller_phone TEXT NOT NULL, language TEXT,
      summary_line1 TEXT NOT NULL, summary_line2 TEXT NOT NULL,
      created_at INTEGER NOT NULL, resolved_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS refunds (
      id TEXT PRIMARY KEY, txn_id TEXT NOT NULL, amount INTEGER NOT NULL, provider TEXT NOT NULL,
      provider_refund_id TEXT, status TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sms_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, to_phone TEXT NOT NULL, body TEXT NOT NULL,
      provider TEXT NOT NULL, provider_id TEXT, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS owner_otps (
      phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, requested_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS owner_sessions (
      token_hash TEXT PRIMARY KEY, phone TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS refund_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT, txn_id TEXT NOT NULL,
      actor_phone TEXT NOT NULL, action TEXT NOT NULL, provider_refund_id TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS refund_claims (
      txn_id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL, reason TEXT NOT NULL,
      status TEXT NOT NULL, provider_refund_id TEXT
    );
    CREATE TABLE IF NOT EXISTS arrival_followups (
      txn_id TEXT PRIMARY KEY, payer_phone TEXT NOT NULL, due_at INTEGER NOT NULL,
      sent_at INTEGER, confirmed_at INTEGER, arrived INTEGER
    );
  `);
  const callColumns = db.prepare("PRAGMA table_info(calls)").all() as Array<{ name: string }>;
  if (!callColumns.some((column) => column.name === "txn_id")) db.exec("ALTER TABLE calls ADD COLUMN txn_id TEXT");
  if (piiEnabled) migratePrivateColumns();
  return db;
}

function migratePrivateColumns(): void {
  const columns: Record<string, string[]> = {
    shops: ["owner_phone"], transactions: ["payer_phone"], calls: ["caller_phone"],
    cases: ["caller_phone", "summary_line1", "summary_line2"], turns: ["text"],
    sms_log: ["to_phone", "body"], arrival_followups: ["payer_phone"],
    owner_otps: ["phone"], owner_sessions: ["phone"], refund_audit: ["actor_phone"],
  };
  const phoneColumns = new Set(["owner_phone", "payer_phone", "caller_phone", "to_phone", "phone", "actor_phone"]);
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const [table, fields] of Object.entries(columns)) {
      const rows = db.prepare(`SELECT rowid, ${fields.join(", ")} FROM ${table}`).all() as any[];
      for (const row of rows) {
        const updates: Array<[string, string]> = [];
        for (const field of fields) {
          const value = row[field];
          if (typeof value !== "string" || value.startsWith("enc1:") || value.startsWith("phone1:")) continue;
          updates.push([field, phoneColumns.has(field) ? protectPhone(value) : protect(value)]);
        }
        if (updates.length) db.prepare(`UPDATE ${table} SET ${updates.map(([field]) => `${field}=?`).join(", ")} WHERE rowid=?`).run(...updates.map(([, value]) => value), row.rowid);
      }
    }
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}

export function getDb(): DatabaseSync {
  if (!db) openDb();
  return db;
}

// ---------- shops ----------

export function upsertShop(s: Shop): void {
  getDb()
    .prepare(`INSERT INTO shops (id, name, category, aliases, owner_phone) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET name=excluded.name, category=excluded.category,
              aliases=excluded.aliases, owner_phone=excluded.owner_phone`)
    .run(s.id, s.name, s.category, JSON.stringify(s.aliases), s.ownerPhone ? protectPhone(s.ownerPhone) : null);
}

export function listShops(): Shop[] {
  return (getDb().prepare(`SELECT * FROM shops`).all() as any[]).map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category as ShopCategory,
    aliases: JSON.parse(r.aliases),
    ownerPhone: r.owner_phone ? revealPhone(r.owner_phone) : null,
  }));
}

// ---------- transactions ----------

function rowToTxn(r: any): Transaction {
  return {
    id: r.id,
    payerPhone: revealPhone(r.payer_phone),
    amount: r.amount,
    shopId: r.shop_id,
    shopName: r.shop_name,
    shopCategory: r.shop_category,
    paidAt: r.paid_at,
    status: r.status as TxnStatus,
    reversalDeadline: r.reversal_deadline ?? null,
    gatewayPaymentId: r.gateway_payment_id ?? null,
    utr: r.utr,
    followedUpAt: r.followed_up_at ?? null,
  };
}

const TXN_SELECT = `SELECT t.*, s.name AS shop_name, s.category AS shop_category
                    FROM transactions t JOIN shops s ON s.id = t.shop_id`;

export function insertTxn(t: Omit<Transaction, "shopName" | "shopCategory">): void {
  getDb()
    .prepare(`INSERT OR REPLACE INTO transactions
      (id, payer_phone, amount, shop_id, paid_at, status, reversal_deadline, gateway_payment_id, utr, followed_up_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(t.id, protectPhone(t.payerPhone), t.amount, t.shopId, t.paidAt, t.status, t.reversalDeadline, t.gatewayPaymentId, t.utr, t.followedUpAt);
}

export function getTxn(id: string): Transaction | null {
  const r = getDb().prepare(`${TXN_SELECT} WHERE t.id = ?`).get(id);
  return r ? rowToTxn(r) : null;
}

export function recentTxns(phone: string, sinceMs: number): Transaction[] {
  return (getDb().prepare(`${TXN_SELECT} WHERE t.payer_phone ${phoneMatchOperator} ? AND t.paid_at >= ? ORDER BY t.paid_at DESC`).all(phoneLookup(phone), sinceMs) as any[]).map(rowToTxn);
}

export function allTxns(): Transaction[] {
  return (getDb().prepare(`${TXN_SELECT} ORDER BY t.paid_at DESC`).all() as any[]).map(rowToTxn);
}

export function setTxnStatus(id: string, status: TxnStatus): void {
  getDb().prepare(`UPDATE transactions SET status = ? WHERE id = ?`).run(status, id);
}

export function markFollowedUp(id: string): void {
  getDb().prepare(`UPDATE transactions SET followed_up_at = ? WHERE id = ?`).run(now(), id);
}

export function overdueTxns(): Transaction[] {
  return (getDb()
    .prepare(`${TXN_SELECT} WHERE t.status = 'DEBITED_NOT_RECEIVED' AND t.reversal_deadline IS NOT NULL
              AND t.reversal_deadline < ? AND t.followed_up_at IS NULL`)
    .all(now()) as any[]).map(rowToTxn);
}

// ---------- calls & turns ----------

export function createCall(channel: "web" | "phone", callerPhone: string): string {
  const id = randomUUID();
  getDb().prepare(`INSERT INTO calls (id, channel, caller_phone, started_at) VALUES (?, ?, ?, ?)`).run(id, channel, protectPhone(callerPhone), now());
  return id;
}

export function updateCall(id: string, f: { language?: string; answeredAt?: number | null; endedAt?: number; outcome?: string; humanNeeded?: boolean; txnId?: string }): void {
  const d = getDb();
  if (f.language) d.prepare(`UPDATE calls SET language = ? WHERE id = ?`).run(f.language, id);
  if (f.answeredAt) d.prepare(`UPDATE calls SET answered_at = COALESCE(answered_at, ?) WHERE id = ?`).run(f.answeredAt, id);
  if (f.endedAt) d.prepare(`UPDATE calls SET ended_at = ? WHERE id = ?`).run(f.endedAt, id);
  if (f.outcome) d.prepare(`UPDATE calls SET outcome = ? WHERE id = ?`).run(f.outcome, id);
  if (f.humanNeeded) d.prepare(`UPDATE calls SET human_needed = 1 WHERE id = ?`).run(id);
  if (f.txnId) d.prepare(`UPDATE calls SET txn_id = ? WHERE id = ?`).run(f.txnId, id);
}

/** Text MUST already be redacted. sensitive.ts is the only way in. */
export function logTurn(callId: string, role: "caller" | "bot", text: string, confidence?: number): void {
  getDb().prepare(`INSERT INTO turns (call_id, role, text, confidence, created_at) VALUES (?, ?, ?, ?, ?)`).run(callId, role, protect(text), confidence ?? null, now());
}

export function callTurns(callId: string): { role: string; text: string; confidence: number | null }[] {
  return (getDb().prepare(`SELECT role, text, confidence FROM turns WHERE call_id = ? ORDER BY id`).all(callId) as any[]).map((row) => ({ ...row, text: reveal(row.text) }));
}

export function metrics() {
  const d = getDb();
  const calls = d.prepare(`SELECT COUNT(*) n, SUM(human_needed) humans,
      AVG(CASE WHEN answered_at IS NOT NULL THEN (answered_at - started_at) / 1000.0 END) avg_secs,
      SUM(CASE WHEN answered_at IS NOT NULL AND answered_at - started_at <= 120000 THEN 1 ELSE 0 END) under2,
      SUM(CASE WHEN answered_at IS NOT NULL THEN 1 ELSE 0 END) answered
      FROM calls`).get() as any;
  const duplicateRisk = d.prepare(`SELECT COUNT(*) AS n FROM calls c JOIN transactions t ON t.id = c.txn_id
    WHERE c.answered_at IS NOT NULL AND t.status = 'DEBITED_NOT_RECEIVED'
      AND NOT EXISTS (SELECT 1 FROM transactions other WHERE ${phoneComparison}
        AND other.shop_id=t.shop_id AND other.amount=t.amount AND other.id<>t.id
        AND other.paid_at BETWEEN c.answered_at AND c.answered_at + 1800000)`).get() as any;
  const followups = d.prepare(`SELECT COUNT(*) AS sent,
    SUM(CASE WHEN arrived=1 THEN 1 ELSE 0 END) AS arrived,
    SUM(CASE WHEN arrived IS NOT NULL THEN 1 ELSE 0 END) AS answered
    FROM arrival_followups WHERE sent_at IS NOT NULL`).get() as any;
  return {
    calls: calls.n ?? 0,
    answered: calls.answered ?? 0,
    answeredUnder2Min: calls.under2 ?? 0,
    avgSecondsToAnswer: calls.avg_secs ? Math.round(calls.avg_secs) : null,
    neededHuman: calls.humans ?? 0,
    resolvedWithoutHuman: Math.max(0, (calls.answered ?? 0) - (calls.humans ?? 0)),
    possibleDuplicatePaymentsAvoided: duplicateRisk.n ?? 0,
    followupsSent: followups.sent ?? 0,
    followupsAnswered: followups.answered ?? 0,
    moneyConfirmedArrived: followups.arrived ?? 0,
  };
}

export function scheduleArrivalFollowup(txnId: string, payerPhone: string, answeredAt: number): void {
  getDb().prepare(`INSERT OR IGNORE INTO arrival_followups (txn_id, payer_phone, due_at) VALUES (?, ?, ?)`).run(txnId, protectPhone(payerPhone), answeredAt + 7 * 86400000);
}
export function dueArrivalFollowups(): Array<{ txn_id: string; payer_phone: string }> {
  return (getDb().prepare(`SELECT txn_id, payer_phone FROM arrival_followups WHERE sent_at IS NULL AND due_at <= ?`).all(now()) as any[]).map((row) => ({ ...row, payer_phone: revealPhone(row.payer_phone) }));
}
export function markArrivalFollowupSent(txnId: string): void { getDb().prepare(`UPDATE arrival_followups SET sent_at=? WHERE txn_id=?`).run(now(), txnId); }
export function recordArrivalReply(phone: string, arrived: boolean): string | null {
  const row = getDb().prepare(`SELECT txn_id FROM arrival_followups WHERE payer_phone ${phoneMatchOperator} ? AND sent_at IS NOT NULL
    AND confirmed_at IS NULL ORDER BY sent_at DESC LIMIT 1`).get(phoneLookup(phone)) as any;
  if (!row) return null;
  getDb().prepare(`UPDATE arrival_followups SET arrived=?, confirmed_at=? WHERE txn_id=?`).run(arrived ? 1 : 0, now(), row.txn_id);
  return row.txn_id;
}

// ---------- cases ----------

export type CaseKind = "REFUND_APPROVAL" | "HUMAN_CALLBACK" | "BANK_DELAY";
export type CaseStatus = "OPEN" | "REFUNDED" | "CALLED" | "CLOSED";

export interface CaseRow {
  id: string;
  txnId: string | null;
  callId: string | null;
  kind: CaseKind;
  status: CaseStatus;
  amount: number | null;
  callerPhone: string;
  language: string | null;
  summaryLine1: string;
  summaryLine2: string;
  createdAt: number;
  resolvedAt: number | null;
  shopName?: string | null;
  paidAt?: number | null;
}

export function createCase(c: Omit<CaseRow, "id" | "createdAt" | "resolvedAt" | "status">): CaseRow {
  const d = getDb();
  // One open case per transaction + kind: a repeat caller shouldn't create duplicates.
  if (c.txnId) {
    const existing = d.prepare(`SELECT id FROM cases WHERE txn_id = ? AND kind = ? AND status = 'OPEN'`).get(c.txnId, c.kind) as any;
    if (existing) return getCase(existing.id)!;
  }
  const id = `C-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  d.prepare(`INSERT INTO cases (id, txn_id, call_id, kind, status, amount, caller_phone, language, summary_line1, summary_line2, created_at)
             VALUES (?, ?, ?, ?, 'OPEN', ?, ?, ?, ?, ?, ?)`)
    .run(id, c.txnId, c.callId, c.kind, c.amount, protectPhone(c.callerPhone), c.language, protect(c.summaryLine1), protect(c.summaryLine2), now());
  return getCase(id)!;
}

function rowToCase(r: any): CaseRow {
  return {
    id: r.id,
    txnId: r.txn_id,
    callId: r.call_id,
    kind: r.kind,
    status: r.status,
    amount: r.amount,
    callerPhone: revealPhone(r.caller_phone),
    language: r.language,
    summaryLine1: reveal(r.summary_line1),
    summaryLine2: reveal(r.summary_line2),
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
    shopName: r.shop_name ?? null,
    paidAt: r.paid_at ?? null,
  };
}

const CASE_SELECT = `SELECT c.*, s.name AS shop_name, t.paid_at AS paid_at FROM cases c
                     LEFT JOIN transactions t ON t.id = c.txn_id LEFT JOIN shops s ON s.id = t.shop_id`;

export function getCase(id: string): CaseRow | null {
  const r = getDb().prepare(`${CASE_SELECT} WHERE c.id = ?`).get(id);
  return r ? rowToCase(r) : null;
}

export function listCases(): CaseRow[] {
  return (getDb().prepare(`${CASE_SELECT} ORDER BY c.status = 'OPEN' DESC, c.created_at DESC`).all() as any[]).map(rowToCase);
}

export function listCasesForOwner(phone: string): CaseRow[] {
  return (getDb().prepare(`${CASE_SELECT} JOIN shops owned ON owned.id = t.shop_id
    WHERE owned.owner_phone ${phoneMatchOperator} ? ORDER BY c.status = 'OPEN' DESC, c.created_at DESC`).all(phoneLookup(phone)) as any[]).map(rowToCase);
}

export function ownerForCase(id: string): string | null {
  const row = getDb().prepare(`SELECT s.owner_phone AS phone FROM cases c
    JOIN transactions t ON t.id = c.txn_id JOIN shops s ON s.id = t.shop_id WHERE c.id = ?`).get(id) as any;
  return row?.phone ? revealPhone(row.phone) : null;
}

export function isShopOwner(phone: string): boolean {
  return !!getDb().prepare(`SELECT 1 FROM shops WHERE owner_phone ${phoneMatchOperator} ? LIMIT 1`).get(phoneLookup(phone));
}

export function getOtp(phone: string): { code_hash: string; expires_at: number; attempts: number; requested_at: number } | null {
  return getDb().prepare(`SELECT code_hash, expires_at, attempts, requested_at FROM owner_otps WHERE phone ${phoneMatchOperator} ?`).get(phoneLookup(phone)) as any ?? null;
}

export function setOtp(phone: string, hash: string, expiresAt: number): void {
  const d = getDb();
  d.prepare(`DELETE FROM owner_otps WHERE phone ${phoneMatchOperator} ?`).run(phoneLookup(phone));
  d.prepare(`INSERT INTO owner_otps (phone, code_hash, expires_at, requested_at, attempts) VALUES (?, ?, ?, ?, 0)`).run(protectPhone(phone), hash, expiresAt, now());
}

export function failOtp(phone: string): void { getDb().prepare(`UPDATE owner_otps SET attempts=attempts+1 WHERE phone ${phoneMatchOperator} ?`).run(phoneLookup(phone)); }
export function clearOtp(phone: string): void { getDb().prepare(`DELETE FROM owner_otps WHERE phone ${phoneMatchOperator} ?`).run(phoneLookup(phone)); }
export function putOwnerSession(hash: string, phone: string, expiresAt: number): void {
  getDb().prepare(`INSERT INTO owner_sessions VALUES (?, ?, ?)`).run(hash, protectPhone(phone), expiresAt);
}
export function getOwnerSession(hash: string): string | null {
  const row = getDb().prepare(`SELECT phone FROM owner_sessions WHERE token_hash=? AND expires_at>?`).get(hash, now()) as any;
  return row?.phone ? revealPhone(row.phone) : null;
}
export function deleteOwnerSession(hash: string): void { getDb().prepare(`DELETE FROM owner_sessions WHERE token_hash=?`).run(hash); }
export function prunePrivateData(): void {
  const d = getDb();
  d.prepare(`DELETE FROM turns WHERE created_at < ?`).run(now() - 30 * 86400000);
  d.prepare(`DELETE FROM owner_otps WHERE expires_at < ?`).run(now());
  d.prepare(`DELETE FROM owner_sessions WHERE expires_at < ?`).run(now());
}
export function auditRefund(caseId: string | null, txnId: string, actorPhone: string, action: string, providerRefundId: string | null): void {
  getDb().prepare(`INSERT INTO refund_audit (case_id, txn_id, actor_phone, action, provider_refund_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run(caseId, txnId, protectPhone(actorPhone), action, providerRefundId, now());
}

export function refundClaim(txnId: string, reason: string): { idempotency_key: string; reason: string; status: string; provider_refund_id: string | null } {
  const d = getDb();
  d.prepare(`INSERT OR IGNORE INTO refund_claims (txn_id, idempotency_key, reason, status) VALUES (?, ?, ?, 'pending')`).run(txnId, randomUUID(), reason);
  return d.prepare(`SELECT idempotency_key, reason, status, provider_refund_id FROM refund_claims WHERE txn_id=?`).get(txnId) as any;
}
export function completeRefundClaim(txnId: string, refundId: string): void {
  getDb().prepare(`UPDATE refund_claims SET status='submitted', provider_refund_id=? WHERE txn_id=?`).run(refundId, txnId);
}

export function resolveCase(id: string, status: CaseStatus): void {
  getDb().prepare(`UPDATE cases SET status = ?, resolved_at = ? WHERE id = ?`).run(status, now(), id);
}

// ---------- refunds & sms ----------

export function insertRefund(r: { txnId: string; amount: number; provider: string; providerRefundId: string | null; status: string }): string {
  const id = randomUUID();
  getDb().prepare(`INSERT INTO refunds (id, txn_id, amount, provider, provider_refund_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(id, r.txnId, r.amount, r.provider, r.providerRefundId, r.status, now());
  return id;
}

export function updateRefundByProviderId(providerRefundId: string, status: string): { txn_id: string } | undefined {
  getDb().prepare(`UPDATE refunds SET status = ? WHERE provider_refund_id = ?`).run(status, providerRefundId);
  return getDb().prepare(`SELECT txn_id FROM refunds WHERE provider_refund_id = ?`).get(providerRefundId) as any;
}

export function listRefunds(): any[] {
  return getDb().prepare(`SELECT * FROM refunds ORDER BY created_at DESC`).all();
}

export function logSms(to: string, body: string, provider: string, providerId: string | null): void {
  getDb().prepare(`INSERT INTO sms_log (to_phone, body, provider, provider_id, created_at) VALUES (?, ?, ?, ?, ?)`).run(protectPhone(to), protect(body), provider, providerId, now());
}

export function listSms(): any[] {
  return (getDb().prepare(`SELECT * FROM sms_log ORDER BY id DESC LIMIT 50`).all() as any[]).map((row) => ({ ...row, to_phone: revealPhone(row.to_phone), body: reveal(row.body) }));
}

export function wipe(): void {
  getDb().exec(`DELETE FROM turns; DELETE FROM calls; DELETE FROM cases; DELETE FROM refunds; DELETE FROM refund_claims; DELETE FROM sms_log; DELETE FROM arrival_followups; DELETE FROM refund_audit; DELETE FROM transactions; DELETE FROM shops;`);
}
