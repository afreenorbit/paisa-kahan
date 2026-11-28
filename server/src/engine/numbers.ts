// Spoken amounts in Hindi, Kannada, Tamil and Indian English, in Latin and native scripts.
// "saade chaar sau" = 450, "naanooru aivattu" = 450, "four fifty" = 450, "Rs 2,400" = 2400.

type Kind = "unit" | "hundreds" | "mult" | "mod";
interface Word { kind: Kind; value: number }

const W: Record<string, Word> = {};
const add = (kind: Kind, value: number, ...words: string[]) => words.forEach((w) => (W[w] = { kind, value }));

// ---- Hindi (Latin + Devanagari) ----
add("unit", 1, "ek", "एक");
add("unit", 2, "do", "दो");
add("unit", 3, "teen", "tin", "तीन");
add("unit", 4, "chaar", "char", "chār", "चार");
add("unit", 5, "paanch", "panch", "pach", "पांच", "पाँच");
add("unit", 6, "chhe", "chhah", "chah", "che", "छह", "छे");
add("unit", 7, "saat", "सात");
add("unit", 8, "aath", "आठ");
add("unit", 9, "nau", "नौ");
add("unit", 10, "das", "दस");
add("unit", 11, "gyarah", "ग्यारह");
add("unit", 12, "barah", "baarah", "बारह");
add("unit", 15, "pandrah", "pandraah", "पंद्रह");
add("unit", 20, "bees", "बीस");
add("unit", 25, "pachees", "pachchees", "पच्चीस");
add("unit", 30, "tees", "तीस");
add("unit", 40, "chalis", "chaalis", "चालीस");
add("unit", 50, "pachaas", "pachas", "pachaas", "पचास");
add("unit", 70, "sattar", "सत्तर");
add("unit", 75, "pachattar", "पचहत्तर");
add("unit", 80, "assi", "अस्सी");
add("unit", 90, "nabbe", "नब्बे");
add("unit", 1.5, "dedh", "dedh", "डेढ़", "डेढ");
add("unit", 2.5, "dhai", "dhaai", "ढाई");
add("mult", 100, "sau", "सौ");
add("mult", 1000, "hazaar", "hazar", "hajar", "hajaar", "हज़ार", "हजार");
add("mod", 0.5, "saade", "sade", "saadhe", "साढ़े", "साढे");
add("mod", 0.25, "sava", "savaa", "सवा");
add("mod", -0.25, "paune", "पौने");

// ---- Kannada ----
add("unit", 1, "ondu", "ಒಂದು");
add("unit", 2, "eradu", "yeradu", "ಎರಡು");
add("unit", 3, "mooru", "ಮೂರು");
add("unit", 4, "naalku", "nalku", "ನಾಲ್ಕು");
add("unit", 5, "aidu", "ಐದು");
add("unit", 6, "aaru", "ಆರು", "ஆறு");
add("unit", 7, "elu", "yelu", "ಏಳು");
add("unit", 8, "entu", "yentu", "ಎಂಟು");
add("unit", 9, "ombattu", "ಒಂಬತ್ತು");
add("unit", 10, "hattu", "ಹತ್ತು");
add("unit", 20, "ippattu", "ಇಪ್ಪತ್ತು");
add("unit", 30, "moovattu", "ಮೂವತ್ತು");
add("unit", 40, "nalavattu", "ನಲವತ್ತು");
add("unit", 50, "aivattu", "aimbattu", "ಐವತ್ತು", "ಐವತ್ತ್");
add("unit", 60, "aravattu", "ಅರವತ್ತು");
add("unit", 70, "eppattu", "ಎಪ್ಪತ್ತು");
add("unit", 80, "embattu", "ಎಂಬತ್ತು");
add("unit", 90, "tombattu", "ತೊಂಬತ್ತು");
add("mult", 100, "nooru", "ನೂರು");
add("hundreds", 200, "innooru", "ಇನ್ನೂರು");
add("hundreds", 300, "munnooru", "ಮುನ್ನೂರು");
add("hundreds", 400, "naanooru", "nanooru", "ನಾನೂರು");
add("hundreds", 500, "ainooru", "aiynooru", "ಐನೂರು");
add("mult", 1000, "saavira", "savira", "ಸಾವಿರ");

// ---- Tamil ----
add("unit", 1, "onnu", "ondru", "ஒன்று", "ஒண்ணு");
add("unit", 2, "rendu", "irandu", "இரண்டு", "ரெண்டு");
add("unit", 3, "moonu", "moondru", "மூன்று", "மூணு");
add("unit", 4, "naalu", "naangu", "நான்கு", "நாலு");
add("unit", 5, "anju", "aindhu", "ஐந்து", "அஞ்சு");
add("unit", 7, "ezhu", "ஏழு");
add("unit", 8, "ettu", "எட்டு");
add("unit", 9, "ombodhu", "onbadhu", "ஒன்பது");
add("unit", 10, "pathu", "patthu", "பத்து");
add("unit", 20, "irubathu", "irupathu", "இருபது");
add("unit", 30, "muppathu", "முப்பது");
add("unit", 40, "naarpathu", "நாற்பது");
add("unit", 50, "ambadhu", "ambathu", "aimbathu", "ஐம்பது");
add("unit", 60, "arubathu", "அறுபது");
add("unit", 70, "ezhubathu", "எழுபது");
add("unit", 80, "enbathu", "எண்பது");
add("unit", 90, "thonnooru", "தொண்ணூறு");
add("mult", 100, "nooru", "நூறு");
add("hundreds", 200, "irunooru", "irunuru", "இருநூறு", "இருநூத்தி");
add("hundreds", 300, "munnooru", "முந்நூறு", "முன்னூறு");
add("hundreds", 400, "naanooru", "naanuru", "நானூறு", "நானூத்தி", "naanootri");
add("hundreds", 500, "ainnooru", "ainooru", "ஐநூறு", "ஐநூத்தி");
add("mult", 1000, "aayiram", "ayiram", "ஆயிரம்");

// ---- English ----
const EN_UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
EN_UNITS.forEach((w, i) => i > 0 && add("unit", i, w));
["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"].forEach((w, i) => add("unit", (i + 2) * 10, w));
add("mult", 100, "hundred");
add("mult", 1000, "thousand");

const RUPEE_WORDS = /^(rs|rupees?|rupaye|rupay|rupaiye|rupaya|rupe|rupiya|rupayi|rupai|roopai|ரூபாய்|ரூ|ರೂಪಾಯಿ|ರೂ|रुपये|रुपए|रुपया|रु|inr|₹)$/;
const NOT_AMOUNT_AFTER = /^(baje|bajey|pm|am|o'clock|clock|ganta|ghante|ಗಂಟೆ|மணி|बजे|din|days?|day|dina|ದಿನ|naal|நாள்|दिन|minute|minutes|min|mins)$/;

export function tokens(text: string): string[] {
  return text.toLowerCase().replace(/(\d),(?=\d)/g, "$1").match(/[\p{L}\p{M}\p{N}₹:']+/gu) ?? [];
}

interface Found { value: number; nearRupee: boolean; hasMult: boolean; index: number }

/** Parses a run of number words starting at i. Returns value and how many tokens were used. */
function parseWords(toks: string[], i: number): { value: number; used: number; hasMult: boolean } | null {
  let total = 0, current = 0, mod = 0, used = 0, hasMult = false, sawAny = false;
  const seq: Word[] = [];
  for (let j = i; j < toks.length; j++) {
    const w = W[toks[j]];
    if (!w) break;
    seq.push(w);
    sawAny = true;
    used++;
    if (w.kind === "mod") mod = w.value;
    else if (w.kind === "unit") current += w.value;
    else if (w.kind === "hundreds") { current += w.value; hasMult = true; }
    else if (w.kind === "mult") {
      hasMult = true;
      const base = (current || 1) + mod;
      mod = 0;
      if (w.value === 1000) { total += base * 1000; current = 0; }
      else current = base * 100;
    }
  }
  if (!sawAny || seq.every((w) => w.kind === "mod")) return null;
  // Indian English shorthand: "four fifty" = 450, "two forty" = 240
  if (!hasMult && seq.length === 2 && seq[0].kind === "unit" && seq[0].value < 10 && seq[1].value >= 10 && seq[1].value < 100) {
    return { value: seq[0].value * 100 + seq[1].value, used, hasMult: true };
  }
  const value = Math.round(total + current);
  return value > 0 ? { value, used, hasMult } : null;
}

/**
 * Finds the rupee amount in an utterance. Ignores clock times ("7:40", "8 baje"), day counts
 * ("2 din pehle") and phone numbers. `bare` = the caller was asked only for the amount,
 * so a lone "chaar sau" or "450" is accepted without a rupee word.
 */
export function extractAmount(text: string, bare = false): number | null {
  const toks = tokens(text);
  const found: Found[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const next = toks[i + 1] ?? "";
    const prev = toks[i - 1] ?? "";
    const m = /^₹?(\d+)(?:\/-)?$/.exec(t.replace(/^rs/, ""));
    if (m) {
      const digits = m[1];
      if (digits.length >= 7) continue; // phone / account / card numbers are never amounts
      if (t.includes(":") || NOT_AMOUNT_AFTER.test(next)) continue;
      const value = Number(digits);
      if (value <= 0) continue;
      found.push({ value, nearRupee: RUPEE_WORDS.test(next) || RUPEE_WORDS.test(prev) || t.startsWith("₹"), hasMult: true, index: i });
      continue;
    }
    const p = parseWords(toks, i);
    if (p) {
      const after = toks[i + p.used] ?? "";
      if (!NOT_AMOUNT_AFTER.test(after)) {
        found.push({ value: p.value, nearRupee: RUPEE_WORDS.test(after) || RUPEE_WORDS.test(prev), hasMult: p.hasMult, index: i });
      }
      i += p.used - 1;
    }
  }
  if (!found.length) return null;
  const withRupee = found.find((f) => f.nearRupee);
  if (withRupee) return withRupee.value;
  // Digits are reliable; number words alone are only trusted with a multiplier ("sau", "nooru")
  // or when we explicitly asked for the amount.
  const usable = found.filter((f) => f.hasMult || (bare && toks.length <= 4));
  return usable.length ? usable[0].value : null;
}

/** A 10-digit Indian mobile number read out with or without spaces / +91. */
export function extractPhone(text: string): string | null {
  const digits = text.replace(/[^\d]/g, "");
  const m = /(?:91)?([6-9]\d{9})$/.exec(digits) ?? /([6-9]\d{9})/.exec(digits);
  return m ? m[1] : null;
}
