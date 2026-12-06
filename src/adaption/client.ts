import { z } from 'zod';

// Server-side client for the official AdaptionLabs API (https://docs.adaptionlabs.ai/api).
// The API key is only ever sent as a Bearer header: it is never logged, thrown or returned.

export const ADAPTION_BASE_URL = 'https://api.prod.adaptionlabs.ai';

export interface AdaptionConfig { apiKey: string; baseUrl: string; timeoutMs: number }

export class AdaptionError extends Error {
  constructor(public status: number | null, public code: string, message: string) { super(message); this.name = 'AdaptionError'; }
}

const datasetListSchema = z.object({
  datasets: z.array(z.object({ dataset_id: z.string(), name: z.string().nullish() }).passthrough()),
  next_cursor: z.string().nullish(),
});
const datasetSchema = z.object({
  dataset_id: z.string(),
  name: z.string(),
  status: z.string(),
  kind: z.string().nullish(),
  row_count: z.number().nullish(),
  configured_column_mapping: z.object({ prompt: z.string().nullish(), completion: z.string().nullish() }).passthrough().nullish(),
}).passthrough();
const modelListSchema = z.object({ data: z.array(z.object({ id: z.string() }).passthrough()) });
const stackListSchema = z.object({
  data: z.array(z.object({ model_id: z.string(), status: z.string() }).passthrough()),
  has_more: z.boolean().nullish(),
  last_id: z.string().nullish(),
});
const responseSchema = z.object({
  id: z.string(),
  status: z.string(),
  output_text: z.string().nullish(),
  error: z.object({ code: z.string().nullish(), message: z.string().nullish() }).nullish(),
  incomplete_details: z.object({ reason: z.string().nullish() }).passthrough().nullish(),
}).passthrough();

export type AdaptionDataset = z.infer<typeof datasetSchema>;
export type AdaptionResponse = z.infer<typeof responseSchema>;
export interface ResponseRequest { model: string; instructions: string; input: string; maxOutputTokens: number }

export class AdaptionClient {
  constructor(private config: AdaptionConfig, private fetchImpl: typeof fetch = (...a) => fetch(...a)) {}

  private async request(path: string, init: { method?: string; body?: unknown; accept?: string } = {}): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.baseUrl}${path}`, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          Accept: init.accept ?? 'application/json',
          ...(init.body !== undefined && { 'Content-Type': 'application/json' }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      const timeout = (error as { name?: string })?.name === 'TimeoutError';
      throw new AdaptionError(null, timeout ? 'TIMEOUT' : 'NETWORK', timeout ? 'AdaptionLabs no respondió a tiempo.' : 'No se pudo conectar con AdaptionLabs.');
    }
    if (!response.ok) {
      // The provider's message is not echoed: it could quote request data.
      const code = response.status === 401 || response.status === 403 ? 'AUTH' : response.status === 429 ? 'RATE_LIMITED' : `HTTP_${response.status}`;
      const message = code === 'AUTH' ? 'AdaptionLabs rechazó la clave de API.' : code === 'RATE_LIMITED' ? 'AdaptionLabs limitó las solicitudes (429).' : `AdaptionLabs respondió HTTP ${response.status}.`;
      throw new AdaptionError(response.status, code, message);
    }
    return response;
  }

  private async json<T>(path: string, schema: z.ZodType<T>, init?: { method?: string; body?: unknown }): Promise<T> {
    const response = await this.request(path, init);
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) throw new AdaptionError(response.status, 'INVALID_RESPONSE', `Respuesta de AdaptionLabs con formato inesperado en ${path.split('?')[0]}.`);
    return parsed.data;
  }

  listDatasets(params: { q?: string; cursor?: string; limit?: number }) {
    const query = new URLSearchParams({ limit: String(params.limit ?? 100), ...(params.q && { q: params.q }), ...(params.cursor && { cursor: params.cursor }) });
    return this.json(`/api/v1/datasets?${query}`, datasetListSchema);
  }

  getDataset(id: string) { return this.json(`/api/v1/datasets/${encodeURIComponent(id)}`, datasetSchema); }

  async downloadDataset(id: string): Promise<string> {
    const response = await this.request(`/api/v1/datasets/${encodeURIComponent(id)}/download?fileFormat=jsonl`, { accept: 'application/x-ndjson, application/json, text/plain' });
    return response.text();
  }

  listModels() { return this.json('/api/v1/models', modelListSchema); }

  listStacks(after?: string) { return this.json(`/api/v1/stacks?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`, stackListSchema); }

  createResponse(req: ResponseRequest): Promise<AdaptionResponse> {
    return this.json('/api/v1/responses', responseSchema, {
      method: 'POST',
      // store:false: catalog listings are not kept as stored conversations on the provider.
      body: { model: req.model, instructions: req.instructions, input: req.input, temperature: 0, max_output_tokens: req.maxOutputTokens, store: false },
    });
  }
}
