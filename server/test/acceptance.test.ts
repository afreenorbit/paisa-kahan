// The DONE WHEN list from the brief, as scripted calls. Runs fully offline (rules + mock providers).
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

process.env.LLM_PROVIDER = "off";
delete process.env.GROQ_API_KEY;
delete process.env.SARVAM_API_KEY;
delete process.env.TWILIO_ACCOUNT_SID;
delete process.env.RAZORPAY_KEY_ID;

const { openDb, listCases, listSms, callTurns, listRefunds, getTxn } = await import("../src/db.js");
const { seed } = await import("../src/seed.js");
const { setNow } = await import("../src/time.js");
const { startSession, handleTurn, getSession } = await import("../src/engine/engine.js");

// Saturday 28 Nov 2026, 3:00 pm IST
const NOW = Date.UTC(2026, 10, 28, 9, 30);

beforeAll(() => {
  setNow(NOW);
  openDb(":memory:");
});
beforeEach(() => seed(NOW));

async function call() {
  const { session, out } = await startSession({ channel: "web", callerPhone: "9000000001" });
  const say = (text: string, confidence = 0.9) => handleTurn(session.id, { text, confidence });
  return { id: session.id, greeting: out, say, silence: () => handleTurn(session.id, { silence: true }) };
}

describe("greeting", () => {
  it("opens in Hindi", async () => {
    const c = await call();
    expect(c.greeting.reply).toBe("Namaste, Paisa Kahan. Batayiye, kya hua?");
  });
});

describe("T1: Rs 450 Shree Medical, debited not received, before deadline", () => {
  it("confirms, then says the money is safe, green", async () => {
    const c = await call();
    const r1 = await c.say("Kal shaam medical store pe 450 kata, unko mila nahi");
    expect(r1.reply).toBe("Kal shaam 7:40, Shree Medical, 450 rupaye. Sahi hai?");
    const r2 = await c.say("haan");
    expect(r2.reply).toContain("Aapka paisa surakshit hai. Shop ko nahi mila. Bank 2 December tak wapas karega. Dobara payment mat kijiye.");
    expect(r2.reply).toMatch(/Hum kabhi PIN ya OTP nahi maangenge\. Aur kuch\?$/);
    expect(r2.card).toBe("green");
  });
});

describe("T2: Rs 120 Ravi Kirana, received, order failed, ≤ Rs 500", () => {
  it("refunds on the call in Kannada, green", async () => {
    const c = await call();
    const r1 = await c.say("Ravi angadi alli 120 rupees cut aaytu, item sikkilla");
    expect(r1.lang).toBe("kn");
    expect(r1.reply).toContain("Ravi Kirana");
    expect(r1.reply).toContain("120");
    const r2 = await c.say("howdu");
    expect(r2.card).toBe("green");
    expect(r2.reply).toContain("120 ರೂಪಾಯಿ ಈಗಲೇ ವಾಪಸ್ ಕಳಿಸಿದ್ದೀವಿ");
    expect(r2.events).toContain("refund:mock");
    expect(getTxn("T2")!.status).toBe("REFUNDED");
    expect(listRefunds()).toHaveLength(1);
  });

  it("Hindi wording matches the brief", async () => {
    const c = await call();
    await c.say("Ravi kirana pe aaj 120 kata, saman nahi mila");
    const r = await c.say("haan");
    expect(r.reply).toContain("Shop ko paisa mila tha par order fail hua. 120 rupaye abhi wapas bhej diye, 1-2 ghante mein aa jayenge.");
  });
});

describe("T3: Rs 2,400 Lakshmi Mobiles, received, order failed, > Rs 500", () => {
  it("escalates to the owner, amber, and appears on the dashboard", async () => {
    const c = await call();
    const r1 = await c.say("Lakshmi mobiles mein 2400 rupaye gaye, recharge nahi hua");
    expect(r1.reply).toBe("Parson shaam 4:05, Lakshmi Mobiles, 2400 rupaye. Sahi hai?");
    const r2 = await c.say("haan ji");
    expect(r2.reply).toContain("Ye shop owner ko bhej diya hai. Wo 24 ghante mein wapas karenge. Hum aapko call karke batayenge.");
    expect(r2.card).toBe("amber");
    const cases = listCases().filter((x) => x.kind === "REFUND_APPROVAL");
    expect(cases).toHaveLength(1);
    expect(cases[0].txnId).toBe("T3");
    expect(cases[0].amount).toBe(2400);
    expect(cases[0].summaryLine1).toContain("Lakshmi Mobiles");
    expect(cases[0].summaryLine2.length).toBeGreaterThan(10);
  });
});

describe("T4: Rs 450 Ganesh Bakery, success", () => {
  it("says it went through, green", async () => {
    const c = await call();
    await c.say("ganesh bakery pe 450 diye the kal raat");
    const r = await c.say("haan");
    expect(r.reply).toContain("Ye payment safal tha. Ganesh Bakery ko 450 rupaye mil gaye the.");
    expect(r.card).toBe("green");
  });
});

describe("T5: Rs 300 Ravi Kirana, debited not received, deadline passed 2 days ago", () => {
  it("compensation Rs 200, SMS reference, guided complaint step by step, red", async () => {
    const c = await call();
    const r1 = await c.say("ek hafte pehle ravi kirana pe teen sau rupaye kat gaye, dukaan wale ko nahi mila");
    expect(r1.reply).toContain("Ravi Kirana, 300 rupaye. Sahi hai?");
    const r2 = await c.say("haan");
    expect(r2.card).toBe("red");
    expect(r2.reply).toContain("Bank ne der ki hai. Aapko 200 rupaye muavza milega.");
    expect(r2.reply).toContain("Apna UPI app kholiye");
    expect(listSms().some((m: any) => m.body.includes("432187650055"))).toBe(true);
    expect(listCases().some((x) => x.kind === "BANK_DELAY" && x.txnId === "T5")).toBe(true);

    const s2 = await c.say("ho gaya");
    expect(s2.reply).toContain("History");
    const confused = await c.say("kahan hai ye");
    expect(confused.reply).toContain("Koi baat nahi, aaram se.");
    expect(confused.reply).toContain("History");
    expect((await c.say("ho gaya")).reply).toContain("Help");
    expect((await c.say("ho gaya")).reply).toContain("Money debited but not received");
    const done = await c.say("ho gaya");
    expect(done.reply).toContain("complaint ho gayi");
    expect(done.reply).toMatch(/Aur kuch\?$/);
    expect(done.card).toBe("red");
  });
});

describe("ambiguity", () => {
  it('"450" alone asks medical or bakery', async () => {
    const c = await call();
    const r = await c.say("450");
    expect(r.reply).toBe("Medical store ya bakery?");
    const r2 = await c.say("medical");
    expect(r2.reply).toBe("Kal shaam 7:40, Shree Medical, 450 rupaye. Sahi hai?");
  });

  it('"nahi" at confirmation re-asks only the amount; "saade chaar sau" = 450', async () => {
    const c = await call();
    await c.say("kal medical store pe 120 kata");
    // 120 at a medical store doesn't exist → asks for another number. Start over properly:
    const c2 = await call();
    const r1 = await c2.say("ravi kirana pe paisa kata");
    expect(r1.reply).toBe("Kitne rupaye kate the? Sirf amount boliye.");
    const r2 = await c2.say("teen sau");
    expect(r2.reply).toContain("Ravi Kirana, 300 rupaye. Sahi hai?");
    const r3 = await c2.say("nahi");
    expect(r3.reply).toBe("Kitne rupaye kate the? Sirf amount boliye.");
    const c3 = await call();
    await c3.say("medical store pe kal paisa kata");
    const r4 = await c3.say("nahi");
    expect(r4.reply).toBe("Kitne rupaye kate the? Sirf amount boliye.");
    const r5 = await c3.say("saade chaar sau");
    expect(r5.reply).toBe("Kal shaam 7:40, Shree Medical, 450 rupaye. Sahi hai?");
  });
});

describe("no match", () => {
  it("asks which number, then offers a person", async () => {
    const c = await call();
    const r1 = await c.say("kal bakery pe 999 rupaye kate");
    expect(r1.reply).toBe("Is number se ye payment nahi mila. Kis number se pay kiya tha?");
    const r2 = await c.say("98450 12345");
    expect(r2.reply).toBe("Ye payment nahi mila. Kya hamare saathi aapko call karein?");
    const r3 = await c.say("haan");
    expect(r3.reply).toContain("Hamare saathi aapko 2 ghante ke andar call karenge.");
    expect(listCases().some((x) => x.kind === "HUMAN_CALLBACK")).toBe(true);
  });
});

describe("PIN / OTP guard", () => {
  it('"mera PIN 4..." interrupts and no digits reach the transcript or the database', async () => {
    const c = await call();
    const r = await c.say("mera PIN 4 5 6 7 hai");
    expect(r.reply.startsWith("Ruk jaiye! PIN kisi ko mat batayiye, humein bhi nahi.")).toBe(true);
    expect(r.transcript).not.toMatch(/\d/);
    expect(r.events).toContain("pin:blocked");
    const stored = callTurns(getSession(c.id)!.callId).map((x) => x.text).join(" ");
    expect(stored).not.toMatch(/4\s*5\s*6\s*7/);
    expect(stored.match(/\d/g) ?? []).toEqual([]);
  });

  it("catches OTP read out in Tamil and card-like numbers", async () => {
    const c = await call();
    expect((await c.say("என் ஓடிபி 482913")).events).toContain("pin:blocked");
    const r = await c.say("card 4111 1111 1111 1111");
    expect(r.events).toContain("pin:blocked");
    expect(r.transcript).not.toMatch(/\d/);
  });

  it("does not trigger on a question about PINs", async () => {
    const c = await call();
    const r = await c.say("kya aap PIN maangoge");
    expect(r.events).not.toContain("pin:blocked");
  });
});

describe("noise and silence", () => {
  it("low confidence never guesses, then switches to yes/no questions", async () => {
    const c = await call();
    const r1 = await c.say("kal medical 450", 0.4);
    expect(r1.reply).toBe("Awaaz saaf nahi aayi, ek baar phir boliye.");
    const r2 = await c.say("kal medical 450", 0.3);
    expect(r2.reply).toContain("Kya paisa kal kata tha?");
    const r3 = await c.say("haan");
    expect(r3.reply).toBe("Kya Shree Medical pe 450 rupaye kate the?");
    const r4 = await c.say("haan");
    expect(r4.reply).toContain("Aapka paisa surakshit hai");
  });

  it("8 s silence prompts; 3 silences end the call and SMS a callback number", async () => {
    const c = await call();
    expect((await c.silence()).reply).toBe("Main sun raha hoon, aaram se boliye.");
    await c.silence();
    const r = await c.silence();
    expect(r.ended).toBe(true);
    expect(r.events).toContain("sms:callback");
    expect(listSms()[0].body).toContain("call karein");
  });
});

describe("emotion and handoff", () => {
  it("reassures first when panicking", async () => {
    const c = await call();
    const r = await c.say("bhagwan mera paisa chala gaya, medical pe 450 kata kal!!");
    expect(r.reply.startsWith("Ghabraiye mat, paisa dhoondh lete hain.")).toBe(true);
    expect(r.reply).toContain("Shree Medical");
  });

  it("asking for a human creates a dashboard case", async () => {
    const c = await call();
    const r = await c.say("mujhe kisi insaan se baat karni hai");
    expect(r.reply).toContain("call karenge");
    expect(r.card).toBe("amber");
    expect(listCases().filter((x) => x.kind === "HUMAN_CALLBACK")).toHaveLength(1);
  });
});

describe("language stickiness", () => {
  it("Tamil caller gets Tamil replies with English money words", async () => {
    const c = await call();
    const r = await c.say("நேற்று மெடிக்கல் கடையில 450 ரூபாய் கட் ஆச்சு");
    expect(r.lang).toBe("ta");
    expect(r.reply).toContain("Shree Medical");
    const r2 = await c.say("ஆமாம்");
    expect(r2.reply).toContain("பேமெண்ட்");
    expect(r2.card).toBe("green");
  });
});
