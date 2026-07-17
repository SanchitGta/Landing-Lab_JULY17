import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { generateVariants, GeminiGenerationError } from './gemini';
import type { PageCopy } from './pageFetcher';
import type { Signal } from './signals';

const pageCopy: PageCopy = {
  headline: 'Old Headline',
  subHeadline: 'Old Sub',
  bodyCopy: 'Old body copy.',
  ctaText: 'Sign Up',
  socialProof: 'Trusted by many',
};

const signals: Signal[] = [{ type: 'bounce_rate', message: 'Hero messaging may be weak', metricValue: 0.8 }];

function geminiResponse(variants: unknown) {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(variants) }] } }],
    }),
    { status: 200 },
  );
}

function wellFormedVariant(overrides: Record<string, unknown> = {}) {
  return {
    headline: 'New Headline',
    subHeadline: 'New Sub',
    bodyCopy: 'New body copy.',
    ctaText: 'Get Started',
    socialProof: 'Loved by thousands',
    changeExplanation: 'Sharpened the value proposition.',
    impact: 'High',
    impactRationale: 'Directly addresses the weak hero signal.',
    ...overrides,
  };
}

describe('generateVariants', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.unstubAllEnvs();
  });

  it('returns 3 variants with rank/approach derived from array position on a well-formed first response', async () => {
    const variants = [wellFormedVariant({ headline: 'A' }), wellFormedVariant({ headline: 'B' }), wellFormedVariant({ headline: 'C' })];
    vi.mocked(global.fetch).mockResolvedValueOnce(geminiResponse(variants));

    const result = await generateVariants(pageCopy, signals);
    expect(result).toHaveLength(3);
    expect(result[0]).toMatchObject({ rank: 1, approach: 'highest_confidence', headline: 'A' });
    expect(result[1]).toMatchObject({ rank: 2, approach: 'alternative', headline: 'B' });
    expect(result[2]).toMatchObject({ rank: 3, approach: 'experimental', headline: 'C' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('retries once on invalid JSON text and succeeds, sending RETRY_SUFFIX in the second call body', async () => {
    vi.mocked(global.fetch)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'not valid json' }] } }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(geminiResponse([wellFormedVariant(), wellFormedVariant(), wellFormedVariant()]));

    const result = await generateVariants(pageCopy, signals);
    expect(result).toHaveLength(3);
    expect(global.fetch).toHaveBeenCalledTimes(2);

    const secondCallBody = JSON.parse(vi.mocked(global.fetch).mock.calls[1][1]!.body as string);
    const secondPromptText = secondCallBody.contents[0].parts[0].text;
    expect(secondPromptText).toContain('your previous response could not be parsed as valid JSON');
  });

  it('retries and throws GeminiGenerationError when only 2 variants are returned on both attempts', async () => {
    const twoVariants = [wellFormedVariant(), wellFormedVariant()];
    vi.mocked(global.fetch).mockResolvedValue(geminiResponse(twoVariants));

    await expect(generateVariants(pageCopy, signals)).rejects.toThrow(GeminiGenerationError);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('retries and throws GeminiGenerationError when impact is outside High/Medium/Low on both attempts', async () => {
    const invalidImpact = [
      wellFormedVariant({ impact: 'Extreme' }),
      wellFormedVariant({ impact: 'Extreme' }),
      wellFormedVariant({ impact: 'Extreme' }),
    ];
    vi.mocked(global.fetch).mockResolvedValue(geminiResponse(invalidImpact));

    await expect(generateVariants(pageCopy, signals)).rejects.toThrow(GeminiGenerationError);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('throws GeminiGenerationError on an HTTP error status from both attempts', async () => {
    vi.mocked(global.fetch).mockResolvedValue(new Response('error', { status: 500 }));

    await expect(generateVariants(pageCopy, signals)).rejects.toThrow(GeminiGenerationError);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('throws GeminiGenerationError with the missing GEMINI_API_KEY message when unset, without calling fetch', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');

    await expect(generateVariants(pageCopy, signals)).rejects.toThrow(/missing GEMINI_API_KEY/);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
