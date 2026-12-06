import { z } from 'zod';
import type { Listing, StoreAdapter } from '../domain.js';
import { getJson, httpUrl } from './http.js';
import { classifyTitle, decodeEntities, titleAttributes, titleMpn } from './titles.js';

export interface WooStoreConfig { id: string; baseUrl: string; maxPages?: number }
const productSchema = z.object({
  id:z.number().int(), name:z.string(), type:z.string(), permalink:z.string().url(),
  prices:z.object({price:z.string(),currency_code:z.string(),currency_minor_unit:z.number().int(),price_range:z.unknown().optional()}),
  is_in_stock:z.boolean().optional(), is_purchasable:z.boolean().optional(), is_on_backorder:z.boolean().optional(),
  brands:z.array(z.object({name:z.string()})).optional(),
  attributes:z.array(z.object({name:z.string(),terms:z.array(z.object({name:z.string()}))})).optional(),
  images:z.array(z.object({src:z.unknown()}).passthrough()).optional()
});
export const wooProductsUrl = (baseUrl: string) => `${baseUrl.replace(/\/+$/, '')}/wp-json/wc/store/v1/products`;

export function normalizeWooCommerce(raw: unknown, checkedAt: string, storeId: string, source: string): Listing | null {
  const parsed = productSchema.safeParse(raw);
  if (!parsed.success) return null;
  const p = parsed.data;
  // Variable parents are not concrete purchasable variants; do not treat a price range as one price.
  if (p.type !== 'simple' || p.prices.price_range != null) return null;
  const name = decodeEntities(p.name);
  const category = classifyTitle(name);
  if (!category) return null;
  const brand = p.brands?.length === 1 ? decodeEntities(p.brands[0].name) : p.attributes?.find(a => /^(marca|fabricante)$/i.test(a.name))?.terms[0]?.name ?? null;
  const cents = p.prices.currency_code === 'USD' && p.prices.currency_minor_unit === 2 && /^\d+$/.test(p.prices.price) ? Number(p.prices.price) : null;
  return {
    id: `${storeId}-${p.id}`, store: storeId, name, category, manufacturer: brand, mpn: titleMpn(name, brand), attributes: titleAttributes(name, category),
    priceCents: cents !== null && Number.isSafeInteger(cents) && cents <= 100000000 ? cents : null,
    inStock: p.is_purchasable === false || p.is_in_stock === false ? false : p.is_on_backorder === true ? null : p.is_in_stock === true ? true : null,
    checkedAt, url: p.permalink, source, simulated: false, imageUrl: httpUrl(p.images?.[0]?.src),
  };
}

export class WooCommerceAdapter implements StoreAdapter {
  readonly id: string;
  private readonly maxPages: number;
  constructor(private config: WooStoreConfig, private fetcher: typeof fetch = fetch) { this.id = config.id; this.maxPages = config.maxPages ?? 30; }
  async catalog(): Promise<Listing[]> {
    const results: Listing[] = [];
    for (let page = 1; page <= this.maxPages; page++) {
      const url = `${wooProductsUrl(this.config.baseUrl)}?per_page=100&page=${page}`;
      const { body, headers } = await getJson(this.fetcher, url);
      const rows = z.array(z.unknown()).parse(body);
      const checkedAt = new Date().toISOString();
      for (const row of rows) { const listing = normalizeWooCommerce(row, checkedAt, this.id, url); if (listing) results.push(listing); }
      const pages = Number(headers.get('x-wp-totalpages'));
      if (pages > this.maxPages) throw new Error(`${this.id} supera ${this.maxPages * 100} publicaciones; amplía maxPages.`);
      if ((pages > 0 && page >= pages) || rows.length < 100) return results;
    }
    throw new Error(`${this.id}: catálogo incompleto, límite de paginación.`);
  }
  async shippingCents(): Promise<null> { return null; }
}
