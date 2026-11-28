// Time helpers. Everything the caller hears is in India Standard Time (UTC+5:30).
import type { DayPart, Lang } from "./engine/types.js";

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

let clockOverride: number | null = null;

/** Current time in ms. Tests pin it with setNow(). */
export function now(): number {
  return clockOverride ?? Date.now();
}

export function setNow(ms: number | null): void {
  clockOverride = ms;
}

/** Whole IST calendar day index, so "yesterday" means the previous IST date, not 24h ago. */
export function istDay(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS);
}

export function daysAgo(ms: number, ref = now()): number {
  return istDay(ref) - istDay(ms);
}

/** Epoch ms for (today - daysBack) at hh:mm IST. */
export function istAt(daysBack: number, hh: number, mm: number, ref = now()): number {
  const dayStart = (istDay(ref) - daysBack) * DAY_MS - IST_OFFSET_MS;
  return dayStart + (hh * 60 + mm) * 60_000;
}

function istParts(ms: number) {
  const d = new Date(ms + IST_OFFSET_MS);
  return { day: d.getUTCDate(), month: d.getUTCMonth(), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}

const MONTHS: Record<Lang, string[]> = {
  hi: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  kn: ["ಜನವರಿ", "ಫೆಬ್ರವರಿ", "ಮಾರ್ಚ್", "ಏಪ್ರಿಲ್", "ಮೇ", "ಜೂನ್", "ಜುಲೈ", "ಆಗಸ್ಟ್", "ಸೆಪ್ಟೆಂಬರ್", "ಅಕ್ಟೋಬರ್", "ನವೆಂಬರ್", "ಡಿಸೆಂಬರ್"],
  ta: ["ஜனவரி", "பிப்ரவரி", "மார்ச்", "ஏப்ரல்", "மே", "ஜூன்", "ஜூலை", "ஆகஸ்ட்", "செப்டம்பர்", "அக்டோபர்", "நவம்பர்", "டிசம்பர்"],
};

/** "2 December" in the caller's language. */
export function spokenDate(ms: number, lang: Lang): string {
  const p = istParts(ms);
  return `${p.day} ${MONTHS[lang][p.month]}`;
}

export function dayPart(ms: number): DayPart {
  const h = istParts(ms).hour;
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 16) return "afternoon";
  if (h >= 16 && h < 21) return "evening";
  return "night";
}

const PART_WORDS: Record<Lang, Record<DayPart, string>> = {
  hi: { morning: "subah", afternoon: "dopahar", evening: "shaam", night: "raat" },
  en: { morning: "morning", afternoon: "afternoon", evening: "evening", night: "night" },
  kn: { morning: "ಬೆಳಿಗ್ಗೆ", afternoon: "ಮಧ್ಯಾಹ್ನ", evening: "ಸಂಜೆ", night: "ರಾತ್ರಿ" },
  ta: { morning: "காலை", afternoon: "மதியம்", evening: "மாலை", night: "இரவு" },
};

export function dayWord(n: number, lang: Lang): string {
  const words: Record<Lang, [string, string, string, (n: number) => string]> = {
    hi: ["aaj", "kal", "parson", (n) => `${n} din pehle`],
    en: ["today", "yesterday", "2 days ago", (n) => `${n} days ago`],
    kn: ["ಇಂದು", "ನಿನ್ನೆ", "ಮೊನ್ನೆ", (n) => `${n} ದಿನಗಳ ಹಿಂದೆ`],
    ta: ["இன்று", "நேற்று", "முந்தாநாள்", (n) => `${n} நாள் முன்பு`],
  };
  const w = words[lang];
  return n <= 0 ? w[0] : n === 1 ? w[1] : n === 2 ? w[2] : w[3](n);
}

/** "kal shaam 7:40" / "yesterday evening 7:40". */
export function spokenWhen(ms: number, lang: Lang, ref = now()): string {
  const p = istParts(ms);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const clock = `${h12}:${String(p.minute).padStart(2, "0")}`;
  const n = daysAgo(ms, ref);
  if (lang === "en") return `${dayWord(n, lang)} at ${clock} ${p.hour < 12 ? "am" : "pm"}`;
  return `${dayWord(n, lang)} ${PART_WORDS[lang][dayPart(ms)]} ${clock}`;
}

/** Short English label for the dashboard: "Yesterday, 7:40 pm". */
export function dashboardWhen(ms: number, ref = now()): string {
  return spokenWhen(ms, "en", ref).replace(" at ", ", ").replace(/^./, (c) => c.toUpperCase());
}
