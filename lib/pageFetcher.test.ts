import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extractPageCopy, fetchPageCopy, PageFetchError, MAX_REDIRECTS } from './pageFetcher';

vi.mock('node:dns/promises', () => ({
  lookup: vi.fn(),
}));

import * as dns from 'node:dns/promises';

describe('extractPageCopy', () => {
  it('extracts the headline from the first <h1>', () => {
    const html = '<html><body><h1>Welcome Home</h1></body></html>';
    expect(extractPageCopy(html).headline).toBe('Welcome Home');
  });

  it('falls back to <title> when no <h1> exists', () => {
    const html = '<html><head><title>Fallback Title</title></head><body></body></html>';
    expect(extractPageCopy(html).headline).toBe('Fallback Title');
  });

  it('extracts the sub-headline from the first <h2>', () => {
    const html = '<h1>H</h1><h2>Sub headline here</h2>';
    expect(extractPageCopy(html).subHeadline).toBe('Sub headline here');
  });

  it('joins body copy from multiple <p> tags, filters short paragraphs, caps at 5 and 2000 chars', () => {
    const longParagraphs = Array.from({ length: 7 }, (_, i) => `<p>This is a sufficiently long paragraph number ${i}.</p>`).join('');
    const html = `<h1>H</h1>${longParagraphs}<p>short</p>`;
    const copy = extractPageCopy(html);
    expect(copy.bodyCopy.split('\n')).toHaveLength(5);
    expect(copy.bodyCopy).not.toContain('short');
    expect(copy.bodyCopy.length).toBeLessThanOrEqual(2000);
  });

  it('matches CTA text by keyword', () => {
    const html = '<h1>H</h1><a href="/signup">Get Started</a>';
    expect(extractPageCopy(html).ctaText).toBe('Get Started');
  });

  it('falls back to a class="btn" element when no keyword matches', () => {
    const html = '<h1>H</h1><a class="btn" href="/x">Click here</a>';
    expect(extractPageCopy(html).ctaText).toBe('Click here');
  });

  it('matches social proof from a class="testimonials" element', () => {
    const html = '<h1>H</h1><div class="testimonials">Loved by 500 companies</div>';
    expect(extractPageCopy(html).socialProof).toBe('Loved by 500 companies');
  });

  it('excludes <script>/<style> content from all extracted fields', () => {
    const html = '<script>var h1 = "<h1>fake</h1>";</script><style>.h1 { color: red; }</style><h1>Real Headline</h1>';
    const copy = extractPageCopy(html);
    expect(copy.headline).toBe('Real Headline');
  });
});

describe('isDisallowedHost (via fetchPageCopy/guardedFetch)', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.mocked(dns.lookup).mockReset();
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it.each(['127.0.0.1', '10.0.0.5', '172.16.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fe80::1'])(
    'rejects private/link-local IP literal %s without a network call',
    async (ip) => {
      const url = ip.includes(':') ? `http://[${ip}]/` : `http://${ip}/`;
      await expect(fetchPageCopy(url)).rejects.toThrow(PageFetchError);
      expect(global.fetch).not.toHaveBeenCalled();
    },
  );

  it('allows a public IP literal to proceed to fetch', async () => {
    vi.mocked(global.fetch).mockResolvedValue(
      new Response('<h1>Public Page</h1>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    const copy = await fetchPageCopy('http://93.184.216.34/');
    expect(copy.headline).toBe('Public Page');
  });

  it('rejects localhost without a DNS call', async () => {
    await expect(fetchPageCopy('http://localhost:3000/')).rejects.toThrow(PageFetchError);
    expect(dns.lookup).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('fetchPageCopy / guardedFetch network behavior', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.mocked(dns.lookup).mockReset();
    vi.mocked(dns.lookup).mockResolvedValue({ address: '93.184.216.34', family: 4 } as never);
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('rejects a non-http(s) URL before fetching', async () => {
    await expect(fetchPageCopy('ftp://example.com/')).rejects.toThrow(PageFetchError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('rejects a hostname that resolves (mocked) to a private IP without a network call', async () => {
    vi.mocked(dns.lookup).mockResolvedValue({ address: '10.0.0.1', family: 4 } as never);
    await expect(fetchPageCopy('http://internal.example.com/')).rejects.toThrow(PageFetchError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('follows a redirect chain within MAX_REDIRECTS to a successful response', async () => {
    vi.mocked(global.fetch)
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://example.com/next' } }))
      .mockResolvedValueOnce(new Response('<h1>Landed</h1>', { status: 200, headers: { 'content-type': 'text/html' } }));
    const copy = await fetchPageCopy('http://example.com/');
    expect(copy.headline).toBe('Landed');
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('rejects after exceeding MAX_REDIRECTS', async () => {
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      vi.mocked(global.fetch).mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: 'http://example.com/next' } }),
      );
    }
    await expect(fetchPageCopy('http://example.com/')).rejects.toThrow(PageFetchError);
  });

  it('rejects when a redirect target resolves to a private IP (per-hop guard)', async () => {
    vi.mocked(dns.lookup)
      .mockResolvedValueOnce({ address: '93.184.216.34', family: 4 } as never)
      .mockResolvedValueOnce({ address: '127.0.0.1', family: 4 } as never);
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'http://internal.example.com/' } }),
    );
    await expect(fetchPageCopy('http://example.com/')).rejects.toThrow(PageFetchError);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects a non-2xx final response', async () => {
    vi.mocked(global.fetch).mockResolvedValue(new Response('error', { status: 500 }));
    await expect(fetchPageCopy('http://example.com/')).rejects.toThrow(PageFetchError);
  });

  it('rejects a non-text/html content-type', async () => {
    vi.mocked(global.fetch).mockResolvedValue(
      new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    await expect(fetchPageCopy('http://example.com/')).rejects.toThrow(PageFetchError);
  });

  it('rejects when extraction yields empty headline and bodyCopy', async () => {
    vi.mocked(global.fetch).mockResolvedValue(
      new Response('<div>no headings or paragraphs</div>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    await expect(fetchPageCopy('http://example.com/')).rejects.toThrow(PageFetchError);
  });

  it('surfaces a timed-out fetch as PageFetchError, not an unhandled rejection', async () => {
    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';
    vi.mocked(global.fetch).mockRejectedValue(abortError);
    await expect(fetchPageCopy('http://example.com/')).rejects.toThrow(PageFetchError);
  });
});
