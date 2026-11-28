// Razorpay: refunds, webhook verification and payment lookup.
// Without keys (or for seeded "pay_demo…" ids) refunds are recorded locally as mock refunds.
import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { config } from "../config.js";
import { completeRefundClaim, insertRefund, insertTxn, listShops, refundClaim, setTxnStatus, upsertShop } from "../db.js";
import type { Transaction, TxnStatus } from "../engine/types.js";
import { now } from "../time.js";

let rzp: Razorpay | null = null;
function getRzp(): Razorpay {
  if (!rzp) rzp = new Razorpay({ key_id: config.razorpayKeyId, key_secret: config.razorpaySecret });
  return rzp;
}

export interface RefundResult {
  ok: boolean;
  provider: "razorpay" | "mock";
  refundId: string | null;
  error?: string;
}

export async function issueRefund(txn: Transaction, reason: string): Promise<RefundResult> {
  const claim = refundClaim(txn.id, reason);
  const real = config.razorpayEnabled && txn.gatewayPaymentId && !txn.gatewayPaymentId.startsWith("pay_demo");
  if (claim.status === "submitted") return { ok: true, provider: real ? "razorpay" : "mock", refundId: claim.provider_refund_id };
  if (!real) {
    const refundId = `rfnd_mock_${txn.id}_${claim.idempotency_key.slice(0, 8)}`;
    insertRefund({ txnId: txn.id, amount: txn.amount, provider: "mock", providerRefundId: refundId, status: "processed" });
    completeRefundClaim(txn.id, refundId);
    setTxnStatus(txn.id, "REFUNDED");
    return { ok: true, provider: "mock", refundId };
  }
  try {
    const payload = {
      amount: txn.amount * 100, // paise
      speed: "optimum", // instant where the bank supports it, normal otherwise
      receipt: `pk_${claim.idempotency_key.replace(/-/g, "")}`.slice(0, 40),
      notes: { source: "paisa-kahan", txn: txn.id, reason: claim.reason },
    };
    const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(txn.gatewayPaymentId!)}/refund`, {
      method: "POST", signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Basic ${Buffer.from(`${config.razorpayKeyId}:${config.razorpaySecret}`).toString("base64")}`,
        "content-type": "application/json", "X-Refund-Idempotency": claim.idempotency_key },
      body: JSON.stringify(payload),
    });
    const refund = await response.json() as { id?: string; status?: string; error?: { description?: string } };
    if (!response.ok || !refund.id) throw new Error(refund.error?.description || `HTTP ${response.status}`);
    insertRefund({ txnId: txn.id, amount: txn.amount, provider: "razorpay", providerRefundId: refund.id, status: refund.status ?? "pending" });
    completeRefundClaim(txn.id, refund.id);
    setTxnStatus(txn.id, "REFUNDED");
    return { ok: true, provider: "razorpay", refundId: refund.id };
  } catch (err: any) {
    const msg = err?.error?.description ?? err?.message ?? String(err);
    console.warn(`[refund] razorpay failed for ${txn.id}: ${msg}`);
    return { ok: false, provider: "razorpay", refundId: null, error: msg };
  }
}

/** Razorpay signs the raw request body with the webhook secret (HMAC-SHA256, hex). */
export function verifyWebhook(rawBody: Buffer, signature: string | undefined): boolean {
  if (!config.razorpayWebhookSecret || !signature) return false;
  const expected = createHmac("sha256", config.razorpayWebhookSecret).update(rawBody).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Pulls the merchant's recent payments and stores them as transactions, so the helpline sees
 * real gateway data instead of the seed. Mapping to our statuses:
 *   failed                          → DEBITED_NOT_RECEIVED (bank debited, merchant never got it; reversal T+1)
 *   captured + notes.order_status=failed → RECEIVED_ORDER_FAILED
 *   refunded / refund_status=full   → REFUNDED
 *   captured                        → SUCCESS
 * Shops come from notes.shop_id / notes.shop_name (one Razorpay account per gateway partner with
 * shop info in notes); unknown shops are created on the fly.
 */
export async function syncPayments(days = 10): Promise<number> {
  if (!config.razorpayEnabled) return 0;
  const to = Math.floor(now() / 1000);
  const from = to - days * 86400;
  const res: any = await getRzp().payments.all({ from, to, count: 100 });
  const shops = new Map(listShops().map((s) => [s.id, s]));
  let n = 0;
  for (const p of res.items ?? []) {
    if (!p.contact) continue;
    const phone = String(p.contact).replace(/\D/g, "").slice(-10);
    const shopId = String(p.notes?.shop_id ?? "razorpay-merchant");
    if (!shops.has(shopId)) {
      const name = String(p.notes?.shop_name ?? "Shop");
      const shop = { id: shopId, name, category: (p.notes?.shop_category ?? "other") as any, aliases: [name.toLowerCase()], ownerPhone: null };
      upsertShop(shop);
      shops.set(shopId, shop);
    }
    let status: TxnStatus = "SUCCESS";
    if (p.status === "failed") status = "DEBITED_NOT_RECEIVED";
    else if (p.status === "refunded" || p.refund_status === "full") status = "REFUNDED";
    else if (p.status === "captured" && p.notes?.order_status === "failed") status = "RECEIVED_ORDER_FAILED";
    const paidAt = p.created_at * 1000;
    insertTxn({
      id: p.id, payerPhone: phone, amount: Math.round(p.amount / 100), shopId, paidAt, status,
      reversalDeadline: status === "DEBITED_NOT_RECEIVED" ? paidAt + 86_400_000 : null,
      gatewayPaymentId: p.id, utr: p.acquirer_data?.rrn ?? p.acquirer_data?.upi_transaction_id ?? p.id, followedUpAt: null,
    });
    n++;
  }
  return n;
}
