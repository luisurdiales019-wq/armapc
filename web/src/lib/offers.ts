import type { Compatibility, Offer, Product, ResponseMode } from '../types';
import { formatUsd, fromCents, toCents } from './format';

export type Tone = 'ok' | 'bad' | 'warn' | 'neutral' | 'unknown';
export interface Label { text: string; tone: Tone }

const COMPATIBILITY_LABELS: Record<Compatibility, Label> = {
  compatible: { text: 'Compatible', tone: 'ok' },
  incompatible: { text: 'Incompatible', tone: 'bad' },
  unknown: { text: 'Sin verificar', tone: 'unknown' },
};

export const compatibilityLabel = (c: Compatibility): Label => COMPATIBILITY_LABELS[c];

export function shippingLabel(offer: Offer): Label {
  if (offer.shippingUsd === null) return { text: 'Envío por confirmar', tone: 'warn' };
  if (offer.shippingUsd === 0) return { text: 'Envío gratis', tone: 'ok' };
  return { text: `Envío ${formatUsd(offer.shippingUsd)}`, tone: 'neutral' };
}

export function stockLabel(offer: Offer): Label {
  if (offer.inStock === false) return { text: 'Agotado', tone: 'bad' };
  if (offer.inStock === null) return { text: 'Stock sin confirmar', tone: 'warn' };
  return { text: 'En stock', tone: 'ok' };
}

export function offerTotal(offer: Offer): number | null {
  if (offer.priceUsd === null || offer.shippingUsd === null) return null;
  return fromCents(toCents(offer.priceUsd) + toCents(offer.shippingUsd));
}

export function cheapestOffer(product: Product): Offer | null {
  let best: Offer | null = null;
  for (const offer of product.offers) {
    if (offer.inStock === false || offer.priceUsd === null) continue;
    if (!best || offer.priceUsd < best.priceUsd!) best = offer;
  }
  return best;
}

export const storeCount = (product: Product): number => new Set(product.offers.map((o) => o.store)).size;

const httpUrl = (value: string | null | undefined): string | null => {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
};

export function safeStoreUrl(offer: Offer): string | null {
  return offer.simulated ? null : httpUrl(offer.url);
}

const STORE_NAMES: Record<string, string> = { compugamer: 'Compugamer', computron: 'Computron', tecnobytes: 'Tecnobytes', novicompu: 'Novicompu' };
/** Commercial name of a store id; unknown ids (and demo stores A, B, C) are shown as they come. */
export const storeName = (id: string): string => STORE_NAMES[id] ?? id;

const available = (product: Product): Offer[] =>
  product.offers.filter((o) => o.inStock !== false && o.priceUsd !== null).sort((a, b) => a.priceUsd! - b.priceUsd!);

export interface LadderRow { offer: Offer; widthPct: number; best: boolean }
/** Offers that can be bought, cheapest first; each trace is drawn in proportion to the dearest one. */
export function offerLadder(product: Product): LadderRow[] {
  const offers = available(product);
  const max = offers.at(-1)?.priceUsd ?? 0;
  return offers.map((offer, i) => ({ offer, widthPct: max > 0 ? Math.max(8, (offer.priceUsd! / max) * 100) : 100, best: i === 0 && offers.length > 1 }));
}

/** What the buyer saves by choosing the cheapest store over the dearest one; null with nothing to compare. */
export function savingsUsd(product: Product): number | null {
  const offers = available(product);
  if (offers.length < 2) return null;
  const gap = toCents(offers.at(-1)!.priceUsd!) - toCents(offers[0].priceUsd!);
  return gap > 0 ? fromCents(gap) : null;
}

/** Photo of the cheapest offer that has one. Simulated offers never show store photos. */
export function productImage(product: Product): string | null {
  const offers = [...product.offers].sort((a, b) => (a.priceUsd ?? Infinity) - (b.priceUsd ?? Infinity));
  for (const offer of offers) {
    if (offer.simulated) continue;
    const url = httpUrl(offer.imageUrl);
    if (url) return url;
  }
  return null;
}

/** When no offer has a shipping quote, the card says so once instead of on every row. */
export function sharedShippingLabel(product: Product): Label | null {
  return product.offers.length > 0 && product.offers.every((o) => o.shippingUsd === null) ? { text: 'Envío por confirmar', tone: 'warn' } : null;
}

export const isSimulated = (offer: Offer, mode: ResponseMode): boolean => offer.simulated === true || mode === 'demo';
