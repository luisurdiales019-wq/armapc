import search from '../api/fixtures/search.json';
import compare from '../api/fixtures/compare.json';
import type { CompareResponse, Offer, Product, SearchResponse } from '../types';

export const searches = search as unknown as Record<'machala' | 'incompleteBoard' | 'noBoard' | 'gpu' | 'otherCity' | 'gpuOtherCity' | 'empty', SearchResponse>;
export const comparisons = compare as unknown as Record<string, CompareResponse>;

const byMpn = (r: SearchResponse, mpn: string) => r.products.find((p) => p.mpn === mpn)!;
export const kit2x16: Product = byMpn(searches.machala, 'DEMO-D4-2X16');
export const single1x32: Product = byMpn(searches.machala, 'DEMO-D4-1X32');
export const ddr5: Product = byMpn(searches.machala, 'DEMO-D5-2X16');
export const gpu: Product = searches.gpu.products[0];

export const compareKey = (city: string, ids: string[]) => `${city}|${[...ids].sort().join('+')}`;

export function liveOffer(overrides: Partial<Offer> = {}): Offer {
  return { id: 'live-1', store: 'compugamer', priceUsd: 99.9, shippingUsd: null, inStock: true, checkedAt: '2026-12-05T00:10:48.440Z', url: 'https://www.compugamer.com.ec/producto/x/', simulated: false, ...overrides };
}
