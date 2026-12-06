import test from 'node:test';
import assert from 'node:assert/strict';
import { WooCommerceAdapter, normalizeWooCommerce } from '../src/adapters/woocommerce.js';

const woo = (id: number, name: string) => ({ id, name, type: 'simple', permalink: `https://computron.com.ec/p/${id}`, prices: { price: '37334', currency_code: 'USD', currency_minor_unit: 2 }, brands: [{ name: 'ADATA' }], is_in_stock: true });

test('woocommerce: ids by store, all pages', async () => {
  const urls: string[] = [];
  const f = (async (u: string) => {
    urls.push(u); const page = Number(new URL(u).searchParams.get('page'));
    return new Response(JSON.stringify(Array.from({ length: page < 12 ? 100 : 63 }, (_, i) => woo(page * 1000 + i, 'Memoria Udimm 16GB DDR5 5600 MHz Adata'))), { headers: { 'x-wp-totalpages': '12' } });
  }) as typeof fetch;
  const rows = await new WooCommerceAdapter({ id: 'computron', baseUrl: 'https://computron.com.ec' }, f).catalog();
  assert.equal(rows.length, 1163); assert.equal(urls.length, 12);
  assert.ok(urls[0].startsWith('https://computron.com.ec/wp-json/wc/store/v1/products?per_page=100&page=1'));
  assert.equal(rows[0].id, 'computron-1000'); assert.equal(rows[0].store, 'computron'); assert.equal(rows[0].category, 'ram');
  assert.equal(rows[0].priceCents, 37334); assert.equal(rows[0].simulated, false);
});

test('woocommerce: exceeding maxPages fails that store', async () => {
  const f = (async () => new Response(JSON.stringify(Array.from({ length: 100 }, (_, i) => woo(i, 'x'))), { headers: { 'x-wp-totalpages': '5' } })) as typeof fetch;
  await assert.rejects(new WooCommerceAdapter({ id: 's', baseUrl: 'https://s.test', maxPages: 3 }, f).catalog(), /s supera 300 publicaciones/);
});

test('woocommerce: HTTP error names the host', async () => {
  const f = (async () => new Response('', { status: 503 })) as typeof fetch;
  await assert.rejects(new WooCommerceAdapter({ id: 's', baseUrl: 'https://s.test' }, f).catalog(), /s\.test HTTP 503/);
});

test('woocommerce: entities decoded in name', () => {
  assert.equal(normalizeWooCommerce(woo(1, 'Procesador AMD Ryzen 7 8700F &#8211; 8 núcleos'), 'T', 'tecnobytes', 'src')!.name, 'Procesador AMD Ryzen 7 8700F – 8 núcleos');
  assert.equal(normalizeWooCommerce(woo(1, 'Procesador AMD Ryzen 7 8700F'), 'T', 'tecnobytes', 'src')!.id, 'tecnobytes-1');
});

import { VtexAdapter, normalizeVtex } from '../src/adapters/vtex.js';

const vtex = (productId: string, productName: string, offer: object, items = 1) => ({ productId, productName, brand: 'ENV', link: `https://www.novicompu.com/${productId}/p`, productReference: '1PENV9623',
  items: Array.from({ length: items }, () => ({ sellers: [{ sellerDefault: true, commertialOffer: offer }] })) });
const ok = { Price: 76, IsAvailable: true, AvailableQuantity: 3 };

test('vtex: normalizes decimal price, stock, no MPN from productReference', () => {
  const l = normalizeVtex(vtex('9080', 'DDR4 Udimm 3200 Mhz 16GB para computadoras de escritorio', { Price: 145.5, IsAvailable: true, AvailableQuantity: 2 }), 'T', 'novicompu', 'src')!;
  assert.deepEqual([l.id, l.store, l.category, l.priceCents, l.inStock, l.mpn, l.manufacturer, l.url, l.simulated], ['novicompu-9080', 'novicompu', 'ram', 14550, true, null, 'ENV', 'https://www.novicompu.com/9080/p', false]);
  assert.equal(normalizeVtex(vtex('1', 'DDR4 Udimm 3200 Mhz 8GB', { Price: 0, IsAvailable: false, AvailableQuantity: 0 }), 'T', 'novicompu', 's')!.priceCents, null);
  assert.equal(normalizeVtex(vtex('1', 'DDR4 Udimm 3200 Mhz 8GB', {}), 'T', 'novicompu', 's')!.priceCents, null);
  assert.equal(normalizeVtex(vtex('1', 'DDR4 Udimm 3200 Mhz 8GB', { Price: 76, IsAvailable: false, AvailableQuantity: 0 }), 'T', 'novicompu', 's')!.inStock, false);
  assert.equal(normalizeVtex(vtex('2', 'DDR4 Udimm 3200 Mhz 8GB', ok, 2), 'T', 'novicompu', 's'), null);
  assert.equal(normalizeVtex({ ...vtex('3', 'DDR4 Udimm 3200 Mhz 8GB', ok), items: [{ sellers: [] }] }, 'T', 'novicompu', 's'), null);
  assert.equal(normalizeVtex(vtex('4', 'Whisky Johnnie Walker 750ml', ok), 'T', 'novicompu', 's'), null);
});

function fakeVtex(sizes: Record<string, string[]>, requests: string[]) {
  const tree = [{ id: 1001, children: [{ id: 1017, children: [] }, { id: 1019, children: [] }] }, { id: 1009, children: [] }];
  return (async (u: string) => {
    requests.push(u); const url = new URL(u);
    if (url.pathname.endsWith('/category/tree/1')) return new Response(JSON.stringify(tree));
    const fq = url.searchParams.get('fq')!, from = Number(url.searchParams.get('_from')), to = Number(url.searchParams.get('_to'));
    const ids = sizes[fq] ?? [];
    const page = ids.slice(from, to + 1).map(id => vtex(id, id.startsWith('x') ? 'Whisky 750ml' : `DDR4 Udimm 3200 Mhz ${id}GB`, ok));
    return new Response(JSON.stringify(page), { status: 206, headers: { resources: `${from}-${to}/${ids.length}` } });
  }) as typeof fetch;
}

test('vtex: pages each top-level category, splits >2500 into children, dedupes', async () => {
  const requests: string[] = [];
  const range = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));
  const rows = await new VtexAdapter({ id: 'novicompu', baseUrl: 'https://www.novicompu.com' }, fakeVtex({ 'C:/1001/': range(3000), 'C:/1001/1017/': range(60), 'C:/1001/1019/': ['1', 'x1'], 'C:/1009/': ['900'] }, requests)).catalog();
  assert.equal(rows.length, 61);
  assert.equal(new Set(rows.map(r => r.id)).size, 61);
  assert.equal(requests.filter(r => new URL(r).searchParams.get('fq') === 'C:/1001/').length, 1);
  assert.deepEqual(requests.filter(r => new URL(r).searchParams.get('fq') === 'C:/1001/1017/').map(r => new URL(r).searchParams.get('_from')), ['0', '50']);
});

test('vtex: a leaf category over 2500 fails the store', async () => {
  const big = Array.from({ length: 2600 }, (_, i) => String(i));
  await assert.rejects(new VtexAdapter({ id: 'novicompu', baseUrl: 'https://www.novicompu.com' }, fakeVtex({ 'C:/1001/': big, 'C:/1001/1017/': big }, [])).catalog(), /novicompu/);
});

import { createLiveAdapters } from '../src/adapters/stores.js';
import { createApp, createService } from '../src/app.js';
import { once } from 'node:events';

test('live mode reads the four stores, in order, without network at startup', async () => {
  const ids = ['compugamer', 'computron', 'tecnobytes', 'novicompu'];
  assert.deepEqual(createLiveAdapters().map(a => a.id), ids);
  const server = createApp(createService('live')).listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const { port } = server.address() as { port: number };
    const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
    assert.deepEqual([health.mode, health.stores], ['live', ids]);
  } finally { server.close(); }
});

test('offers carry the store product photo when it is an http(s) URL', () => {
  const withImage = { ...woo(7, 'Procesador AMD Ryzen 5 8500G'), images: [{ src: 'https://www.compugamer.com.ec/wp-content/uploads/8500g.webp' }] };
  assert.equal(normalizeWooCommerce(withImage, 'T', 'compugamer', 's')!.imageUrl, 'https://www.compugamer.com.ec/wp-content/uploads/8500g.webp');
  assert.equal(normalizeWooCommerce({ ...withImage, images: [{ src: 'javascript:alert(1)' }] }, 'T', 'compugamer', 's')!.imageUrl, null);
  assert.equal(normalizeWooCommerce(woo(8, 'Procesador AMD Ryzen 5 8500G'), 'T', 'compugamer', 's')!.imageUrl, null);
  const v = vtex('9080', 'DDR4 Udimm 3200 Mhz 16GB', ok);
  (v.items[0] as Record<string, unknown>).images = [{ imageUrl: 'https://novicompu.vtexassets.com/arquivos/ids/1/ram.jpg' }];
  assert.equal(normalizeVtex(v, 'T', 'novicompu', 's')!.imageUrl, 'https://novicompu.vtexassets.com/arquivos/ids/1/ram.jpg');
  assert.equal(normalizeVtex(vtex('9081', 'DDR4 Udimm 3200 Mhz 8GB', ok), 'T', 'novicompu', 's')!.imageUrl, null);
});
