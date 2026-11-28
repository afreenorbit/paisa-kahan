import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

describe("encrypted local storage", () => {
  it("finds callers and owners without storing their phone numbers in clear text", async () => {
    process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    const db = await import("../src/db.js");
    const { seed } = await import("../src/seed.js");
    db.openDb(":memory:");
    seed();
    expect(db.recentTxns("9000000001", 0)).toHaveLength(5);
    expect(db.isShopOwner("9000000101")).toBe(true);
    const raw = db.getDb().prepare("SELECT payer_phone FROM transactions WHERE id='T1'").get() as { payer_phone: string };
    expect(raw.payer_phone).not.toContain("9000000001");
    expect(raw.payer_phone.startsWith("phone1:")).toBe(true);
    expect(db.getTxn("T1")?.payerPhone).toBe("9000000001");
    db.getDb().close();
    delete process.env.PII_ENCRYPTION_KEY;
  });
});
