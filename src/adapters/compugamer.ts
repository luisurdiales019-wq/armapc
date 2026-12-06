import type { Listing } from '../domain.js';
import { normalizeWooCommerce, WooCommerceAdapter, wooProductsUrl } from './woocommerce.js';
const COMPUGAMER_BASE = 'https://www.compugamer.com.ec';
export const COMPUGAMER_SOURCE = wooProductsUrl(COMPUGAMER_BASE);
export const normalizeCompugamer = (raw: unknown, checkedAt: string, source = COMPUGAMER_SOURCE): Listing | null => normalizeWooCommerce(raw, checkedAt, 'compugamer', source);
export class CompugamerAdapter extends WooCommerceAdapter {
  constructor(fetcher: typeof fetch = fetch) { super({ id: 'compugamer', baseUrl: COMPUGAMER_BASE }, fetcher); }
}
