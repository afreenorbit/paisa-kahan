// Rule-based understanding of code-mixed Hindi / Kannada / Tamil / English.
// Always runs (fast, offline, testable). The LLM extractor, when configured, refines it.
import type { DayPart, Extraction, Lang, Shop, ShopCategory } from "./types.js";
import { extractAmount, extractPhone, tokens } from "./numbers.js";

const has = (text: string, words: string[]): boolean => {
  const t = ` ${text.toLowerCase()} `;
  return words.some((w) => {
    if (/^[a-z' ]+$/.test(w)) return new RegExp(`(^|[^a-z])${w.replace(/ /g, "\\s+")}([^a-z]|$)`).test(t);
    return t.includes(w);
  });
};

// ---------- language ----------

const LANG_WORDS: Record<Lang, string[]> = {
  hi: ["kata", "kat gaya", "kat", "mila", "nahi", "nahin", "haan", "kal", "pe", "par", "ko", "hai", "ho gaya", "gaya", "mera", "meri",
    "paisa", "paise", "dukaan", "dukan", "wapas", "kya", "shaam", "rupaye", "tha", "thi", "kiya", "aaj", "parson", "bhai", "ji", "unko", "maine"],
  kn: ["aaytu", "aytu", "aaitu", "alli", "sikkilla", "siktilla", "barlilla", "howdu", "haudu", "houdu", "ninne", "monne", "angadi",
    "hogide", "beku", "gottilla", "swalpa", "yenu", "enu", "maadi", "madide", "kodi", "illa", "ivattu", "nanna", "duddu", "rupayi", "banthu", "bandilla"],
  ta: ["aachu", "achu", "poyiduchu", "varala", "kadai", "kadaila", "nethu", "netru", "aamaam", "aama", "illai", "panninen", "pannen",
    "enna", "inniki", "innaiku", "kitta", "vandhuchu", "sollunga", "ponga", "panam", "kidaikala", "kedaikala", "en", "naan", "ennoda", "rubai"],
  en: ["money", "debited", "deducted", "shop", "didn't", "not received", "yesterday", "the", "my", "was", "paid", "got", "today", "please", "received"],
};

/** Votes by script first, then by marker words. Returns null if nothing points anywhere. */
export function detectLang(text: string): Lang | null {
  if (/[ಀ-೿]/.test(text)) return "kn";
  if (/[஀-௿]/.test(text)) return "ta";
  if (/[ऀ-ॿ]/.test(text)) return "hi";
  const toks = new Set(tokens(text));
  const lower = text.toLowerCase();
  const score: Record<Lang, number> = { hi: 0, kn: 0, ta: 0, en: 0 };
  for (const lang of Object.keys(LANG_WORDS) as Lang[]) {
    for (const w of LANG_WORDS[lang]) {
      if (w.includes(" ") ? lower.includes(w) : toks.has(w)) score[lang] += lang === "en" ? 0.6 : 1;
    }
  }
  const best = (Object.entries(score) as [Lang, number][]).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : null;
}

export function langFromBcp47(code: string | null | undefined): Lang | null {
  if (!code) return null;
  const c = code.toLowerCase();
  if (c.startsWith("hi")) return "hi";
  if (c.startsWith("kn")) return "kn";
  if (c.startsWith("ta")) return "ta";
  if (c.startsWith("en")) return "en";
  return null;
}

// ---------- yes / no / intents ----------

const YES = ["haan", "han", "haa", "ha", "haanji", "ji haan", "ji", "sahi", "sahi hai", "theek", "theek hai", "bilkul", "hm", "hmm",
  "howdu", "haudu", "houdu", "hu", "huu", "sari", "aamaam", "aama", "aamam", "aamaa", "yes", "yeah", "yep", "yup", "correct", "right", "ok", "okay",
  "हाँ", "हां", "हा", "सही", "जी", "बिल्कुल", "ಹೌದು", "ಹೂಂ", "ಹೂ", "ಸರಿ", "ஆமாம்", "ஆமா", "சரி"];
const NO = ["nahi", "nahin", "nai", "na", "naa", "galat", "illa", "alla", "beda", "illai", "illa", "venam", "venda", "no", "nope", "wrong", "not that",
  "नहीं", "नही", "ना", "गलत", "ಇಲ್ಲ", "ಅಲ್ಲ", "ಬೇಡ", "இல்லை", "இல்ல", "வேண்டாம்"];
const DONE_STEP = ["ho gaya", "hogaya", "ho gya", "ho gayi", "kar diya", "kar liya", "done", "finished", "aaytu", "aaitu", "aytu", "maadide", "aachu",
  "achu", "mudinjidu", "pannitten", "panniten", "हो गया", "हो गयी", "कर दिया", "ಆಯ್ತು", "ಆಯಿತು", "ಮಾಡಿದೆ", "ஆச்சு", "முடிஞ்சது", "பண்ணிட்டேன்"];
const HUMAN = ["insaan", "aadmi", "kisi se baat", "baat karni", "baat karao", "agent", "human", "person", "customer care", "manager", "officer",
  "staff", "manushya", "yaradru", "yaaradru", "aal venum", "manushan", "real person", "इंसान", "आदमी", "किसी से बात", "ಮನುಷ್ಯ", "ಯಾರಾದರೂ", "ஆள்", "மனிதர்"];
const FINISH = ["bas", "bas itna", "kuch nahi", "aur kuch nahi", "nahi kuch", "that's all", "thats all", "nothing", "no thanks", "dhanyavaad",
  "dhanyavad", "shukriya", "thank you", "thanks", "saaku", "enu illa", "yenu illa", "podhum", "onnum illa", "onnum venam", "nandri",
  "बस", "कुछ नहीं", "धन्यवाद", "शुक्रिया", "ಸಾಕು", "ಏನೂ ಇಲ್ಲ", "ಧನ್ಯವಾದ", "போதும்", "ஒன்றும் இல்லை", "ஒண்ணும் இல்ல", "நன்றி"];
const PANIC = ["ghabra", "pareshan", "dar lag", "bhagwan", "mar gaya", "loot", "chor", "fraud", "scam", "dhoka", "dhokha", "gussa", "bekaar",
  "help me", "please please", "ayyo", "aiyyo", "aiyo", "kashta", "bhaya", "bayama", "angry", "useless", "worried", "tension", "rona",
  "घबरा", "परेशान", "डर", "भगवान", "धोखा", "ಅಯ್ಯೋ", "ಭಯ", "ಕಷ್ಟ", "ஐயோ", "பயமா", "கஷ்டம்"];

export const isYes = (t: string) => has(t, YES) && !has(t, NO.filter((w) => w !== "na"));
export const isNo = (t: string) => has(t, NO);
export const isDoneStep = (t: string) => has(t, DONE_STEP);
export const wantsHuman = (t: string) => has(t, HUMAN);
export const isFinish = (t: string) => has(t, FINISH);
export const isPanic = (t: string) => has(t, PANIC) || /!{2,}/.test(t);

// ---------- time ----------

const DAY_WORDS: [number, string[]][] = [
  [0, ["aaj", "aj", "abhi", "today", "ivattu", "indu", "eevattu", "inniki", "indru", "innaiku", "आज", "ಇಂದು", "ಇವತ್ತು", "இன்று", "இன்னைக்கு"]],
  [1, ["kal", "kaal", "yesterday", "ninne", "nethu", "netru", "कल", "ನಿನ್ನೆ", "நேற்று", "நேத்து"]],
  [2, ["parson", "parso", "day before yesterday", "monne", "munthanaal", "mundhanaal", "परसों", "ಮೊನ್ನೆ", "முந்தாநாள்"]],
  [7, ["pichhle hafte", "hafta", "hafte", "last week", "week ago", "vaara", "vaaram", "ಹಿಂದಿನ ವಾರ", "ವಾರ", "போன வாரம்", "வாரம்", "हफ्ते", "हफ़्ते"]],
];
const PART_WORDS: [DayPart, string[]][] = [
  ["morning", ["subah", "savere", "morning", "beligge", "kaalai", "kalaila", "सुबह", "ಬೆಳಿಗ್ಗೆ", "காலை"]],
  ["afternoon", ["dopahar", "afternoon", "madhyahna", "madhiyam", "दोपहर", "ಮಧ್ಯಾಹ್ನ", "மதியம்"]],
  ["evening", ["shaam", "sham", "evening", "sanje", "saayankalam", "maalai", "शाम", "ಸಂಜೆ", "மாலை"]],
  ["night", ["raat", "night", "raatri", "ratri", "iravu", "रात", "ರಾತ್ರಿ", "இரவு"]],
];

export function extractTime(text: string): Extraction["time_hint"] {
  let daysAgo: number | null = null;
  // Check the longer phrases first ("day before yesterday" before "yesterday").
  for (const [n, words] of [...DAY_WORDS].sort((a, b) => b[0] - a[0])) {
    if (has(text, words)) { daysAgo = n; break; }
  }
  const nDays = /(\d+)\s*(din|days?|dina|ದಿನ|naal|நாள்|दिन)/i.exec(text);
  if (nDays) daysAgo = Number(nDays[1]);
  let part: DayPart | null = null;
  for (const [p, words] of PART_WORDS) if (has(text, words)) { part = p; break; }
  const clock = /(\d{1,2})(?::(\d{2}))?\s*(pm|am)\b/i.exec(text);
  if (!part && clock) {
    const h = (Number(clock[1]) % 12) + (clock[3].toLowerCase() === "pm" ? 12 : 0);
    part = h < 12 ? "morning" : h < 16 ? "afternoon" : h < 21 ? "evening" : "night";
  }
  return daysAgo === null && part === null ? null : { daysAgo, part };
}

// ---------- shop ----------

const CATEGORY_WORDS: [ShopCategory, string[]][] = [
  ["medical", ["medical", "medicals", "chemist", "pharmacy", "dawai", "dawa", "medicine", "मेडिकल", "दवाई", "ಮೆಡಿಕಲ್", "ಔಷಧ", "மெடிக்கல்", "மருந்து"]],
  ["kirana", ["kirana", "grocery", "provision", "general store", "ration", "किराना", "ಕಿರಾಣಿ", "மளிகை"]],
  ["mobile", ["mobile", "mobiles", "phone shop", "recharge", "मोबाइल", "ಮೊಬೈಲ್", "மொபைல்"]],
  ["bakery", ["bakery", "cake", "bread", "बेकरी", "ಬೇಕರಿ", "பேக்கரி"]],
];

export function extractCategory(text: string): ShopCategory | null {
  for (const [c, words] of CATEGORY_WORDS) if (has(text, words)) return c;
  return null;
}

export function extractShop(text: string, shops: Shop[]): string | null {
  const catWords = new Set(CATEGORY_WORDS.flatMap(([, w]) => w));
  for (const s of shops) {
    const nameAliases = s.aliases.filter((a) => !catWords.has(a));
    if (has(text, nameAliases)) return s.id;
  }
  return null;
}

// ---------- everything ----------

export function ruleExtract(text: string, shops: Shop[], opts: { bareAmount?: boolean } = {}): Extraction {
  const amount = extractAmount(text, opts.bareAmount);
  const shop = extractShop(text, shops);
  const category = extractCategory(text) ?? (shop ? shops.find((s) => s.id === shop)?.category ?? null : null);
  const time = extractTime(text);
  const phone = extractPhone(text);
  let intent: Extraction["intent"] = "unknown";
  if (wantsHuman(text)) intent = "request_human";
  else if (amount || shop || category) intent = "report_problem";
  else if (isDoneStep(text)) intent = "done_step";
  else if (isNo(text)) intent = "no";
  else if (isYes(text)) intent = "yes";
  else if (isFinish(text)) intent = "finish";
  else if (/(fail|cut|kata|kat|debit|deduct|nahi mila|sikkilla|kidaikala|varala|ಕಟ್|கட்)/i.test(text)) intent = "report_problem";
  return {
    intent,
    amount,
    shop_name: shop,
    shop_category: category,
    time_hint: time,
    language: detectLang(text),
    phone: phone && phone.length === 10 ? phone : null,
    panic: isPanic(text),
  };
}
