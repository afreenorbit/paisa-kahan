// Razorpay webhooks. In the Razorpay dashboard add {PUBLIC_BASE_URL}/webhooks/razorpay with events
// refund.processed and refund.failed, and set the same secret as RAZORPAY_WEBHOOK_SECRET.
import express, { Router } from "express";
import { createCase, getTxn, setTxnStatus, updateRefundByProviderId } from "../db.js";
import { verifyWebhook } from "../providers/payments.js";

export const razorpayRouter = Router();

razorpayRouter.post("/", express.raw({ type: "*/*" }), (req, res) => {
  const raw = req.body as Buffer;
  if (!verifyWebhook(raw, req.header("X-Razorpay-Signature"))) return res.status(401).json({ error: "bad signature" });
  const event = JSON.parse(raw.toString("utf8"));
  const refund = event?.payload?.refund?.entity;
  if (refund?.id) {
    const status = event.event === "refund.processed" ? "processed" : event.event === "refund.failed" ? "failed" : refund.status;
    const row = updateRefundByProviderId(refund.id, status);
    if (row && status === "failed") {
      // The money did not go back. Put the transaction back and get a human on it.
      setTxnStatus(row.txn_id, "RECEIVED_ORDER_FAILED");
      const txn = getTxn(row.txn_id);
      if (txn) {
        createCase({
          txnId: txn.id, callId: null, kind: "REFUND_APPROVAL", amount: txn.amount, callerPhone: txn.payerPhone, language: null,
          summaryLine1: `Refund of Rs ${txn.amount} to the caller FAILED at Razorpay (${refund.id}).`,
          summaryLine2: `Payment from ${txn.shopName}. Retry the refund or call the customer.`,
        });
      }
    }
  }
  res.json({ ok: true });
});
