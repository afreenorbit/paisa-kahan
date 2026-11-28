// When a bank misses the reversal deadline we don't wait for the caller: SMS the reference,
// open a case, and call them back. Also keeps gateway data fresh when Razorpay sync is on.
import { config } from "./config.js";
import { createCase, dueArrivalFollowups, getTxn, markArrivalFollowupSent, markFollowedUp, overdueTxns, prunePrivateData } from "./db.js";
import { t } from "./engine/replies.js";
import { bankDelaySummary } from "./engine/summary.js";
import { syncPayments } from "./providers/payments.js";
import { placeCallback, sendSms } from "./providers/telephony.js";
import { istDay, now } from "./time.js";

export async function followUpOverdue(): Promise<number> {
  const due = overdueTxns();
  for (const txn of due) {
    const daysLate = Math.max(1, istDay(now()) - istDay(txn.reversalDeadline!));
    const comp = daysLate * 100;
    markFollowedUp(txn.id); // first, so a slow provider can't cause a double call
    await sendSms(txn.payerPhone, t("hi", "sms_ref", { shop: txn.shopName, amount: txn.amount, utr: txn.utr, comp }));
    const [l1, l2] = bankDelaySummary(txn, daysLate, comp);
    createCase({ txnId: txn.id, callId: null, kind: "BANK_DELAY", amount: txn.amount, callerPhone: txn.payerPhone, language: "hi", summaryLine1: l1, summaryLine2: l2 });
    try {
      await placeCallback(txn.payerPhone, txn.id);
    } catch (err) {
      console.warn(`[scheduler] callback failed for ${txn.id}: ${(err as Error).message}`);
    }
  }
  return due.length;
}

export async function followUpArrivals(): Promise<number> {
  const due = dueArrivalFollowups();
  for (const item of due) {
    const txn = getTxn(item.txn_id);
    if (!txn) continue;
    const sent = await sendSms(item.payer_phone, `Paisa Kahan: Did your Rs ${txn.amount} payment at ${txn.shopName} arrive back? Reply YES or NO. Reference ends ${txn.utr.slice(-4)}. Never share a PIN or OTP.`);
    if (process.env.NODE_ENV === "production" && sent.provider === "console") continue;
    markArrivalFollowupSent(item.txn_id);
  }
  return due.length;
}

export function startScheduler(): void {
  if (!config.schedulerEnabled) return;
  const tick = async () => {
    try {
      prunePrivateData();
      if (config.gatewaySync) await syncPayments();
      const n = await followUpOverdue();
      await followUpArrivals();
      if (n) console.log(`[scheduler] followed up ${n} overdue payment(s)`);
    } catch (err) {
      console.warn(`[scheduler] ${(err as Error).message}`);
    }
  };
  setTimeout(tick, 3_000);
  setInterval(tick, 60_000).unref();
}
