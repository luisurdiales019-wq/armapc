import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, createApiClient, parseCompareResponse, parseSearchResponse } from './client';
import { comparisons, compareKey, gpu, kit2x16, searches } from '../test/fixtures';

const machalaRequest = { query: 'Vivo en Machala, tengo una B760M DDR4 y busco 32 GB de RAM', city: 'Machala', ownedParts: [{ category: 'motherboard', description: 'B760M DDR4' }] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('mock mode', () => {
  const fetchImpl = vi.fn();
  const client = createApiClient({ baseUrl: '', mode: 'mock', fetchImpl, mockDelayMs: 0 });

  it('serves captured fixtures without calling the network', async () => {
    expect(await client.search(machalaRequest)).toEqual(parseSearchResponse(searches.machala));
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('never claims compatibility without a declared board', async () => {
    const res = await client.search({ query: '32 GB de RAM', city: 'Machala', ownedParts: [] });
    expect(res.products.every((p) => p.compatibility === 'unknown')).toBe(true);
  });
  it('picks the scenario from the request', async () => {
    expect(await client.search({ ...machalaRequest, ownedParts: [{ category: 'motherboard', description: 'B760M' }] })).toEqual(parseSearchResponse(searches.incompleteBoard));
    expect(await client.search({ query: 'tarjeta gráfica', city: 'Machala', ownedParts: [] })).toEqual(parseSearchResponse(searches.gpu));
    expect(await client.search({ query: '64 GB de RAM', city: 'Machala', ownedParts: [] })).toEqual(parseSearchResponse(searches.empty));
    expect(await client.search({ query: '32 GB de RAM', city: 'Quito', ownedParts: [] })).toEqual(parseSearchResponse(searches.otherCity));
  });
  it('answers compare from fixtures regardless of id order', async () => {
    const res = await client.compare({ productIds: [gpu.id, kit2x16.id], city: 'Machala' });
    expect(res).toEqual(parseCompareResponse(comparisons[compareKey('machala', [kit2x16.id, gpu.id])]));
  });
  it('rejects an unknown cart like the server does', async () => {
    await expect(client.compare({ productIds: ['nope'], city: 'Machala' })).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND', status: 404 });
  });
});

describe('live mode', () => {
  it('posts JSON to the configured base URL', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(searches.machala));
    const client = createApiClient({ baseUrl: 'http://api.test', mode: 'live', fetchImpl });
    await client.search(machalaRequest);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://api.test/api/search');
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual(machalaRequest);
  });
  it('uses relative URLs when the base is empty', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(comparisons[compareKey('machala', [kit2x16.id])]));
    await createApiClient({ baseUrl: '', mode: 'live', fetchImpl }).compare({ productIds: [kit2x16.id], city: 'Machala' });
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/compare');
  });
  it('surfaces the server message for API errors', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ error: { code: 'PRODUCT_NOT_FOUND', message: 'Producto desconocido o catálogo actualizado: x. Repite la búsqueda.' } }, 404));
    const err = await createApiClient({ baseUrl: '', mode: 'live', fetchImpl }).compare({ productIds: ['x'], city: 'Machala' }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect(err).toMatchObject({ code: 'PRODUCT_NOT_FOUND', status: 404, message: 'Producto desconocido o catálogo actualizado: x. Repite la búsqueda.' });
  });
  it('explains network failures and non-JSON errors in Spanish', async () => {
    const down = createApiClient({ baseUrl: '', mode: 'live', fetchImpl: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) });
    await expect(down.search(machalaRequest)).rejects.toMatchObject({ code: 'NETWORK', message: 'No se pudo conectar con el servidor de ArmaPC. Revisa tu conexión e inténtalo de nuevo.' });
    const html = createApiClient({ baseUrl: '', mode: 'live', fetchImpl: vi.fn().mockResolvedValue(new Response('<h1>Bad gateway</h1>', { status: 502 })) });
    await expect(html.search(machalaRequest)).rejects.toMatchObject({ code: 'HTTP_502', message: 'Error inesperado del servidor (HTTP 502). Inténtalo de nuevo en unos minutos.' });
  });
  it('does not report an abort as an error message', async () => {
    const controller = new AbortController();
    controller.abort();
    const client = createApiClient({ baseUrl: '', mode: 'live', fetchImpl: vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')) });
    await expect(client.search(machalaRequest, controller.signal)).rejects.toMatchObject({ code: 'ABORTED' });
  });
});

describe('timeouts', () => {
  it('reports a timeout that happens while the body downloads', async () => {
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => Promise.resolve({
      ok: true,
      status: 200,
      json: () => new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    } as unknown as Response));
    const client = createApiClient({ baseUrl: '', mode: 'live', fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs: 10 });
    await expect(client.search(machalaRequest)).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
});

describe('mock mode outside Machala', () => {
  const client = createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 });
  it('quotes any other city like the demo backend does: shipping unknown', async () => {
    const search = await client.search({ query: '32 GB de RAM', city: 'Guayaquil', ownedParts: [] });
    expect(search.products.flatMap((p) => p.offers).every((o) => o.shippingUsd === null)).toBe(true);
    const res = await client.compare({ productIds: search.products.map((p) => p.id), city: 'Guayaquil' });
    expect(res.options).toEqual([]);
    expect(res.pendingOptions.length).toBeGreaterThan(0);
  });
  it('answers GPU searches outside Machala with GPU results', async () => {
    const search = await client.search({ query: 'GPU', city: 'Cuenca', ownedParts: [] });
    expect(search.products.every((p) => p.category === 'gpu')).toBe(true);
  });
});

describe('response validation', () => {
  it('marks every offer of a demo response as simulated, whatever the offer says', () => {
    const r = structuredClone(searches.machala) as unknown as { products: { offers: Record<string, unknown>[] }[] };
    for (const p of r.products) for (const o of p.offers) delete o.simulated;
    const parsed = parseSearchResponse(r);
    expect(parsed.products.flatMap((p) => p.offers).every((o) => o.simulated === true)).toBe(true);
  });

  it('drops attribute values of the wrong type instead of rendering them', () => {
    const bad = structuredClone(searches.machala) as unknown as { products: { attributes: Record<string, unknown> }[] };
    bad.products[0].attributes.moduleGb = '16 GB';
    bad.products[0].attributes.chipset = { name: 'RTX' };
    const parsed = parseSearchResponse(bad).products[0].attributes!;
    expect(parsed.moduleGb).toBeNull();
    expect(parsed.chipset).toBeNull();
    expect(parsed.moduleCount).toBe(2);
  });

  it('rejects a search response without products', () => {
    expect(() => parseSearchResponse({ mode: 'demo' })).toThrow(expect.objectContaining({ code: 'INVALID_RESPONSE' }));
  });
  it('rejects an unknown mode or compatibility value', () => {
    expect(() => parseSearchResponse({ ...searches.machala, mode: 'mixed' })).toThrow(ApiClientError);
    const bad = structuredClone(searches.machala);
    (bad.products[0] as { compatibility: string }).compatibility = 'maybe';
    expect(() => parseSearchResponse(bad)).toThrow(ApiClientError);
  });
  it('rejects an offer whose url is not a string', () => {
    const bad = structuredClone(searches.machala) as unknown as { products: { offers: { url: unknown }[] }[] };
    bad.products[0].offers[0].url = 42;
    expect(() => parseSearchResponse(bad)).toThrow(ApiClientError);
  });
  it('accepts a missing url as null and a missing warnings list as empty', () => {
    const r = structuredClone(searches.machala) as unknown as Record<string, unknown> & { products: { offers: Record<string, unknown>[] }[] };
    delete r.warnings;
    delete r.products[0].offers[0].url;
    const parsed = parseSearchResponse(r);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.products[0].offers[0].url).toBeNull();
  });
  it('normalizes a compare response without pendingOptions', () => {
    const { pendingOptions: _p, ...rest } = comparisons[compareKey('machala', [kit2x16.id])];
    expect(parseCompareResponse(rest).pendingOptions).toEqual([]);
  });
  it('rejects a compare option with a non-numeric total', () => {
    const bad = structuredClone(comparisons[compareKey('machala', [kit2x16.id])]) as unknown as { options: { totalUsd: unknown }[] };
    bad.options[0].totalUsd = '70';
    expect(() => parseCompareResponse(bad)).toThrow(ApiClientError);
  });
});
