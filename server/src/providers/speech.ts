// Speech providers.
//   STT: Sarvam saaras:v4 → Groq Whisper (whisper-large-v3) → browser, by which keys are set.
//   TTS: Sarvam bulbul:v3 → browser speechSynthesis. (Groq has no Indian-language voices.)
// Docs: https://docs.sarvam.ai/api-reference-docs, https://console.groq.com/docs/speech-to-text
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

function audioFile(audio: Buffer, mime: string): { blob: Blob; name: string } {
  const ext = mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : mime.includes("mp4") ? "m4a" : "webm";
  return { blob: new Blob([new Uint8Array(audio)], { type: mime || "audio/webm" }), name: `audio.${ext}` };
}

async function sarvamTranscribe(audio: Buffer, mime: string, langHint: Lang | null, keyterms: string[]): Promise<SttResult> {
  const form = new FormData();
  const f = audioFile(audio, mime);
  form.append("file", f.blob, f.name);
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
  if (!res.ok) throw new Error(`Sarvam STT ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { transcript?: string; language_code?: string | null; language_probability?: number | null };
  const text = data.transcript ?? "";
  return { text, confidence: estimateConfidence(text, data.language_probability), language: data.language_code ?? null };
}

const WHISPER_LANG: Record<string, string> = { hindi: "hi-IN", kannada: "kn-IN", tamil: "ta-IN", english: "en-IN", hi: "hi-IN", kn: "kn-IN", ta: "ta-IN", en: "en-IN" };

/**
 * Groq Whisper confidence: mean segment avg_logprob → probability, pulled down when Whisper
 * itself thinks the clip is mostly silence (no_speech_prob), where it tends to invent text.
 */
export function whisperConfidence(text: string, segments: { avg_logprob?: number; no_speech_prob?: number }[]): number {
  const base = estimateConfidence(text, null);
  if (base < 0.6 || !segments.length) return base;
  const lp = segments.reduce((a, s) => a + (s.avg_logprob ?? -1), 0) / segments.length;
  const noSpeech = Math.max(...segments.map((s) => s.no_speech_prob ?? 0));
  const c = Math.exp(lp) * (1 - noSpeech);
  return Math.max(0, Math.min(0.95, c));
}

async function groqTranscribe(audio: Buffer, mime: string, langHint: Lang | null, keyterms: string[]): Promise<SttResult> {
  const form = new FormData();
  const f = audioFile(audio, mime);
  form.append("file", f.blob, f.name);
  form.append("model", config.groqSttModel);
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  if (langHint) form.append("language", langHint); // ISO-639-1: hi, kn, ta, en
  // Whisper's prompt nudges spelling of names it would otherwise mangle.
  form.append("prompt", `UPI payment helpline. Shops: ${keyterms.join(", ")}. Words: payment, refund, bank, rupaye, kata, cut aaytu.`.slice(0, 600));
  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { authorization: `Bearer ${config.groqKey}` },
    body: form,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Groq STT ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { text?: string; language?: string; segments?: { avg_logprob?: number; no_speech_prob?: number }[] };
  const text = (data.text ?? "").trim();
  return { text, confidence: whisperConfidence(text, data.segments ?? []), language: data.language ? WHISPER_LANG[data.language.toLowerCase()] ?? null : null };
}

/** Tries each configured STT provider in order (STT_PROVIDER / whichever keys are set). */
export async function transcribe(audio: Buffer, mime: string, langHint: Lang | null, keyterms: string[] = []): Promise<SttResult & { provider: string }> {
  const providers = config.sttProviders;
  if (!providers.length) throw new Error("no server speech-to-text configured");
  let lastErr: Error | null = null;
  for (const p of providers) {
    try {
      const r = p === "sarvam" ? await sarvamTranscribe(audio, mime, langHint, keyterms) : await groqTranscribe(audio, mime, langHint, keyterms);
      return { ...r, provider: p };
    } catch (err) {
      lastErr = err as Error;
      console.warn(`[stt] ${p}: ${lastErr.message}, trying next`);
    }
  }
  throw lastErr ?? new Error("speech-to-text failed");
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
