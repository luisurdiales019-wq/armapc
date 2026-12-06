import type { CompareRequest, SearchRequest } from '../types';

// Mock mode replays responses captured from the Codex backend (scripts/capture-fixtures.mjs).
// It is a fetch implementation, so mock and live share the same transport, errors and validation.
// It recognizes the demo scenarios only; when it cannot know the answer it prefers
// "unknown" compatibility over a wrong "compatible".

type Fixtures = Record<string, unknown>;

const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

export function pickSearch(searches: Fixtures, request: SearchRequest): unknown {
  const query = normalize(request.query);
  const board = request.ownedParts.find((p) => normalize(p.category) === 'motherboard');
  const machala = normalize(request.city) === 'machala';
  if (/\b64\s*gb\b/.test(query)) return searches.empty;
  if (/\b(gpu|grafica|video|rtx|radeon)\b/.test(query)) return machala ? searches.gpu : searches.gpuOtherCity;
  // The demo backend has no shipping rate outside Machala: one capture stands for every other city.
  if (!machala) return searches.otherCity;
  if (!board) return searches.noBoard;
  return /\bddr\s*4\b/.test(normalize(board.description)) ? searches.machala : searches.incompleteBoard;
}

export function pickCompare(comparisons: Fixtures, request: CompareRequest): unknown {
  const city = normalize(request.city) === 'machala' ? 'machala' : 'otra';
  return comparisons[`${city}|${[...request.productIds].sort().join('+')}`];
}

function pickResponse(path: string, body: unknown, searches: Fixtures, comparisons: Fixtures): unknown {
  if (path === '/api/search') return pickSearch(searches, body as SearchRequest);
  if (path === '/api/compare') return pickCompare(comparisons, body as CompareRequest);
  return undefined;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (signal?.aborted) return abort();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(timer); abort(); }, { once: true });
  });
}

export function createMockFetch(delayMs: number): typeof fetch {
  return async (input, init) => {
    await wait(delayMs, init?.signal);
    // Loaded on first use, so live builds never parse the fixtures.
    const [{ default: searches }, { default: comparisons }] = await Promise.all([import('./fixtures/search.json'), import('./fixtures/compare.json')]);
    const path = new URL(String(input), 'http://mock.local').pathname;
    const body = JSON.parse(String(init?.body ?? '{}'));
    const response = pickResponse(path, body, searches, comparisons);
    if (response) return json(response);
    return json({ error: { code: 'PRODUCT_NOT_FOUND', message: 'Producto desconocido o catálogo actualizado. Repite la búsqueda.' } }, 404);
  };
}
