// Sarvam AI: Indian-language speech-to-text, text-to-speech and transliteration.
// Docs: https://docs.sarvam.ai/api-reference-docs (STT saaras:v4, TTS bulbul:v3, /transliterate)
import { createHash } from "node:crypto";
import { config } from "../config.js";
import { LANG_BCP47, type Lang } from "../engine/types.js";

const BASE = "https://api.sarvam.ai";

export interface SttResult {
  text: string;
  confidence: number;
  language: string | null;
}

/**
 * Sarvam does not return a transcript confidence. We derive one so the "never guess below 0.6"
 * rule still works: empty or 1-character results are low, and when Sarvam auto-detects the
 * language we scale by its language_probability (unsure language usually means noise or mumbling).
 */
export function estimateConfidence(text: string, languageProbability: number | null | undefined): number {
  const clean = text.trim();
  if (!clean) return 0;
  if (clean.replace(/[^\p{L}\p{N}]/gu, "").length < 2) return 0.4;
  if (typeof languageProbability === "number") return Math.min(0.95, 0.55 + 0.4 * languageProbability);
  return 0.85;
}

export async function transcribe(audio: Buffer, mime: string, langHint: Lang | null, keyterms: string[] = []): Promise<SttResult> {
  if (!config.sarvamEnabled) throw new Error("Sarvam STT not configured");
  const form = new FormData();
  const ext = mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : mime.includes("mp4") ? "m4a" : "webm";
  form.append("file", new Blob([new Uint8Array(audio)], { type: mime || "audio/webm" }), `audio.${ext}`);
  form.append("model", "saaras:v4");
  form.append("mode", "transcribe");
  form.append("language_code", langHint ? LANG_BCP47[langHint] : "unknown");
  if (keyterms.length) form.append("keyterms", JSON.stringify(keyterms.slice(0, 50)));
  const res = await fetch(`${BASE}/speech-to-text`, {
    method: "POST",
    headers: { "api-subscription-key": config.sarvamKey },
    body: form,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Sarvam STT ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as { transcript?: string; language_code?: string | null; language_probability?: number | null };
  const text = data.transcript ?? "";
  return { text, confidence: estimateConfidence(text, data.language_probability), language: data.language_code ?? null };
}

async function transliterateToDevanagari(text: string): Promise<string> {
  const res = await fetch(`${BASE}/transliterate`, {
    method: "POST",
    headers: { "api-subscription-key": config.sarvamKey, "content-type": "application/json" },
    body: JSON.stringify({ input: text, source_language_code: "en-IN", target_language_code: "hi-IN" }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) return text;
  const data = (await res.json()) as { transliterated_text?: string };
  return data.transliterated_text || text;
}

// Small in-memory cache: the same lines (greeting, closing) are spoken on every call,
// and Twilio fetches audio by URL, so we keep clips addressable by id.
const clips = new Map<string, Buffer>();

export function getClip(id: string): Buffer | undefined {
  return clips.get(id);
}

/** Returns base64 MP3 and a clip id, or null when Sarvam is off or fails (caller falls back to browser / Twilio <Say>). */
export async function synthesize(text: string, lang: Lang): Promise<{ id: string; base64: string; mime: string } | null> {
  if (!config.sarvamEnabled || !text.trim()) return null;
  const id = createHash("sha1").update(`${lang}|${config.sarvamSpeaker}|${text}`).digest("hex").slice(0, 16);
  const cached = clips.get(id);
  if (cached) return { id, base64: cached.toString("base64"), mime: "audio/mpeg" };
  try {
    // Hindi lines are written in Latin script for display; Hindi voices read Devanagari far better.
    const spoken = lang === "hi" ? await transliterateToDevanagari(text) : text;
    const res = await fetch(`${BASE}/text-to-speech`, {
      method: "POST",
      headers: { "api-subscription-key": config.sarvamKey, "content-type": "application/json" },
      body: JSON.stringify({
        text: spoken.slice(0, 2500),
        language_code: LANG_BCP47[lang],
        model: "bulbul:v3",
        speaker: config.sarvamSpeaker,
        pace: 0.85, // slow and calm
        speech_sample_rate: 22050,
        output_audio_codec: "mp3",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Sarvam TTS ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as { audios?: string[] };
    if (!data.audios?.length) return null;
    const buf = Buffer.concat(data.audios.map((a) => Buffer.from(a, "base64")));
    if (clips.size > 500) clips.delete(clips.keys().next().value!);
    clips.set(id, buf);
    return { id, base64: buf.toString("base64"), mime: "audio/mpeg" };
  } catch (err) {
    console.warn(`[tts] ${(err as Error).message} — falling back`);
    return null;
  }
}
