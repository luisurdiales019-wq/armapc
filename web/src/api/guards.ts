import type { Attributes, CompareOption, CompareResponse, Offer, Product, SearchResponse } from '../types';
import { ApiClientError } from './errors';

// Hand-written runtime validation: the UI must never render a shape it does not understand.
type Obj = Record<string, unknown>;

const fail = (what: string): never => {
  throw new ApiClientError('INVALID_RESPONSE', 'La respuesta del servidor no tiene el formato esperado.', null, what);
};
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const obj = (x: unknown, what: string): Obj => (isObj(x) ? x : fail(what));
const str = (x: unknown, what: string): string => (typeof x === 'string' ? x : fail(what));
const num = (x: unknown, what: string): number => (typeof x === 'number' && Number.isFinite(x) ? x : fail(what));
const numOrNull = (x: unknown, what: string): number | null => (x === null ? null : num(x, what));
const strOrNull = (x: unknown, what: string): string | null => (x === null || x === undefined ? null : str(x, what));
const bool = (x: unknown, what: string): boolean => (typeof x === 'boolean' ? x : fail(what));
const boolOrNull = (x: unknown, what: string): boolean | null => (x === null ? null : bool(x, what));
const arr = (x: unknown, what: string): unknown[] => (Array.isArray(x) ? x : fail(what));
const strings = (x: unknown, what: string): string[] => (x === undefined ? [] : arr(x, what).map((s) => str(s, what)));
const mode = (x: unknown) => (x === 'demo' || x === 'live' ? x : fail('mode'));

function parseOffer(x: unknown): Offer {
  const o = obj(x, 'offer');
  return {
    id: str(o.id, 'offer.id'),
    store: str(o.store, 'offer.store'),
    priceUsd: numOrNull(o.priceUsd, 'offer.priceUsd'),
    shippingUsd: numOrNull(o.shippingUsd, 'offer.shippingUsd'),
    inStock: boolOrNull(o.inStock, 'offer.inStock'),
    checkedAt: str(o.checkedAt, 'offer.checkedAt'),
    url: strOrNull(o.url, 'offer.url'),
    ...(o.simulated !== undefined && { simulated: bool(o.simulated, 'offer.simulated') }),
    ...(o.source !== undefined && { source: str(o.source, 'offer.source') }),
    ...(o.imageUrl !== undefined && { imageUrl: typeof o.imageUrl === 'string' ? o.imageUrl : null }),
  };
}

const NUMBER_ATTRIBUTES = ['capacityGb', 'moduleCount', 'moduleGb', 'speedMts', 'latency', 'vramGb'] as const;
const STRING_ATTRIBUTES = ['memoryType', 'formFactor', 'chipset'] as const;

// Attributes are display evidence: a value of the wrong type becomes unknown (null), never rendered.
function parseAttributes(a: Obj): Attributes {
  const out: Attributes = {};
  for (const key of NUMBER_ATTRIBUTES) if (key in a) out[key] = typeof a[key] === 'number' && Number.isFinite(a[key]) ? (a[key] as number) : null;
  for (const key of STRING_ATTRIBUTES) if (key in a) out[key] = typeof a[key] === 'string' ? (a[key] as string) : null;
  return out;
}

function parseProduct(x: unknown): Product {
  const p = obj(x, 'product');
  const compatibility = p.compatibility;
  if (compatibility !== 'compatible' && compatibility !== 'incompatible' && compatibility !== 'unknown') fail('product.compatibility');
  const details = p.compatibilityDetails === undefined ? undefined : obj(p.compatibilityDetails, 'product.compatibilityDetails');
  return {
    id: str(p.id, 'product.id'),
    name: str(p.name, 'product.name'),
    category: str(p.category, 'product.category'),
    mpn: strOrNull(p.mpn, 'product.mpn'),
    compatibility: compatibility as Product['compatibility'],
    reason: str(p.reason, 'product.reason'),
    offers: arr(p.offers, 'product.offers').map(parseOffer),
    ...(p.manufacturer !== undefined && { manufacturer: strOrNull(p.manufacturer, 'product.manufacturer') }),
    ...(p.attributes !== undefined && p.attributes !== null && { attributes: parseAttributes(obj(p.attributes, 'product.attributes')) }),
    ...(details && { compatibilityDetails: { checked: strings(details.checked, 'checked'), pending: strings(details.pending, 'pending') } }),
    ...(p.matching !== undefined && p.matching !== null && { matching: parseMatching(obj(p.matching, 'product.matching')) }),
  };
}

const MATCH_LABELS = ['same', 'different', 'uncertain'] as const;
const MATCH_SOURCES = ['rules', 'cache', 'remote', 'fallback'] as const;

function parseMatching(m: Obj): NonNullable<Product['matching']> {
  const label = MATCH_LABELS.find((l) => l === m.label) ?? fail('product.matching.label');
  // Older backends send no source: their groupings always came from local rules.
  const source = m.source === undefined ? 'rules' : MATCH_SOURCES.find((s) => s === m.source) ?? fail('product.matching.source');
  return { label, source, reasons: strings(m.reasons, 'product.matching.reasons'), requestId: strOrNull(m.requestId, 'product.matching.requestId') };
}

export function parseSearchResponse(x: unknown): SearchResponse {
  const r = obj(x, 'search');
  const responseMode = mode(r.mode);
  const products = arr(r.products, 'products').map(parseProduct);
  // A demo response is simulated as a whole: the flag travels with each offer (into the build too).
  if (responseMode === 'demo') for (const p of products) for (const o of p.offers) o.simulated = true;
  return { mode: responseMode, products, warnings: strings(r.warnings, 'warnings') };
}

function parseOption(x: unknown): CompareOption {
  const o = obj(x, 'option');
  return {
    offerIds: arr(o.offerIds, 'option.offerIds').map((id) => str(id, 'option.offerIds')),
    subtotalUsd: numOrNull(o.subtotalUsd, 'option.subtotalUsd'),
    shippingUsd: numOrNull(o.shippingUsd, 'option.shippingUsd'),
    totalUsd: numOrNull(o.totalUsd, 'option.totalUsd'),
    shippingComplete: bool(o.shippingComplete, 'option.shippingComplete'),
    ...(o.stockComplete !== undefined && { stockComplete: bool(o.stockComplete, 'option.stockComplete') }),
    ...(o.pendingReasons !== undefined && { pendingReasons: strings(o.pendingReasons, 'option.pendingReasons') }),
  };
}

export function parseCompareResponse(x: unknown): CompareResponse {
  const r = obj(x, 'compare');
  return {
    mode: mode(r.mode),
    options: arr(r.options, 'options').map(parseOption),
    pendingOptions: r.pendingOptions === undefined ? [] : arr(r.pendingOptions, 'pendingOptions').map(parseOption),
    warnings: strings(r.warnings, 'warnings'),
    ...(r.pricingScope !== undefined && { pricingScope: str(r.pricingScope, 'pricingScope') }),
  };
}
