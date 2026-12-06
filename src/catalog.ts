import { ApiError, type Listing, type StoreAdapter } from './domain.js';
import { groupProducts, groupWithResolver, type PairResolver } from './matching.js';

export interface CatalogOptions {
  /** How long a snapshot with a failed store lives before retrying (default 60 s). */
  partialTtlMs?: number;
  /** How long a store's last good download is kept while it keeps failing (default 30 min). */
  staleStoreMaxMs?: number;
  /** Overall deadline for one store's whole download; past it the store counts as failed (default 120 s). */
  storeTimeoutMs?: number;
  now?: () => number;
}
type StoreEntry = { listings: Listing[]; fetchedAt: number };
type Fetched = { rows: Listing[]; at: number };
type Snapshot = { listings: Listing[]; unavailable: string[]; expiresAt: number };

const unavailable = () => new ApiError(502, 'CATALOG_UNAVAILABLE', 'No se pudo consultar el catálogo; no se sustituyó por precios demo.');

function validate(listings: Listing[]) {
  if (new Set(listings.map(l => l.id)).size !== listings.length) throw new Error('Duplicate listing ID');
  for (const l of listings) if (l.priceCents !== null && (!Number.isSafeInteger(l.priceCents) || l.priceCents < 0)) throw new Error('Invalid cents');
}

/**
 * One snapshot per store. A failing store keeps its last good download for a while instead of
 * taking the whole catalog down; an expired snapshot is served while a refresh runs in the background.
 */
export class Catalog {
  private stores = new Map<string, StoreEntry>();
  private snapshot: Snapshot | null = null;
  private loading: Promise<Snapshot> | null = null;
  private readonly partialTtlMs: number;
  private readonly staleStoreMaxMs: number;
  private readonly storeTimeoutMs: number;
  private readonly now: () => number;

  constructor(public adapters: StoreAdapter[], private ttlMs = 300000, options: CatalogOptions = {}) {
    if (new Set(adapters.map(a => a.id)).size !== adapters.length) throw new Error('Store IDs must be unique');
    this.partialTtlMs = options.partialTtlMs ?? 60000;
    this.staleStoreMaxMs = options.staleStoreMaxMs ?? 1800000;
    this.storeTimeoutMs = options.storeTimeoutMs ?? 120000;
    this.now = options.now ?? Date.now;
  }

  async listings(): Promise<Listing[]> {
    if (this.ttlMs <= 0) return (await this.load()).listings;
    const current = this.snapshot;
    if (current) {
      if (this.now() >= current.expiresAt && !this.loading) this.load().catch(() => {});
      return current.listings;
    }
    return (await (this.loading ?? this.load())).listings;
  }

  /** Stores without data in the current snapshot. */
  unavailableStores(): string[] { return this.snapshot ? [...this.snapshot.unavailable] : []; }

  /** Resolves when no download is in flight; never rejects. */
  async idle(): Promise<void> { await this.loading?.catch(() => {}); }

  /** Starts the first download without waiting for it (live mode at startup). */
  preload(): void { this.load().catch(() => {}); }

  private load(): Promise<Snapshot> {
    if (this.loading) return this.loading;
    this.loading = Promise.allSettled(this.adapters.map(async a => { const fetched = await this.withDeadline(a); validate(fetched.rows); return fetched; }))
      .then(results => {
        const now = this.now();
        let anyFailed = false;
        results.forEach((result, i) => {
          const id = this.adapters[i].id;
          if (result.status === 'fulfilled') { this.stores.set(id, { listings: result.value.rows, fetchedAt: result.value.at }); return; }
          anyFailed = true;
          const kept = this.stores.get(id);
          if (kept && now - kept.fetchedAt > this.staleStoreMaxMs) this.stores.delete(id);
        });
        const present = this.adapters.filter(a => this.stores.has(a.id));
        if (!present.length) { this.snapshot = null; throw unavailable(); }
        const listings = present.flatMap(a => this.stores.get(a.id)!.listings);
        if (new Set(listings.map(l => l.id)).size !== listings.length) { this.snapshot = null; throw unavailable(); }
        this.snapshot = {
          listings,
          unavailable: this.adapters.filter(a => !this.stores.has(a.id)).map(a => a.id),
          expiresAt: now + (anyFailed ? Math.min(this.ttlMs, this.partialTtlMs) : this.ttlMs),
        };
        return this.snapshot;
      })
      .finally(() => { this.loading = null; });
    return this.loading;
  }

  /** Downloads still running, one per store at most. Each resolves with the time it really finished. */
  private crawls = new Map<string, Promise<Fetched>>();

  /**
   * A slow store must not hold back the others: this load stops waiting for it at the deadline.
   * Its download keeps running, so a later refresh waits on that same download instead of starting
   * another one: a store that is slow never gets crawled twice at once.
   */
  private withDeadline(adapter: StoreAdapter): Promise<Fetched> {
    let crawl = this.crawls.get(adapter.id);
    if (!crawl) {
      // A late result is used by a later refresh: its age must count from when it finished, not from then.
      crawl = adapter.catalog().then((rows) => ({ rows, at: this.now() }));
      this.crawls.set(adapter.id, crawl);
      // A failed download is forgotten at once; a finished one stays until a load has used its result.
      crawl.catch(() => { if (this.crawls.get(adapter.id) === crawl) this.crawls.delete(adapter.id); });
    }
    const current = crawl;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${adapter.id}: tiempo agotado`)), this.storeTimeoutMs); });
    return Promise.race([current, deadline])
      .then((fetched) => { if (this.crawls.get(adapter.id) === current) this.crawls.delete(adapter.id); return fetched; })
      .finally(() => clearTimeout(timer));
  }

  async groups(resolver?: PairResolver) { const listings = await this.listings(); return resolver ? groupWithResolver(listings, resolver) : groupProducts(listings); }

  async shipping(store: string, city: string, listings: Listing[]) {
    const adapter = this.adapters.find(a => a.id === store);
    if (!adapter) throw new Error('Unknown adapter');
    const cents = await adapter.shippingCents(city, listings);
    if (cents !== null && (!Number.isSafeInteger(cents) || cents < 0)) throw new Error('Invalid shipping cents');
    return cents;
  }
}
