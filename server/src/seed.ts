// Seed data from the brief. All five transactions belong to caller 9000000001.
// Times are relative to "now" in IST so the demo always reads "kal shaam 7:40".
import { insertTxn, upsertShop, wipe } from "./db.js";
import type { Shop } from "./engine/types.js";
import { istAt } from "./time.js";

export const DEMO_PHONE = "9000000001";

export const SHOPS: Shop[] = [
  {
    id: "shree-medical",
    name: "Shree Medical",
    category: "medical",
    aliases: ["shree medical", "shri medical", "medical", "medicals", "chemist", "pharmacy", "dawai", "dawa", "medicine",
      "ಮೆಡಿಕಲ್", "ಔಷಧ", "ಶ್ರೀ", "மெடிக்கல்", "மருந்து", "ஸ்ரீ", "मेडिकल", "दवाई", "श्री"],
    ownerPhone: "9000000101",
  },
  {
    id: "ravi-kirana",
    name: "Ravi Kirana",
    category: "kirana",
    aliases: ["ravi kirana", "ravi", "kirana", "grocery", "provision", "general store", "ರವಿ", "ಕಿರಾಣಿ", "ரவி", "மளிகை", "रवि", "किराना"],
    ownerPhone: "9000000102",
  },
  {
    id: "lakshmi-mobiles",
    name: "Lakshmi Mobiles",
    category: "mobile",
    aliases: ["lakshmi mobiles", "lakshmi", "laxmi", "mobile", "mobiles", "phone shop", "recharge", "ಲಕ್ಷ್ಮಿ", "ಮೊಬೈಲ್", "லட்சுமி", "லக்ஷ்மி", "மொபைல்", "लक्ष्मी", "मोबाइल"],
    ownerPhone: "9000000103",
  },
  {
    id: "ganesh-bakery",
    name: "Ganesh Bakery",
    category: "bakery",
    aliases: ["ganesh bakery", "ganesh", "bakery", "cake", "bread", "ಗಣೇಶ", "ಬೇಕರಿ", "கணேஷ்", "பேக்கரி", "गणेश", "बेकरी"],
    ownerPhone: "9000000104",
  },
];

/** Rewrites shops + transactions. Called on startup and by /api/dev/reset. */
export function seed(ref = Date.now()): void {
  wipe();
  for (const s of SHOPS) upsertShop(s);
  const endOfDay = (daysFromToday: number) => istAt(-daysFromToday, 23, 59, ref);
  const base = { payerPhone: DEMO_PHONE, followedUpAt: null };

  insertTxn({ ...base, id: "T1", amount: 450, shopId: "shree-medical", paidAt: istAt(1, 19, 40, ref),
    status: "DEBITED_NOT_RECEIVED", reversalDeadline: endOfDay(4), gatewayPaymentId: "pay_demoT1", utr: "432187650011" });
  insertTxn({ ...base, id: "T2", amount: 120, shopId: "ravi-kirana", paidAt: istAt(0, 10, 15, ref),
    status: "RECEIVED_ORDER_FAILED", reversalDeadline: null, gatewayPaymentId: process.env.RAZORPAY_TEST_PAYMENT_T2 ?? "pay_demoT2", utr: "432187650022" });
  insertTxn({ ...base, id: "T3", amount: 2400, shopId: "lakshmi-mobiles", paidAt: istAt(2, 16, 5, ref),
    status: "RECEIVED_ORDER_FAILED", reversalDeadline: null, gatewayPaymentId: process.env.RAZORPAY_TEST_PAYMENT_T3 ?? "pay_demoT3", utr: "432187650033" });
  insertTxn({ ...base, id: "T4", amount: 450, shopId: "ganesh-bakery", paidAt: istAt(1, 20, 10, ref),
    status: "SUCCESS", reversalDeadline: null, gatewayPaymentId: "pay_demoT4", utr: "432187650044" });
  insertTxn({ ...base, id: "T5", amount: 300, shopId: "ravi-kirana", paidAt: istAt(7, 11, 30, ref),
    status: "DEBITED_NOT_RECEIVED", reversalDeadline: endOfDay(-2), gatewayPaymentId: "pay_demoT5", utr: "432187650055" });
}
