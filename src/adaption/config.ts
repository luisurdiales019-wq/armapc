import { readdir } from 'node:fs/promises';
import { z } from 'zod';
import { ADAPTION_BASE_URL, AdaptionClient } from './client.js';
import { loadExamples, readManifest } from './dataset.js';
import { RemoteMatcher } from './matcher.js';

// AdaptionLabs settings come only from the server environment (.env locally, secrets in deployment).

export const DEFAULT_DATASET_NAME = 'pc_hardware_matching_es';

const envSchema = z.object({
  ADAPTION_API_KEY: z.string().trim().optional(),
  ADAPTION_DATASET_ID: z.string().trim().optional(),
  ADAPTION_DATASET_NAME: z.string().trim().default(DEFAULT_DATASET_NAME),
  ADAPTION_MODEL: z.string().trim().optional(),
  ADAPTION_BASE_URL: z.string().url().default(ADAPTION_BASE_URL),
  ADAPTION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(8000),
  ADAPTION_MAX_CALLS_PER_SEARCH: z.coerce.number().int().min(0).max(20).default(3),
  ADAPTION_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(50).max(16000).default(1200),
  ADAPTION_DATA_DIR: z.string().trim().default('data/adaption'),
});

export type AdaptionSettings = z.infer<typeof envSchema>;

export function readSettings(env: NodeJS.ProcessEnv = process.env): AdaptionSettings {
  // Empty values in .env mean "not configured".
  const clean = Object.fromEntries(Object.entries(env).filter(([k, v]) => k.startsWith('ADAPTION_') && v !== ''));
  return envSchema.parse(clean);
}

export const createClient = (s: AdaptionSettings, fetchImpl?: typeof fetch) =>
  s.ADAPTION_API_KEY ? new AdaptionClient({ apiKey: s.ADAPTION_API_KEY, baseUrl: s.ADAPTION_BASE_URL, timeoutMs: s.ADAPTION_TIMEOUT_MS }, fetchImpl) : null;

/** Dataset id: configured, or the single local copy whose manifest has the configured name. */
async function localDatasetId(s: AdaptionSettings): Promise<string | null> {
  if (s.ADAPTION_DATASET_ID) return s.ADAPTION_DATASET_ID;
  const dirs = await readdir(s.ADAPTION_DATA_DIR).catch(() => [] as string[]);
  const matches: string[] = [];
  for (const dir of dirs) if ((await readManifest(s.ADAPTION_DATA_DIR, dir))?.name === s.ADAPTION_DATASET_NAME) matches.push(dir);
  return matches.length === 1 ? matches[0] : null;
}

export function createMatcherFromEnv(env: NodeJS.ProcessEnv = process.env): RemoteMatcher {
  const s = readSettings(env);
  return new RemoteMatcher({
    client: createClient(s),
    model: s.ADAPTION_MODEL || null,
    maxCallsPerSearch: s.ADAPTION_MAX_CALLS_PER_SEARCH,
    maxOutputTokens: s.ADAPTION_MAX_OUTPUT_TOKENS,
    examples: async () => {
      const id = await localDatasetId(s);
      return id ? loadExamples(s.ADAPTION_DATA_DIR, id) : [];
    },
  });
}
