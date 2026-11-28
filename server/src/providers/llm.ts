// Claude turns one messy, code-mixed sentence into structured fields.
// It never decides what to say: the state machine does. If Claude is slow, refuses or errors,
// we silently use the rule-based result, so a call never stalls on the model.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { config } from "../config.js";
import type { Extraction, Lang, Phase, Shop } from "../engine/types.js";

const ExtractionSchema = z.object({
  intent: z.enum(["report_problem", "yes", "no", "done_step", "request_human", "finish", "unknown"]),
  amount: z.number().nullable().describe("Rupee amount the caller says was cut, as a number. null if not said."),
  shop_id: z.string().nullable().describe("id from the shop list, or null if no shop was named or it is not in the list"),
  shop_category: z.enum(["medical", "kirana", "mobile", "bakery", "other"]).nullable(),
  days_ago: z.number().nullable().describe("0 = today, 1 = yesterday (Hindi 'kal' in past tense), 2 = day before, etc."),
  day_part: z.enum(["morning", "afternoon", "evening", "night"]).nullable(),
  language: z.enum(["hi", "kn", "ta", "en"]).describe("The caller's main language, even if they mix in English words"),
  panic: z.boolean().describe("true if the caller sounds scared, upset or angry"),
});

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: config.anthropicKey });
  return client;
}

function systemPrompt(shops: Shop[]): string {
  const list = shops.map((s) => `- id "${s.id}": ${s.name} (${s.category})`).join("\n");
  return `You extract fields from what a caller said to a UPI payment helpline in India.
Callers are first-time UPI users. They speak Hindi, Kannada or Tamil, often mixed with English words, and the text comes from speech recognition so it can be misspelled or in Latin or native script.

Shops this caller may have paid:
${list}

Rules:
- amount: the rupees that were debited. Understand spoken forms such as "saade chaar sau" (450), "dhai sau" (250), "naanooru aivattu" (450), "four fifty" (450). Clock times ("7:40", "8 baje") and day counts are not amounts.
- intent "yes"/"no" only when the utterance is mainly an answer like "haan", "howdu", "aamaam", "nahi", "illa".
- intent "done_step" for "ho gaya", "aaytu", "aachu", "done".
- intent "request_human" when they ask for a person, agent or customer care.
- intent "finish" when they say there is nothing else ("bas", "kuch nahi", "saaku", "podhum").
- Use null for anything not said. Do not guess a shop that was not mentioned.`;
}

export async function llmExtract(text: string, ctx: { shops: Shop[]; lang: Lang; phase: Phase }): Promise<Partial<Extraction> | null> {
  if (!config.llmEnabled || !text.trim()) return null;
  try {
    const response = await getClient().messages.parse(
      {
        model: config.claudeModel,
        max_tokens: 2048,
        system: systemPrompt(ctx.shops),
        output_config: { effort: "low", format: zodOutputFormat(ExtractionSchema) },
        messages: [{ role: "user", content: `Conversation step: ${ctx.phase}. Caller's language so far: ${ctx.lang}.\nCaller said: """${text}"""` }],
      },
      { timeout: 4000, maxRetries: 0 },
    );
    if (response.stop_reason === "refusal" || !response.parsed_output) return null;
    const o = response.parsed_output;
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
    if (err instanceof Anthropic.APIError) console.warn(`[llm] ${err.status ?? ""} ${err.message} — using rules`);
    else console.warn(`[llm] ${(err as Error).message} — using rules`);
    return null;
  }
}
