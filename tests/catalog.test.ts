import test from 'node:test';
import assert from 'node:assert/strict';
import { Catalog } from '../src/catalog.js';
import { ArmaPCService } from '../src/service.js';
import { demoListings } from '../src/adapters/demo.js';
import { RemoteMatcher } from '../src/adaption/matcher.js';
import type { Listing, StoreAdapter } from '../src/domain.js';

const L = (id: string, store: string, priceCents = 1000): Listing => ({ ...demoListings()[0], id, store, priceCents, simulated: false });
function store(id: string, impl: () => Promise<Listing[]>) {
  const s = { calls: 0, adapter: { id, catalog: async () => { s.calls++; return impl(); }, shippingCents: async () => null } as StoreAdapter };
  return s;
}
const fail = async (): Promise<Listing[]> => { throw new Error('upstream'); };
const clock = () => { const c = { t: 0, now: () => c.t }; return c; };
const warning = (id: string) => `No se pudo consultar la tienda ${id}; los resultados no incluyen sus precios.`;
const noRemote = () => new RemoteMatcher({ client: null, model: null, examples: async () => [], maxCallsPerSearch: 0, log: () => {} });

test('one store fails: others served, warning, no 502', async () => {
  const a = store('A', async () => [L('A-1', 'A')]), b = store('B', fail);
  const catalog = new Catalog([a.adapter, b.adapter]);
  assert.deepEqual((await catalog.listings()).map(l => l.id), ['A-1']);
  assert.deepEqual(catalog.unavailableStores(), ['B']);
  const service = new ArmaPCService('live', catalog, noRemote());
  const result = await service.search('32 GB de RAM', 'Machala', []);
  assert.ok(result.warnings.includes(warning('B')));
  const compared = await service.compare([result.products[0].id], 'Machala');
  assert.ok(compared.warnings.includes(warning('B')));
});

test('all stores fail on first load → CATALOG_UNAVAILABLE', async () => {
  await assert.rejects(new Catalog([store('A', fail).adapter, store('B', fail).adapter]).listings(), { code: 'CATALOG_UNAVAILABLE' });
});

test('expired snapshot is served while refreshing in background', async () => {
  const c = clock(); let data = [L('A-1', 'A')];
  const a = store('A', async () => data);
  const catalog = new Catalog([a.adapter], 1000, { now: c.now });
  assert.deepEqual((await catalog.listings()).map(l => l.id), ['A-1']);
  c.t = 1001; data = [L('A-2', 'A')];
  assert.deepEqual((await catalog.listings()).map(l => l.id), ['A-1']);
  await catalog.idle();
  assert.deepEqual((await catalog.listings()).map(l => l.id), ['A-2']);
  assert.equal(a.calls, 2);
});

test('partial snapshot expires after partialTtlMs', async () => {
  const c = clock(); const a = store('A', async () => [L('A-1', 'A')]), b = store('B', fail);
  const catalog = new Catalog([a.adapter, b.adapter], 300000, { now: c.now });
  await catalog.listings();
  c.t = 59999; await catalog.listings(); await catalog.idle(); assert.equal(b.calls, 1);
  c.t = 60001; await catalog.listings(); await catalog.idle(); assert.equal(b.calls, 2);
});

test('failed refresh keeps last good store data up to 30 min, then drops it', async () => {
  const c = clock(); let up = true;
  const a = store('A', async () => { if (!up) throw new Error('down'); return [L('A-1', 'A')]; });
  const catalog = new Catalog([a.adapter], 1000, { now: c.now });
  await catalog.listings();
  up = false; c.t = 1001;
  await catalog.listings(); await catalog.idle();
  assert.deepEqual((await catalog.listings()).map(l => l.id), ['A-1']);
  assert.deepEqual(catalog.unavailableStores(), []);
  c.t = 1800001;
  await catalog.listings(); await catalog.idle();
  await assert.rejects(catalog.listings(), { code: 'CATALOG_UNAVAILABLE' });
});

test('invalid cents fail only that store', async () => {
  const catalog = new Catalog([store('A', async () => [L('A-1', 'A')]).adapter, store('B', async () => [L('B-1', 'B', -1)]).adapter]);
  assert.deepEqual((await catalog.listings()).map(l => l.id), ['A-1']);
  assert.deepEqual(catalog.unavailableStores(), ['B']);
});

test('ttl 0 always reloads', async () => {
  let cents = 100; const a = store('A', async () => [L('A-1', 'A', cents)]);
  const catalog = new Catalog([a.adapter], 0);
  assert.equal((await catalog.listings())[0].priceCents, 100);
  cents = 200;
  assert.equal((await catalog.listings())[0].priceCents, 200);
  assert.equal(a.calls, 2);
});

test('preload never throws', async () => {
  const catalog = new Catalog([store('A', fail).adapter]);
  catalog.preload(); await catalog.idle();
});

test('a store that never answers counts as failed after storeTimeoutMs', { timeout: 3000 }, async () => {
  const a = store('A', async () => [L('A-1', 'A')]), b = store('B', () => new Promise<Listing[]>(() => {}));
  const catalog = new Catalog([a.adapter, b.adapter], 300000, { storeTimeoutMs: 50 });
  assert.deepEqual((await catalog.listings()).map(l => l.id), ['A-1']);
  assert.deepEqual(catalog.unavailableStores(), ['B']);
});

test('a store still downloading is not crawled again; its late result is used on the next refresh', { timeout: 5000 }, async () => {
  const c = clock();
  let release: (rows: Listing[]) => void = () => {};
  const a = store('A', async () => [L('A-1', 'A')]);
  const b = store('B', () => new Promise<Listing[]>((resolve) => { release = resolve; }));
  const catalog = new Catalog([a.adapter, b.adapter], 300000, { now: c.now, storeTimeoutMs: 30 });
  await catalog.listings();
  assert.deepEqual(catalog.unavailableStores(), ['B']);
  c.t = 60001; await catalog.listings(); await catalog.idle();
  assert.equal(b.calls, 1);
  release([L('B-1', 'B')]);
  await new Promise((r) => setTimeout(r, 10));
  c.t = 120002; await catalog.listings(); await catalog.idle();
  assert.equal(b.calls, 1);
  assert.deepEqual((await catalog.listings()).map((l) => l.id), ['A-1', 'B-1']);
  assert.deepEqual(catalog.unavailableStores(), []);
});

test('a late download keeps the time it actually finished, not the time it was used', { timeout: 5000 }, async () => {
  const c = clock();
  let release: (rows: Listing[]) => void = () => {};
  let fail = false;
  const a = store('A', async () => [L('A-1', 'A')]);
  const b = store('B', () => (fail ? Promise.reject(new Error('down')) : new Promise<Listing[]>((resolve) => { release = resolve; })));
  const catalog = new Catalog([a.adapter, b.adapter], 50000, { now: c.now, storeTimeoutMs: 30, staleStoreMaxMs: 150000 });
  await catalog.listings();                       // B misses the deadline
  c.t = 1000; release([L('B-1', 'B')]); await new Promise((r) => setTimeout(r, 10));   // B finishes at t=1000
  c.t = 120000; await catalog.listings(); await catalog.idle();                        // its result is used at t=120000
  assert.deepEqual(catalog.unavailableStores(), []);
  fail = true;
  c.t = 200000; await catalog.listings(); await catalog.idle();                        // B fails; its data is 199 s old, past the 150 s limit
  assert.deepEqual(catalog.unavailableStores(), ['B']);
});
