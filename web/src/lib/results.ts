import type { Product } from '../types';
import { cheapestOffer, storeCount } from './offers';

export type SortOrder = 'relevance' | 'price' | 'stores';

const cheapest = (p: Product): number => cheapestOffer(p)?.priceUsd ?? Infinity;

/** Relevance keeps the API order; price uses the cheapest available offer; stores favors wider comparisons. */
export function sortProducts(products: Product[], order: SortOrder): Product[] {
  if (order === 'relevance') return products;
  const sorted = [...products];
  if (order === 'price') sorted.sort((a, b) => cheapest(a) - cheapest(b));
  else sorted.sort((a, b) => storeCount(b) - storeCount(a) || cheapest(a) - cheapest(b));
  return sorted;
}

export const soldOutEverywhere = (p: Product): boolean => p.offers.length > 0 && p.offers.every((o) => o.inStock === false);

export function visibleProducts(products: Product[], order: SortOrder, inStockOnly: boolean): Product[] {
  return sortProducts(inStockOnly ? products.filter((p) => !soldOutEverywhere(p)) : products, order);
}
