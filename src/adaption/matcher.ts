import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Listing } from '../domain.js';
import type { MatchDecision, PairResolver } from '../matching.js';
import { AdaptionError, type AdaptionClient } from './client.js';
import { categoryOf, type Example } from './dataset.js';

// Settles the listing pairs that local rules leave "uncertain" by asking an AdaptionLabs model.
// Every failure path (no credentials, 429, timeout, invalid output) keeps the pair "uncertain",
// so offers stay separate and the buyer's search keeps working.

const answerSchema = z.object({ label: z.enum(['same', 'different', 'uncertain']), reason: z.string().trim().min(1).max(400) });

const INSTRUCTIONS = [
  'Eres un verificador de identidad de componentes de PC vendidos en Ecuador.',
  'Decide si dos fichas de tiendas distintas venden exactamente la misma variante: fabricante, modelo, MPN y atributos de variante (capacidad, número y tamaño de módulos, generación, velocidad, latencia, formato, color, iluminación).',
  'Usa "same" solo si todo es coherente y nada se contradice. Usa "different" si un atributo verificable difiere. Usa "uncertain" si falta evidencia o hay contradicciones, por ejemplo un MPN que pertenece a otro modelo.',
  'Ignora precios, tiendas y stock.',
  'Responde solo con JSON, sin texto adicional: {"label":"same|different|uncertain","reason":"motivo breve en español"}.',
].join(' ');

const MAX_EXAMPLES = 4;
export const DEFAULT_MAX_OUTPUT_TOKENS = 1200;
const CACHE_LIMIT = 500;
const RATE_LIMIT_COOLDOWN_MS = 60_000;

export interface MatcherOptions {
  client: AdaptionClient | null;
  model: string | null;
  /** Reviewed examples from the local dataset copy (evaluation rows already excluded). */
  examples: () => Promise<Example[]>;
  maxCallsPerSearch: number;
  /** Reasoning models spend ~250 tokens thinking before the JSON answer. */
  maxOutputTokens?: number;
  log?: (line: string) => void;
  now?: () => number;
}

type Cached = { label: MatchDecision['label']; reason: string; requestId: string | null };

/** Only the fields that identify a product: prices, stock and URLs never change the identity. */
function catalogData(l: Listing) {
  const attributes = Object.fromEntries(Object.entries(l.attributes).filter(([, v]) => v !== null));
  return { nombre: l.name, categoria: l.category, fabricante: l.manufacturer, mpn: l.mpn, atributos: attributes };
}

export function parseAnswer(text: string | null | undefined): { label: MatchDecision['label']; reason: string } | null {
  const json = (text ?? '').replace(/```(?:json)?/gi, '').match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  try {
    const parsed = answerSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export class RemoteMatcher {
  private cache = new Map<string, Cached>();
  private cooldownUntil = 0;
  private log: (line: string) => void;
  private now: () => number;

  constructor(private options: MatcherOptions) {
    this.log = options.log ?? ((line) => console.info(line));
    this.now = options.now ?? Date.now;
  }

  get configured() { return Boolean(this.options.client && this.options.model); }

  /** Resolver for one buyer search: may call the API up to maxCallsPerSearch times. */
  forSearch(decisions: MatchDecision[], inScope: (l: Listing) => boolean = () => true): PairResolver {
    return this.resolver(decisions, this.options.maxCallsPerSearch, inScope);
  }

  /** Resolver that never calls the API: compare must rebuild the same groups the search showed. */
  cacheOnly(decisions: MatchDecision[] = []): PairResolver {
    return this.resolver(decisions, 0, () => true);
  }

  private resolver(decisions: MatchDecision[], budget: number, inScope: (l: Listing) => boolean): PairResolver {
    let remaining = budget;
    const record = (d: MatchDecision) => {
      decisions.push(d);
      this.log(`[adaption] ${d.source} ${d.label} ${d.listingIds.join(' ~ ')}${d.requestId ? ` request=${d.requestId}` : ''}`);
    };
    return {
      record,
      resolve: async (a, b) => {
        const listingIds = [a.id, b.id].sort() as [string, string];
        const decide = (d: Omit<MatchDecision, 'listingIds'>, silent = false) => {
          const decision = { listingIds, ...d };
          if (!silent) record(decision);
          return decision;
        };
        if (!this.options.client || !this.options.model) {
          return decide({ label: 'uncertain', source: 'fallback', reason: 'Sin credenciales de AdaptionLabs: se usan solo las reglas locales.', requestId: null });
        }
        const examples = this.selectExamples(await this.options.examples().catch(() => []), a);
        const key = this.cacheKey(a, b, examples);
        const hit = this.cache.get(key);
        if (hit) return decide({ ...hit, source: 'cache' });
        // Pairs outside the buyer's results are never sent; they stay apart without noise in the log.
        if (!inScope(a) && !inScope(b)) return decide({ label: 'uncertain', source: 'fallback', reason: 'Fuera de los resultados de esta búsqueda.', requestId: null }, true);
        if (remaining <= 0) {
          return decide({ label: 'uncertain', source: 'fallback', reason: budget ? 'Límite de consultas a AdaptionLabs por búsqueda alcanzado.' : 'Sin decisión previa en caché.', requestId: null });
        }
        if (this.now() < this.cooldownUntil) {
          return decide({ label: 'uncertain', source: 'fallback', reason: 'AdaptionLabs limitó las solicitudes hace poco (429); se reintentará más tarde.', requestId: null });
        }
        remaining--;
        try {
          const response = await this.options.client.createResponse({
            model: this.options.model,
            instructions: INSTRUCTIONS,
            input: this.prompt(a, b, examples),
            maxOutputTokens: this.options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
          });
          const answer = response.status === 'completed' ? parseAnswer(response.output_text) : null;
          if (!answer) {
            const cut = response.incomplete_details?.reason;
            const reason = cut === 'max_output_tokens'
              ? 'AdaptionLabs cortó la respuesta (max_output_tokens) antes del JSON: el modelo gastó el límite razonando. Sube ADAPTION_MAX_OUTPUT_TOKENS o usa otro modelo.'
              : `Respuesta de AdaptionLabs no válida (estado ${response.status}${cut ? `, ${cut}` : ''}).`;
            return decide({ label: 'uncertain', source: 'fallback', reason, requestId: response.id });
          }
          const result: Cached = { label: answer.label, reason: answer.reason, requestId: response.id };
          this.remember(key, result);
          return decide({ ...result, source: 'remote' });
        } catch (error) {
          if (error instanceof AdaptionError && error.code === 'RATE_LIMITED') this.cooldownUntil = this.now() + RATE_LIMIT_COOLDOWN_MS;
          const reason = error instanceof AdaptionError ? error.message : 'Error inesperado al consultar AdaptionLabs.';
          return decide({ label: 'uncertain', source: 'fallback', reason: `${reason} Se mantienen las ofertas separadas.`, requestId: null });
        }
      },
    };
  }

  private selectExamples(all: Example[], listing: Listing): Example[] {
    const category = listing.category === 'unknown' ? categoryOf(listing.name) : listing.category;
    return all.filter((e) => e.category === category && !e.evaluation && e.status !== 'pending')
      .sort((x, y) => x.rowId.localeCompare(y.rowId))
      .slice(0, MAX_EXAMPLES);
  }

  /** Order-independent; changes when the listings, the model or the reference examples change. */
  private cacheKey(a: Listing, b: Listing, examples: Example[]) {
    const pair = [JSON.stringify(catalogData(a)), JSON.stringify(catalogData(b))].sort();
    return createHash('sha256').update(JSON.stringify([this.options.model, examples.map((e) => `${e.rowId}:${e.label}`), pair])).digest('hex');
  }

  private remember(key: string, value: Cached) {
    if (this.cache.size >= CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, value);
  }

  private prompt(a: Listing, b: Listing, examples: Example[]) {
    const [first, second] = [a, b].sort((x, y) => x.id.localeCompare(y.id));
    const shots = examples.map((e, i) => `Ejemplo ${i + 1}:\n${e.prompt}\nRespuesta: ${e.answer}`);
    return [
      ...(shots.length ? ['Ejemplos revisados del dataset pc_hardware_matching_es:', ...shots, ''] : []),
      'Fichas a comparar (datos de catálogo):',
      `Ficha A: ${JSON.stringify(catalogData(first))}`,
      `Ficha B: ${JSON.stringify(catalogData(second))}`,
    ].join('\n');
  }
}
