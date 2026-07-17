import { z } from 'zod';
import type { PageCopy } from './pageFetcher';
import type { Signal } from './signals';

export type ImpactLabel = 'High' | 'Medium' | 'Low';
export type Approach = 'highest_confidence' | 'alternative' | 'experimental';

export interface Variant {
  rank: 1 | 2 | 3;
  approach: Approach;
  headline: string;
  subHeadline: string;
  bodyCopy: string;
  ctaText: string;
  socialProof: string;
  changeExplanation: string;
  impact: ImpactLabel;
  impactRationale: string;
}

// Thrown for any malformed-output failure (network, HTTP error, JSON parse
// failure, schema validation failure) after the retry budget is exhausted.
export class GeminiGenerationError extends Error {}

export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

const GEMINI_TIMEOUT_MS = 30_000;

const RETRY_SUFFIX =
  'IMPORTANT: your previous response could not be parsed as valid JSON matching the required schema. Return ONLY valid JSON matching the schema, with exactly 3 items.';

// The shape the model must return — no rank/approach, those are server-derived
// from array position after validation.
const geminiVariantSchema = z.object({
  headline: z.string().min(1),
  subHeadline: z.string(),
  bodyCopy: z.string().min(1),
  ctaText: z.string(),
  socialProof: z.string(),
  changeExplanation: z.string().min(1),
  impact: z.enum(['High', 'Medium', 'Low']),
  impactRationale: z.string().min(1),
});

const geminiVariantsSchema = z.array(geminiVariantSchema).length(3);

const APPROACHES: Approach[] = ['highest_confidence', 'alternative', 'experimental'];

// OpenAPI-subset schema Gemini's structured-output mode accepts — a strong
// hint to the model, not a hard guarantee of the response shape, so the
// zod validation above is still required regardless of whether this is honored.
const VARIANTS_RESPONSE_SCHEMA = {
  type: 'ARRAY',
  minItems: 3,
  maxItems: 3,
  items: {
    type: 'OBJECT',
    properties: {
      headline: { type: 'STRING' },
      subHeadline: { type: 'STRING' },
      bodyCopy: { type: 'STRING' },
      ctaText: { type: 'STRING' },
      socialProof: { type: 'STRING' },
      changeExplanation: { type: 'STRING' },
      impact: { type: 'STRING', enum: ['High', 'Medium', 'Low'] },
      impactRationale: { type: 'STRING' },
    },
    required: [
      'headline',
      'subHeadline',
      'bodyCopy',
      'ctaText',
      'socialProof',
      'changeExplanation',
      'impact',
      'impactRationale',
    ],
  },
};

function getGeminiApiKey(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    throw new GeminiGenerationError('Gemini API is not configured (missing GEMINI_API_KEY).');
  }
  return key;
}

function buildPrompt(pageCopy: PageCopy, signals: Signal[]): string {
  const signalsText =
    signals.length > 0
      ? signals.map((s) => `- ${s.message}`).join('\n')
      : 'No specific performance issues were detected against the fixed benchmark thresholds.';

  return `
You are a conversion-rate-optimization copywriter improving a landing page.

Current page copy:
Headline: ${pageCopy.headline || '(not found)'}
Sub-headline: ${pageCopy.subHeadline || '(not found)'}
Body copy: ${pageCopy.bodyCopy || '(not found)'}
CTA text: ${pageCopy.ctaText || '(not found)'}
Social proof: ${pageCopy.socialProof || '(not found)'}

Detected performance signals:
${signalsText}

Generate exactly 3 landing page copy variants, in ranked order:
1. The highest-confidence approach given the signals above.
2. A distinct alternative approach.
3. An experimental approach.

For each variant, provide a modified headline, sub-headline, body copy, CTA text, and social
proof, a concise explanation of what changed and why, and a qualitative impact label — exactly
"High", "Medium", or "Low" — with a one-sentence rationale. The impact label is a qualitative
judgment only: it must NOT include or imply a statistical or numeric prediction (no percentages,
no "expected uplift" figures, no confidence intervals).

Only modify copy (headline, sub-headline, body copy, CTA text, social proof). Do not propose
layout, design, or structural changes.
`;
}

async function callGeminiOnce(prompt: string, apiKey: string): Promise<unknown> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: VARIANTS_RESPONSE_SCHEMA,
        temperature: 0.9,
      },
    }),
    signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Gemini API returned HTTP ${response.status}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== 'string') {
    throw new Error('Gemini response missing expected text content.');
  }
  return JSON.parse(text);
}

// "Malformed Gemini output" is interpreted broadly and shares one retry budget:
// an HTTP-error response, a network/timeout failure, a non-JSON response body,
// and a response that fails schema validation are all treated the same way.
export async function generateVariants(pageCopy: PageCopy, signals: Signal[]): Promise<Variant[]> {
  const apiKey = getGeminiApiKey();
  const basePrompt = buildPrompt(pageCopy, signals);

  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0 ? basePrompt : `${basePrompt}\n\n${RETRY_SUFFIX}`;
    try {
      const raw = await callGeminiOnce(prompt, apiKey);
      const parsed = geminiVariantsSchema.safeParse(raw);
      if (parsed.success) {
        return parsed.data.map((v, i) => ({
          ...v,
          rank: (i + 1) as 1 | 2 | 3,
          approach: APPROACHES[i],
        }));
      }
    } catch {
      // network error, non-2xx, JSON.parse failure — fall through to retry
    }
  }

  throw new GeminiGenerationError('AI variant generation returned invalid output after a retry.');
}
