// Two-line summaries a shop owner can read in five seconds.
import { dashboardWhen } from "../time.js";
import type { Lang, Transaction } from "./types.js";

const LANG_NAME: Record<Lang, string> = { hi: "Hindi", kn: "Kannada", ta: "Tamil", en: "English" };
const rs = (n: number) => `Rs ${n.toLocaleString("en-IN")}`;
const masked = (phone: string) => `${phone.slice(0, 2)}xxxxxx${phone.slice(-2)}`;

export function refundApprovalSummary(txn: Transaction, lang: Lang, phone: string): [string, string] {
  return [
    `${rs(txn.amount)} to ${txn.shopName}, ${dashboardWhen(txn.paidAt).toLowerCase()}. Money reached the shop but the order failed.`,
    `Caller ${masked(phone)} (${LANG_NAME[lang]}) was told the owner refunds within 24 h and we will call back. UTR …${txn.utr.slice(-4)}.`,
  ];
}

export function bankDelaySummary(txn: Transaction, daysLate: number, comp: number): [string, string] {
  return [
    `${rs(txn.amount)} to ${txn.shopName}, ${dashboardWhen(txn.paidAt).toLowerCase()}. Debited, shop never got it; bank is ${daysLate} day${daysLate === 1 ? "" : "s"} past the reversal deadline.`,
    `Compensation owed ${rs(comp)}. UTR …${txn.utr.slice(-4)} sent by SMS; caller guided through the UPI app complaint.`,
  ];
}

export function humanSummary(lang: Lang, phone: string, lastSaid: string, txn: Transaction | null): [string, string] {
  const said = lastSaid.length > 90 ? `${lastSaid.slice(0, 87)}…` : lastSaid;
  return [
    txn ? `Caller asked for a person about ${rs(txn.amount)} at ${txn.shopName}.` : `Caller asked for a person; payment not identified yet.`,
    `Call back ${masked(phone)} in ${LANG_NAME[lang]}. Last said: "${said}"`,
  ];
}
