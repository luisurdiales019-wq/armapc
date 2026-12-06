import { z } from 'zod';
import type { Listing, StoreAdapter } from '../domain.js';
import { getJson, httpUrl } from './http.js';
import { classifyTitle, decodeEntities, titleAttributes, titleMpn } from './titles.js';

export interface VtexStoreConfig { id: string; baseUrl: string }

const offerSchema = z.object({ Price: z.number().optional(), IsAvailable: z.boolean().optional(), AvailableQuantity: z.number().optional() });
const productSchema = z.object({
  productId: z.string(), productName: z.string(), brand: z.string().optional(), link: z.string().url(),
  items: z.array(z.object({ images: z.array(z.object({ imageUrl: z.unknown() }).passthrough()).optional(), sellers: z.array(z.object({ sellerDefault: z.boolean().optional(), commertialOffer: offerSchema })) })),
});
type CategoryNode = { id: number; children?: CategoryNode[] };
const categorySchema: z.ZodType<CategoryNode> = z.lazy(() => z.object({ id: z.number().int(), children: z.array(categorySchema).optional() }));

const PAGE = 50;          // VTEX returns at most 50 products per request
const MAX_OFFSET = 2500;  // and rejects _from beyond 2500

export function normalizeVtex(raw: unknown, checkedAt: string, storeId: string, source: string): Listing | null {
  const parsed = productSchema.safeParse(raw);
  if (!parsed.success) return null;
  const p = parsed.data;
  // Several SKUs are variants with their own price; like WooCommerce variable products, skip them.
  if (p.items.length !== 1) return null;
  const seller = p.items[0].sellers.find(s => s.sellerDefault) ?? p.items[0].sellers[0];
  if (!seller) return null;
  const name = decodeEntities(p.productName);
  const category = classifyTitle(name);
  if (!category) return null;
  const brand = p.brand ? decodeEntities(p.brand) : null;
  const { Price, IsAvailable, AvailableQuantity } = seller.commertialOffer;
  // The store sells in USD; VTEX gives decimal prices and 0 when there is no price.
  const cents = Price !== undefined && Number.isFinite(Price) && Price > 0 ? Math.round(Price * 100) : null;
  return {
    id: `${storeId}-${p.productId}`, store: storeId, name, category, manufacturer: brand,
    // productReference is the store's code, never an MPN.
    mpn: titleMpn(name, brand), attributes: titleAttributes(name, category),
    priceCents: cents !== null && cents <= 100000000 ? cents : null,
    inStock: IsAvailable === true && (AvailableQuantity ?? 0) > 0 ? true : IsAvailable === false || AvailableQuantity === 0 ? false : null,
    checkedAt, url: p.link, source, simulated: false, imageUrl: httpUrl(p.items[0].images?.[0]?.imageUrl),
  };
}

export class VtexAdapter implements StoreAdapter {
  readonly id: string;
  private readonly base: string;
  constructor(config: VtexStoreConfig, private fetcher: typeof fetch = fetch) { this.id = config.id; this.base = config.baseUrl.replace(/\/+$/, ''); }

  async catalog(): Promise<Listing[]> {
    const { body } = await getJson(this.fetcher, `${this.base}/api/catalog_system/pub/category/tree/1`);
    const tree = z.array(categorySchema).parse(body);
    const byId = new Map<string, Listing>();
    // A category over the offset limit cannot be paged whole, so it is split into its children.
    const visit = async (path: number[], children: CategoryNode[] = []): Promise<void> => {
      const fq = `C:/${path.join('/')}/`;
      const first = await this.page(fq, 0);
      if (first.total !== null && first.total > MAX_OFFSET) {
        if (!children.length) throw new Error(`${this.id}: la categoría ${fq} supera ${MAX_OFFSET} productos.`);
        for (const child of children) await visit([...path, child.id], child.children);
        return;
      }
      let last = first;
      for (const l of first.listings) byId.set(l.id, l);
      for (let from = PAGE; first.total !== null ? from < first.total : last.count === PAGE && from <= MAX_OFFSET; from += PAGE) {
        last = await this.page(fq, from);
        for (const l of last.listings) byId.set(l.id, l);
      }
    };
    for (const node of tree) await visit([node.id], node.children);
    return [...byId.values()];
  }

  private async page(fq: string, from: number) {
    const url = `${this.base}/api/catalog_system/pub/products/search?fq=${encodeURIComponent(fq)}&_from=${from}&_to=${from + PAGE - 1}`;
    const { body, headers } = await getJson(this.fetcher, url);
    const rows = z.array(z.unknown()).parse(body);
    const checkedAt = new Date().toISOString();
    const total = Number(headers.get('resources')?.match(/\/(\d+)$/)?.[1] ?? NaN);
    const listings = rows.map(r => normalizeVtex(r, checkedAt, this.id, url)).filter((l): l is Listing => l !== null);
    return { listings, count: rows.length, total: Number.isSafeInteger(total) ? total : null };
  }

  async shippingCents(): Promise<null> { return null; }
}
