import * as dns from 'node:dns/promises';
import * as net from 'node:net';

export interface PageCopy {
  headline: string;
  subHeadline: string;
  bodyCopy: string;
  ctaText: string;
  socialProof: string;
}

// Every user-facing failure reason from this module is thrown as this type,
// so the route can distinguish "page fetch failed" from other errors without
// string-matching.
export class PageFetchError extends Error {}

export const MAX_REDIRECTS = 5;
export const PAGE_FETCH_TIMEOUT_MS = 10_000;
export const MAX_HTML_BYTES = 5 * 1024 * 1024;

const CTA_KEYWORDS = [
  'get started',
  'sign up',
  'start free',
  'try free',
  'buy now',
  'subscribe',
  'book a demo',
  'contact us',
  'download',
  'learn more',
];

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
  const [a, b] = parts;
  if (a === 127) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true; // covers cloud metadata endpoints
  if (a === 0) return true;
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1') return true;
  if (lower.startsWith('fe80:')) return true; // link-local, RFC 4291 fe80::/10
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique-local, RFC 4291 fc00::/7
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return false;
}

// Node built-ins only — no dependency. A DNS resolution failure is treated
// as disallowed (fail closed).
async function isDisallowedHost(hostname: string): Promise<boolean> {
  if (hostname.toLowerCase() === 'localhost') return true;

  const version = net.isIP(hostname);
  if (version === 4) return isPrivateIPv4(hostname);
  if (version === 6) return isPrivateIPv6(hostname);

  try {
    const { address, family } = await dns.lookup(hostname);
    return family === 4 ? isPrivateIPv4(address) : isPrivateIPv6(address);
  } catch {
    return true;
  }
}

function stripTags(html: string, tags: string[]): string {
  let result = html;
  for (const tag of tags) {
    result = result.replace(new RegExp(`<${tag}[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi'), '');
  }
  return result;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function textContent(fragment: string | null | undefined): string {
  if (!fragment) return '';
  const stripped = fragment.replace(/<[^>]*>/g, ' ');
  return decodeEntities(stripped).replace(/\s+/g, ' ').trim();
}

function firstMatch(html: string, regex: RegExp): string | null {
  const match = html.match(regex);
  return match ? match[1] : null;
}

function allMatches(html: string, regex: RegExp): string[] {
  return [...html.matchAll(regex)].map((m) => m[1]);
}

function findCta(html: string): string {
  const candidates = allMatches(html, /<a[^>]*>([\s\S]*?)<\/a>/gi).concat(
    allMatches(html, /<button[^>]*>([\s\S]*?)<\/button>/gi),
  );
  for (const raw of candidates) {
    const text = textContent(raw);
    const lower = text.toLowerCase();
    if (CTA_KEYWORDS.some((kw) => lower.includes(kw))) {
      return text;
    }
  }

  const firstButton = firstMatch(html, /<button[^>]*>([\s\S]*?)<\/button>/i);
  if (firstButton) return textContent(firstButton);

  const btnOrCtaClass = firstMatch(html, /<a[^>]*class="[^"]*(?:btn|cta)[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
  if (btnOrCtaClass) return textContent(btnOrCtaClass);

  return '';
}

function findSocialProof(html: string): string {
  const regex = /<[^>]+(?:class|id)="[^"]*(?:testimonial|proof|trusted|logos|reviews|rating)[^"]*"[^>]*>([\s\S]*?)<\/[a-zA-Z0-9]+>/i;
  const match = firstMatch(html, regex);
  return match ? textContent(match) : '';
}

export function extractPageCopy(html: string): PageCopy {
  const cleaned = stripTags(html, ['script', 'style', 'noscript']);

  const headline =
    textContent(firstMatch(cleaned, /<h1[^>]*>([\s\S]*?)<\/h1>/i)) ||
    textContent(firstMatch(cleaned, /<title[^>]*>([\s\S]*?)<\/title>/i)) ||
    '';

  const subHeadline = textContent(firstMatch(cleaned, /<h2[^>]*>([\s\S]*?)<\/h2>/i)) || '';

  const paragraphs = allMatches(cleaned, /<p[^>]*>([\s\S]*?)<\/p>/gi)
    .map((p) => textContent(p))
    .filter((t) => t.length > 20)
    .slice(0, 5);
  const bodyCopy = paragraphs.join('\n').slice(0, 2000);

  const ctaText = findCta(cleaned);
  const socialProof = findSocialProof(cleaned);

  return { headline, subHeadline, bodyCopy, ctaText, socialProof };
}

// The redirect-hop re-validation is load-bearing, not defensive extra: fetch()
// follows redirects transparently by default, so a check on only the initial
// URL's host would leave an open bypass (a public URL that 302s to an
// internal address).
async function guardedFetch(urlString: string, hopsRemaining = MAX_REDIRECTS): Promise<Response> {
  const url = new URL(urlString);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new PageFetchError('Landing page URL must use http or https.');
  }
  if (await isDisallowedHost(url.hostname)) {
    throw new PageFetchError('This URL cannot be fetched (points to a private or internal address).');
  }

  const response = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(PAGE_FETCH_TIMEOUT_MS),
    headers: { 'User-Agent': 'LandingLab-OptimizationBot/1.0' },
  });

  if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.get('location')) {
    if (hopsRemaining <= 0) {
      throw new PageFetchError('Too many redirects while fetching the landing page.');
    }
    const nextUrl = new URL(response.headers.get('location')!, url);
    return guardedFetch(nextUrl.toString(), hopsRemaining - 1);
  }

  return response;
}

export async function fetchPageCopy(url: string): Promise<PageCopy> {
  let response: Response;
  try {
    response = await guardedFetch(url);
  } catch (err) {
    if (err instanceof PageFetchError) throw err;
    throw new PageFetchError('Could not reach the landing page URL.');
  }

  if (!response.ok) {
    throw new PageFetchError(`The landing page responded with an error (HTTP ${response.status}).`);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
    throw new PageFetchError('The landing page URL did not return an HTML page.');
  }

  const text = (await response.text()).slice(0, MAX_HTML_BYTES);
  const copy = extractPageCopy(text);
  if (copy.headline === '' && copy.bodyCopy === '') {
    throw new PageFetchError('Could not extract any readable copy from the landing page.');
  }

  return copy;
}
