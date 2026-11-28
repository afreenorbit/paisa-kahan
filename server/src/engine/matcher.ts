// Finds the caller's payment from what they remember: amount, shop, roughly when. No UTR needed.
import { recentTxns } from "../db.js";
import { daysAgo, now } from "../time.js";
import type { Slots, Transaction } from "./types.js";
import { dayPart } from "../time.js";

export const LOOKBACK_DAYS = 10;

export function lookback(phone: string): Transaction[] {
  return recentTxns(phone, now() - LOOKBACK_DAYS * 86_400_000);
}

export function hasAnySlot(s: Slots): boolean {
  return s.amount !== null || s.shopId !== null || s.category !== null || s.daysAgo !== null;
}

/**
 * Amount and shop are hard filters: if the caller said 450, a 300 payment is not a match.
 * Day and time of day are soft: people misremember them, and the confirmation reads them back.
 */
export function filterTxns(txns: Transaction[], s: Slots): Transaction[] {
  let c = txns;
  if (s.amount !== null) c = c.filter((t) => t.amount === s.amount);
  if (s.shopId) c = c.filter((t) => t.shopId === s.shopId);
  else if (s.category) c = c.filter((t) => t.shopCategory === s.category);
  if (s.daysAgo !== null) {
    const f = c.filter((t) => daysAgo(t.paidAt) === s.daysAgo);
    if (f.length) c = f;
  }
  if (s.part) {
    const f = c.filter((t) => dayPart(t.paidAt) === s.part);
    if (f.length) c = f;
  }
  return c;
}

export const isProblem = (t: Transaction) => t.status === "DEBITED_NOT_RECEIVED" || t.status === "RECEIVED_ORDER_FAILED";
