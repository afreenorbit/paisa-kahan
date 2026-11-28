// An LLM turns one messy, code-mixed sentence into structured fields. It never decides what to
// say: the state machine does. Providers are tried in order (whichever keys are present):
//   Groq (fast, OpenAI-compatible) → Sarvam (Indian-language model) → rules only.
// If a provider is slow (> 4 s), errors, or returns invalid JSON, the next one is tried; if all
// fail, the rule-based result is used, so a call never stalls on a model.
import { z } from "zod";
import { config, type LlmProvider } from "../config.js";
import type { Extraction, Lang, Phase, Shop } from "../engine/types.js";

const ExtractionSchema = z.object({
  intent: z.enum(["report_problem", "yes", "no", "done_step", "request_human", "finish", "unknown"]),
  amount: z.number().nullable(),
  shop_id: z.string().nullable(),
  shop_category: z.enum(["medical", "kirana", "mobile", "bakery", "other"]).nullable(),
  days_ago: z.number().nullable(),
  day_part: z.enum(["morning", "afternoon", "evening", "night"]).nullable(),
  language: z.enum(["hi", "kn", "ta", "en"]),
  panic: z.boolean(),
});
type Raw = z.infer<typeof ExtractionSchema>;

const TIMEOUT_MS = 4000;

function systemPrompt(shops: Shop[]): string {
  const list = shops.map((s) => `- "${s.id}": ${s.name} (${s.category})`).join("\n");
  return `You extract fields from what a caller said to a UPI payment helpline in India.
Callers are first-time UPI users. They speak Hindi, Kannada or Tamil, often mixed with English words. The text comes from speech recognition, so it may be misspelled and in Latin or native script.

Shops this caller may have paid (use the id in quotes):
${list}

Reply with ONLY a JSON object, no other text:
{"intent": one of "report_problem" | "yes" | "no" | "done_step" | "request_human" | "finish" | "unknown",
 "amount": number or null,        // rupees debited. "saade chaar sau"=450, "dhai sau"=250, "naanooru aivattu"=450, "four fifty"=450. Clock times ("7:40", "8 baje") and day counts are NOT amounts.
 "shop_id": string or null,       // an id from the list above, only if that shop was mentioned
 "shop_category": "medical" | "kirana" | "mobile" | "bakery" | "other" | null,
 "days_ago": number or null,      // 0 today, 1 yesterday (Hindi "kal" in past tense), 2 day before, 7 last week
 "day_part": "morning" | "afternoon" | "evening" | "night" | null,
 "language": "hi" | "kn" | "ta" | "en",   // the caller's main language, even when mixed with English
 "panic": boolean}                // true if the caller sounds scared, upset or angry

intent rules: "yes"/"no" only when the utterance is mainly an answer ("haan", "howdu", "aamaam", "nahi", "illa"); "done_step" for "ho gaya", "aaytu", "aachu", "done"; "request_human" when they ask for a person or customer care; "finish" when they say there is nothing else ("bas", "kuch nahi", "saaku", "podhum"). Use null for anything not said. Never guess a shop that was not mentioned.`;
}

function userPrompt(text: string, ctx: { lang: Lang; phase: Phase }): string {
  return `Conversation step: ${ctx.phase}. Caller's language so far: ${ctx.lang}.\nCaller said: """${text}"""`;
}

/** Pulls the first {...} block out of a reply, in case a model wraps it in prose or code fences. */
function parseJson(content: string): Raw | null {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const r = ExtractionSchema.safeParse(JSON.parse(content.slice(start, end + 1)));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

async function chat(url: string, headers: Record<string, string>, body: object): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
  return data.choices?.[0]?.message?.content ?? "";
}

// ---------------- providers ----------------

async function groq(system: string, user: string): Promise<string> {
  const model = config.groqModel;
  const reasoning = model.startsWith("openai/gpt-oss");
  return chat("https://api.groq.com/openai/v1/chat/completions", { authorization: `Bearer ${config.groqKey}` }, {
    model,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    response_format: { type: "json_object" },
    temperature: 0,
    max_completion_tokens: 1024,
    // gpt-oss models reason first; keep it short and out of the content. Other models reject these fields.
    ...(reasoning ? { reasoning_effort: "low", include_reasoning: false } : {}),
  });
}

async function sarvam(system: string, user: string): Promise<string> {
  return chat("https://api.sarvam.ai/v1/chat/completions", { "api-subscription-key": config.sarvamKey }, {
    model: config.sarvamLlmModel,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    response_format: { type: "json_object" },
    reasoning_effort: null, // thinking off: faster, and reasoning tokens can't eat the JSON
    temperature: 0.2,
    max_tokens: 1024,
  });
}

const CALLERS: Record<LlmProvider, (system: string, user: string) => Promise<string>> = { groq, sarvam };

// ---------------- public ----------------

export async function llmExtract(text: string, ctx: { shops: Shop[]; lang: Lang; phase: Phase }): Promise<Partial<Extraction> | null> {
  const providers = config.llmProviders;
  if (!providers.length || !text.trim()) return null;
  const system = systemPrompt(ctx.shops);
  const user = userPrompt(text, ctx);
  for (const p of providers) {
    try {
      const o = parseJson(await CALLERS[p](system, user));
      if (!o) {
        console.warn(`[llm] ${p}: reply was not valid JSON, trying next`);
        continue;
      }
      const shopId = o.shop_id && ctx.shops.some((s) => s.id === o.shop_id) ? o.shop_id : null;
      return {
        intent: o.intent,
        amount: o.amount && o.amount > 0 ? Math.round(o.amount) : null,
        shop_name: shopId,
        shop_category: o.shop_category,
        time_hint: o.days_ago === null && o.day_part === null ? null : { daysAgo: o.days_ago, part: o.day_part },
        language: o.language,
        panic: o.panic,
      };
    } catch (err) {
      console.warn(`[llm] ${p}: ${(err as Error).message}, trying next`);
    }
  }
  return null; // caller falls back to the rule-based extraction
}
