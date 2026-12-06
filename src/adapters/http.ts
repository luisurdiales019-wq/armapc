/** Keeps only absolute http(s) URLs, e.g. product photos taken from store data. */
export function httpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try { const url = new URL(value); return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null; } catch { return null; }
}
const headers = { Accept: 'application/json', 'User-Agent': 'ArmaPC/1.0 (catalog comparison)' };
/** GET a store's public JSON API. Errors name the host only, never the full URL. */
export async function getJson(fetcher: typeof fetch, url: string): Promise<{ body: unknown; headers: Headers }> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(15000), headers });
  if (!response.ok) throw new Error(`${new URL(url).host} HTTP ${response.status}`);
  return { body: await response.json(), headers: response.headers };
}
