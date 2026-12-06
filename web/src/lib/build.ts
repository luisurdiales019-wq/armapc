import type { OwnedPart, Product } from '../types';
import { formatUsd, fromCents, toCents } from './format';
import { cheapestOffer } from './offers';

/** Backend limit for POST /api/compare. */
export const MAX_COMPARE = 5;

export interface BuildState {
  /** Parts the buyer already has: sent to search for compatibility, never priced. */
  owned: OwnedPart[];
  toBuy: Product[];
  /** Product id → owned parts its compatibility was checked against (serialized). */
  checkedWith: Record<string, string>;
}

export type BuildAction =
  | { type: 'addOwned'; part: OwnedPart }
  | { type: 'removeOwned'; index: number }
  | { type: 'setOwned'; parts: OwnedPart[] }
  | { type: 'addProduct'; product: Product; checkedWith?: OwnedPart[] }
  | { type: 'removeProduct'; id: string }
  /** A new search returned fresher copies (compatibility, offers) of products already in the build. */
  | { type: 'refreshProducts'; products: Product[]; checkedWith?: OwnedPart[] };

export const emptyBuild: BuildState = { owned: [], toBuy: [], checkedWith: {} };

const ownedKey = (parts: OwnedPart[]) => JSON.stringify(parts.map((p) => [p.category, p.description.trim()]));

/** False when the owned parts changed since this product's compatibility was checked. */
export const isCheckedWithCurrentParts = (state: BuildState, id: string): boolean => state.checkedWith[id] === ownedKey(state.owned);

export function buildReducer(state: BuildState, action: BuildAction): BuildState {
  switch (action.type) {
    case 'addOwned': {
      const description = action.part.description.trim();
      if (!description) return state;
      return { ...state, owned: [...state.owned, { category: action.part.category, description }] };
    }
    case 'setOwned':
      return { ...state, owned: action.parts.filter((p) => p.description.trim()) };
    case 'removeOwned':
      return { ...state, owned: state.owned.filter((_, i) => i !== action.index) };
    case 'addProduct': {
      if (state.toBuy.some((p) => p.id === action.product.id)) return state;
      const checkedWith = action.checkedWith ? { ...state.checkedWith, [action.product.id]: ownedKey(action.checkedWith) } : state.checkedWith;
      return { ...state, toBuy: [...state.toBuy, action.product], checkedWith };
    }
    case 'removeProduct': {
      const { [action.id]: _removed, ...checkedWith } = state.checkedWith;
      return { ...state, toBuy: state.toBuy.filter((p) => p.id !== action.id), checkedWith };
    }
    case 'refreshProducts': {
      const fresh = new Map(action.products.map((p) => [p.id, p]));
      const refreshed = state.toBuy.filter((p) => fresh.has(p.id));
      if (!refreshed.length) return state;
      const checkedWith = { ...state.checkedWith };
      if (action.checkedWith) for (const p of refreshed) checkedWith[p.id] = ownedKey(action.checkedWith);
      return { ...state, toBuy: state.toBuy.map((p) => fresh.get(p.id) ?? p), checkedWith };
    }
  }
}

export type Availability = 'available' | 'soldOut' | 'noPrice';

export function availability(product: Product): Availability {
  if (cheapestOffer(product)) return 'available';
  const soldOut = product.offers.length > 0 && product.offers.every((o) => o.inStock === false);
  return soldOut ? 'soldOut' : 'noPrice';
}

export function priceSummary(product: Product): string {
  const best = cheapestOffer(product);
  if (best) return `Desde ${formatUsd(best.priceUsd!)}`;
  return availability(product) === 'soldOut' ? 'Agotado en todas las tiendas' : 'Sin precio disponible';
}

export const compareProductIds = (state: BuildState): string[] => state.toBuy.map((p) => p.id);

/** Lowest known price of each part to buy (no shipping), plus how many parts have no usable price. */
export function partsSubtotal(state: BuildState): { knownUsd: number | null; missing: number } {
  let cents = 0;
  let priced = 0;
  for (const product of state.toBuy) {
    const offer = cheapestOffer(product);
    if (!offer) continue;
    cents += toCents(offer.priceUsd!);
    priced++;
  }
  return { knownUsd: priced ? fromCents(cents) : null, missing: state.toBuy.length - priced };
}

export function canCompare(state: BuildState): { ok: boolean; reason?: string } {
  if (!state.toBuy.length) return { ok: false, reason: 'Añade al menos una pieza por comprar.' };
  const soldOut = state.toBuy.find((p) => availability(p) === 'soldOut');
  if (soldOut) return { ok: false, reason: `${soldOut.name} está agotada en todas las tiendas. Quítala para comparar.` };
  if (state.toBuy.length > MAX_COMPARE) return { ok: false, reason: `Puedes comparar hasta ${MAX_COMPARE} piezas a la vez.` };
  return { ok: true };
}
