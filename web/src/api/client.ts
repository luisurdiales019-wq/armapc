import type { CompareRequest, CompareResponse, SearchRequest, SearchResponse } from '../types';
import { ApiClientError } from './errors';
import { parseCompareResponse, parseSearchResponse } from './guards';
import { createMockFetch } from './mock';

export { ApiClientError } from './errors';
export { parseCompareResponse, parseSearchResponse } from './guards';

type ApiMode = 'mock' | 'live';

export interface ApiClient {
  search(request: SearchRequest, signal?: AbortSignal): Promise<SearchResponse>;
  compare(request: CompareRequest, signal?: AbortSignal): Promise<CompareResponse>;
}

interface ApiClientConfig {
  baseUrl: string;
  mode: ApiMode;
  /** Live transport; mock mode replaces it with the fixture-backed fetch. */
  fetchImpl?: typeof fetch;
  /** Simulated latency in mock mode, so loading states stay visible. */
  mockDelayMs?: number;
  timeoutMs?: number;
}

const TIMEOUT_MESSAGE = 'El servidor tardó demasiado en responder. Inténtalo de nuevo.';
const abortedError = (): ApiClientError => new ApiClientError('ABORTED', 'Solicitud cancelada.');

export function createApiClient({ baseUrl, mode, fetchImpl = (...a) => fetch(...a), mockDelayMs = 350, timeoutMs = 15000 }: ApiClientConfig): ApiClient {
  const root = baseUrl.replace(/\/+$/, '');
  const transport = mode === 'mock' ? createMockFetch(mockDelayMs) : fetchImpl;

  async function post(path: string, body: unknown, signal?: AbortSignal): Promise<unknown> {
    if (signal?.aborted) throw abortedError();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    // One place turns any failure (network, timeout, cancel, cut-off body) into a typed error.
    const classify = (stage: 'connect' | 'body'): ApiClientError => {
      if (timedOut) return new ApiClientError('TIMEOUT', TIMEOUT_MESSAGE);
      if (signal?.aborted) return abortedError();
      return stage === 'connect'
        ? new ApiClientError('NETWORK', 'No se pudo conectar con el servidor de ArmaPC. Revisa tu conexión e inténtalo de nuevo.')
        : new ApiClientError('INVALID_RESPONSE', 'La respuesta del servidor no tiene el formato esperado.');
    };

    try {
      const response = await transport(`${root}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      }).catch(() => { throw classify('connect'); });
      const data: unknown = await response.json().catch(() => {
        if (timedOut || signal?.aborted || response.ok) throw classify('body');
        return undefined; // A non-JSON error page: reported from the status below.
      });
      if (!response.ok) {
        const error = (data as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
        if (error && typeof error.message === 'string') {
          throw new ApiClientError(typeof error.code === 'string' ? error.code : `HTTP_${response.status}`, error.message, response.status);
        }
        throw new ApiClientError(`HTTP_${response.status}`, `Error inesperado del servidor (HTTP ${response.status}). Inténtalo de nuevo en unos minutos.`, response.status);
      }
      return data;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    async search(request, signal) { return parseSearchResponse(await post('/api/search', request, signal)); },
    async compare(request, signal) { return parseCompareResponse(await post('/api/compare', request, signal)); },
  };
}

// The only place that reads the build configuration.
export const api: ApiClient = createApiClient({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
  mode: import.meta.env.VITE_API_MODE === 'live' ? 'live' : 'mock',
});
