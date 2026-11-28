// Guard against callers reading out a PIN, OTP, CVV or card number.
// Whatever this returns as `safeText` is the ONLY version of the utterance that may be stored,
// logged, displayed, or sent to an LLM or any third-party API.

const SECRET_WORDS_LATIN = /\b(u\.?p\.?i\.?\s*pin|m-?pin|pin|o\.?t\.?p|cvv|password|passcode|card\s*number|card\s*no|atm\s*pin)\b/i;
const SECRET_WORDS_NATIVE = ["पिन", "ओटीपी", "पासवर्ड", "कार्ड नंबर", "ಪಿನ್", "ಒಟಿಪಿ", "ಓಟಿಪಿ", "ಕಾರ್ಡ್ ನಂಬರ್", "பின்", "ஓடிபி", "ஓ.டி.பி", "கார்டு நம்பர்", "பாஸ்வேர்ட்"];

// "mera PIN", "PIN hai", "my OTP is", "ನನ್ನ ಪಿನ್", "என் பின்" - the caller is about to say it.
const DISCLOSING = /\b(mera|meri|mere|my|apna|nanna|nan|en|ennoda|enga)\s+(u\.?p\.?i\.?\s*)?(pin|otp|cvv|password)\b|\b(pin|otp|cvv)\s+(hai|he|is|number|code|ide|idhu|hai\s+ki)\b|(मेरा|मेरी)\s*(पिन|ओटीपी)|(ನನ್ನ)\s*(ಪಿನ್|ಒಟಿಪಿ|ಓಟಿಪಿ)|(என்|என்னோட)\s*(பின்|ஓடிபி)/i;

const NUMBER_WORDS = /\b(ek|do|teen|chaar|char|paanch|chhe|saat|aath|nau|zero|shunya|one|two|three|four|five|six|seven|eight|nine|ondu|eradu|mooru|naalku|onnu|rendu|moonu|naalu)\b|[०-९೦-೯௦-௯]/i;

export interface Screened {
  sensitive: boolean;
  safeText: string;
}

function findSecretWord(text: string): number {
  const m = SECRET_WORDS_LATIN.exec(text);
  let idx = m ? m.index + m[0].length : -1;
  for (const w of SECRET_WORDS_NATIVE) {
    const i = text.indexOf(w);
    if (i >= 0 && (idx < 0 || i + w.length < idx)) idx = i + w.length;
  }
  return idx;
}

export function screen(raw: string): Screened {
  const text = raw ?? "";
  const cut = findSecretWord(text);
  let sensitive = false;
  if (cut >= 0) {
    const after = text.slice(cut);
    sensitive = DISCLOSING.test(text) || /\d/.test(after) || NUMBER_WORDS.test(after);
  }
  // 12-19 digits in a row (spaces allowed) look like a card or account number.
  // A phone number with the 91 country code is 12 digits too; that one is fine.
  for (const run of text.match(/\d(?:[\s-]?\d){11,18}/g) ?? []) {
    const digits = run.replace(/\D/g, "");
    if (!/^91[6-9]\d{9}$/.test(digits)) sensitive = true;
  }

  if (!sensitive) return { sensitive: false, safeText: text };

  // Keep the words before the secret, drop everything after it, and blank any stray digits.
  const head = cut >= 0 ? text.slice(0, cut) : text;
  const safeText = `${head.replace(/[\d०-९೦-೯௦-௯]/g, "").replace(/\s+/g, " ").trim()} ••••`.trim();
  return { sensitive: true, safeText };
}
