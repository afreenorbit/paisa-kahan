import { describe, expect, it } from "vitest";
import { extractAmount, extractPhone } from "../src/engine/numbers.js";
import { detectLang, extractTime, isYes, isNo } from "../src/engine/nlu.js";
import { screen } from "../src/engine/sensitive.js";
import { estimateConfidence } from "../src/providers/speech.js";

describe("amounts", () => {
  it.each([
    ["Kal shaam medical store pe 450 kata", 450],
    ["Rs 2,400 gaye", 2400],
    ["₹120 cut aaytu", 120],
    ["saade chaar sau rupaye", 450],
    ["dhai sau", 250],
    ["dedh hazaar", 1500],
    ["teen sau rupaye kat gaye", 300],
    ["naanooru aivattu rupayi", 450],
    ["ನಾನೂರು ಐವತ್ತು ರೂಪಾಯಿ", 450],
    ["நானூறு ஐம்பது ரூபாய்", 450],
    ["four fifty", 450],
    ["two thousand four hundred rupees", 2400],
  ])("%s → %i", (text, expected) => {
    expect(extractAmount(text, true)).toBe(expected);
  });

  it("ignores clock times, day counts and phone numbers", () => {
    expect(extractAmount("kal 7:40 baje")).toBeNull();
    expect(extractAmount("8 baje medical")).toBeNull();
    expect(extractAmount("2 din pehle")).toBeNull();
    expect(extractAmount("9845012345 se kiya")).toBeNull();
    expect(extractAmount("kal 7:40 baje 450 kata")).toBe(450);
  });

  it("does not read 'do' as two unless asked for the amount", () => {
    expect(extractAmount("paisa wapas do")).toBeNull();
  });
});

describe("phone", () => {
  it("reads spaced and +91 numbers", () => {
    expect(extractPhone("98450 12345")).toBe("9845012345");
    expect(extractPhone("+91 98450 12345 se")).toBe("9845012345");
  });
});

describe("language", () => {
  it.each([
    ["Kal shaam medical store pe 450 kata, unko mila nahi", "hi"],
    ["Ravi angadi alli 120 rupees cut aaytu, item sikkilla", "kn"],
    ["nethu kadaila 450 cut aachu, varala", "ta"],
    ["ನಿನ್ನೆ ಮೆಡಿಕಲ್ ಅಲ್ಲಿ", "kn"],
    ["நேற்று கடையில", "ta"],
    ["payment fail ho gaya", "hi"],
  ])("%s → %s", (text, lang) => expect(detectLang(text)).toBe(lang));
});

describe("time hints", () => {
  it("reads day and part of day", () => {
    expect(extractTime("kal shaam")).toEqual({ daysAgo: 1, part: "evening" });
    expect(extractTime("ninne sanje")).toEqual({ daysAgo: 1, part: "evening" });
    expect(extractTime("aaj subah")).toEqual({ daysAgo: 0, part: "morning" });
    expect(extractTime("ek hafte pehle")?.daysAgo).toBe(7);
  });
});

describe("yes / no", () => {
  it("accepts every language", () => {
    for (const y of ["haan", "howdu", "aamaam", "yes", "correct", "ಹೌದು", "ஆமாம்", "haan ji sahi hai"]) expect(isYes(y)).toBe(true);
    for (const n of ["nahi", "illa", "illai", "no", "ಇಲ್ಲ", "இல்லை"]) expect(isNo(n)).toBe(true);
    expect(isYes("nahi")).toBe(false);
  });
});

describe("sensitive guard", () => {
  it.each(["mera PIN 4...", "mera pin hai char paanch", "my otp is 1234", "UPI pin 9876", "ನನ್ನ ಪಿನ್ 4567", "என் பின் 4567"])("blocks %s", (text) => {
    const r = screen(text);
    expect(r.sensitive).toBe(true);
    expect(r.safeText).not.toMatch(/\d/);
  });

  it("lets normal sentences through untouched", () => {
    const text = "Kal shaam medical store pe 450 kata";
    expect(screen(text)).toEqual({ sensitive: false, safeText: text });
    expect(screen("mera number 91 98450 12345 hai").sensitive).toBe(false);
  });
});

describe("STT confidence estimate", () => {
  it("is low for empty or unsure-language audio", () => {
    expect(estimateConfidence("", 0.9)).toBe(0);
    expect(estimateConfidence("a", 0.9)).toBeLessThan(0.6);
    expect(estimateConfidence("kal medical pe 450 kata", 0.1)).toBeLessThan(0.6);
    expect(estimateConfidence("kal medical pe 450 kata", 0.95)).toBeGreaterThan(0.6);
  });
});

describe("provider selection", async () => {
  const { config } = await import("../src/config.js");
  const { whisperConfidence } = await import("../src/providers/speech.js");
  const keep = { ...process.env };
  const set = (env: Record<string, string | undefined>) => {
    for (const k of ["GROQ_API_KEY", "SARVAM_API_KEY", "LLM_PROVIDER", "STT_PROVIDER"]) delete process.env[k];
    Object.assign(process.env, env);
  };

  it("uses whichever keys are present, Groq first for the LLM, Sarvam first for STT", () => {
    set({});
    expect(config.llmProviders).toEqual([]);
    expect(config.sttProviders).toEqual([]);
    set({ GROQ_API_KEY: "g" });
    expect(config.llmProviders).toEqual(["groq"]);
    expect(config.sttProviders).toEqual(["groq"]);
    set({ SARVAM_API_KEY: "s" });
    expect(config.llmProviders).toEqual(["sarvam"]);
    expect(config.sttProviders).toEqual(["sarvam"]);
    set({ GROQ_API_KEY: "g", SARVAM_API_KEY: "s" });
    expect(config.llmProviders).toEqual(["groq", "sarvam"]);
    expect(config.sttProviders).toEqual(["sarvam", "groq"]);
  });

  it("honours LLM_PROVIDER / STT_PROVIDER order and off, skipping missing keys", () => {
    set({ GROQ_API_KEY: "g", SARVAM_API_KEY: "s", LLM_PROVIDER: "sarvam,groq", STT_PROVIDER: "groq" });
    expect(config.llmProviders).toEqual(["sarvam", "groq"]);
    expect(config.sttProviders).toEqual(["groq"]);
    set({ GROQ_API_KEY: "g", LLM_PROVIDER: "sarvam" });
    expect(config.llmProviders).toEqual([]);
    set({ GROQ_API_KEY: "g", LLM_PROVIDER: "off" });
    expect(config.llmProviders).toEqual([]);
    process.env = keep;
  });

  it("Whisper confidence drops for unsure or silent clips", () => {
    expect(whisperConfidence("kal medical pe 450 kata", [{ avg_logprob: -0.1, no_speech_prob: 0.01 }])).toBeGreaterThan(0.6);
    expect(whisperConfidence("kal medical pe 450 kata", [{ avg_logprob: -1.2, no_speech_prob: 0.1 }])).toBeLessThan(0.6);
    expect(whisperConfidence("Thank you.", [{ avg_logprob: -0.2, no_speech_prob: 0.9 }])).toBeLessThan(0.6);
  });
});
