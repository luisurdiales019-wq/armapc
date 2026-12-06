import type { StoreAdapter } from '../domain.js';
import { CompugamerAdapter } from './compugamer.js';
import { VtexAdapter } from './vtex.js';
import { WooCommerceAdapter } from './woocommerce.js';

/** Real Ecuadorian stores read in live mode. Another WooCommerce store is one more line here. */
export function createLiveAdapters(fetcher: typeof fetch = fetch): StoreAdapter[] {
  return [
    new CompugamerAdapter(fetcher),
    new WooCommerceAdapter({ id: 'computron', baseUrl: 'https://computron.com.ec' }, fetcher),
    new WooCommerceAdapter({ id: 'tecnobytes', baseUrl: 'https://www.tecnobytesec.com' }, fetcher),
    new VtexAdapter({ id: 'novicompu', baseUrl: 'https://www.novicompu.com' }, fetcher),
  ];
}
