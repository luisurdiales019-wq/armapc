import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyAttributes, type Listing } from '../src/domain.js';
import { demoListings, createDemoAdapters } from '../src/adapters/demo.js';
import { matchProducts, groupProducts } from '../src/matching.js';
import { Catalog } from '../src/catalog.js';
import { ArmaPCService } from '../src/service.js';
import { createApp, createService } from '../src/app.js';
import { AdaptionClient } from '../src/adaption/client.js';
import { RemoteMatcher } from '../src/adaption/matcher.js';
import { syncDataset, AmbiguousDatasetError } from '../src/adaption/sync.js';
import { auditRow } from '../src/adaption/dataset.js';

const KEY = 'test-secret-key-123';
type Route = (url: URL, init: RequestInit) => Response | Promise<Response>;
function fakeFetch(route: Route) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const impl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    return route(url, init);
  }) as typeof fetch;
  return { impl, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const responseBody = (text: string, id = 'resp_123') => ({ id, object: 'response', status: 'completed', model: 'm', output: [], output_text: text });
const client = (impl: typeof fetch) => new AdaptionClient({ apiKey: KEY, baseUrl: 'https://api.test', timeoutMs: 1000 }, impl);
const matcher = (impl: typeof fetch | null, opts: Partial<ConstructorParameters<typeof RemoteMatcher>[0]> = {}) =>
  new RemoteMatcher({ client: impl ? client(impl) : null, model: impl ? 'stack/armapc-matcher' : null, examples: async () => [], maxCallsPerSearch: 3, ...opts });

const cpu = (id: string, store: string, name: string, mpn: string): Listing => ({
  id, store, name, category: 'cpu', manufacturer: 'AMD', mpn, attributes: emptyAttributes(), priceCents: 50000, inStock: true,
  checkedAt: '2026-01-01T00:00:00.000Z', url: `https://example.com/${id}`, source: 'test', simulated: true,
});
const ryzenPair = () => [cpu('r-a', 'A', 'Procesador AMD Ryzen 9 7950X3D', '100-100001277WOF'), cpu('r-b', 'B', 'AMD Ryzen 9 7950X3D 16 núcleos', '100-100001277WOF')];
const serviceWith = (listings: Listing[], m: RemoteMatcher) =>
  new ArmaPCService('demo', new Catalog(['A', 'B', 'C'].map((id) => ({ id, catalog: async () => listings.filter((l) => l.store === id), shippingCents: async () => 1000 }))), m);
const pair16 = () => demoListings().filter((l) => l.attributes.capacityGb === 16);

test('regression: Ryzen 9 7950X3D listings with the 9950X MPN stay uncertain and separate, without a remote call', async () => {
  const [a, b] = ryzenPair();
  const result = matchProducts(a, b);
  assert.equal(result.label, 'uncertain');
  assert.equal(result.contradiction, true);
  assert.match(result.reasons.join(' '), /Ryzen 9 9950X/);
  assert.equal(groupProducts([a, b]).length, 2);
  const fake = fakeFetch(() => json(responseBody('{"label":"same","reason":"x"}')));
  const res = await serviceWith([a, b], matcher(fake.impl)).search('Ryzen 9 7950X3D procesador', 'Machala', []);
  assert.equal(res.products.length, 2);
  assert.ok(res.products.every((p) => p.matching.label === 'uncertain'));
  assert.equal(fake.calls.length, 0);
  assert.ok(res.matchingDecisions.some((d) => d.source === 'rules' && d.label === 'uncertain'));
});

test('rules resolve DDR4 vs DDR5 and 2 × 16 GB vs 1 × 32 GB without remote calls', async () => {
  const fake = fakeFetch(() => json(responseBody('{"label":"same","reason":"x"}')));
  const s = new ArmaPCService('demo', new Catalog(createDemoAdapters()), matcher(fake.impl));
  const res = await s.search('32 GB de RAM', 'Machala', []);
  assert.equal(res.products.length, 3);
  assert.equal(fake.calls.length, 0);
});

test('a plausible pair the rules cannot settle goes to AdaptionLabs, is grouped on same, then cached in either order', async () => {
  const fake = fakeFetch((url) => {
    assert.equal(url.pathname, '/api/v1/responses');
    return json(responseBody('```json\n{"label":"same","reason":"Mismo kit DDR4 2 × 8 GB 3200."}\n```', 'resp_abc'));
  });
  const m = matcher(fake.impl);
  const s = new ArmaPCService('demo', new Catalog(createDemoAdapters()), m);
  const res = await s.search('16 GB de RAM', 'Machala', []);
  assert.equal(fake.calls.length, 1);
  const call = fake.calls[0];
  assert.equal(call.init.method, 'POST');
  assert.equal((call.init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
  const body = JSON.parse(String(call.init.body));
  assert.equal(body.model, 'stack/armapc-matcher');
  assert.equal(body.store, false);
  assert.equal(res.products.length, 1);
  assert.equal(res.products[0].offers.length, 2);
  assert.equal(res.products[0].matching.source, 'remote');
  assert.equal(res.products[0].matching.requestId, 'resp_abc');
  assert.ok(res.matchingDecisions.some((d) => d.source === 'remote' && d.label === 'same' && d.requestId === 'resp_abc'));

  const again = await s.search('16 GB de RAM', 'Machala', []);
  assert.equal(fake.calls.length, 1);
  assert.equal(again.products[0].matching.source, 'cache');
  assert.equal(again.products[0].id, res.products[0].id);
  const [x, y] = pair16();
  assert.equal((await m.forSearch([]).resolve(y, x)).source, 'cache');

  const compare = await s.compare([res.products[0].id], 'Machala');
  assert.equal(fake.calls.length, 1);
  assert.ok(compare.options.length + compare.pendingOptions.length > 0);
});

test('a "different" or invalid answer keeps offers separate', async () => {
  for (const text of ['{"label":"different","reason":"Latencias distintas."}', 'no es JSON', '{"label":"igual","reason":"x"}']) {
    const fake = fakeFetch(() => json(responseBody(text)));
    const res = await new ArmaPCService('demo', new Catalog(createDemoAdapters()), matcher(fake.impl)).search('16 GB de RAM', 'Machala', []);
    assert.equal(res.products.length, 2, text);
  }
});

test('auth errors, 429 and missing credentials fall back to local rules and the search still works', async () => {
  for (const status of [401, 429, 500]) {
    const fake = fakeFetch(() => json({ error: { code: 'x', message: `bad ${KEY}` } }, status));
    const res = await new ArmaPCService('demo', new Catalog(createDemoAdapters()), matcher(fake.impl)).search('16 GB de RAM', 'Machala', []);
    assert.equal(res.products.length, 2);
    const decision = res.matchingDecisions.find((d) => d.source === 'fallback');
    assert.ok(decision, `fallback decision for ${status}`);
    assert.equal(decision.label, 'uncertain');
    assert.ok(!JSON.stringify(res).includes(KEY), 'the key never reaches the response');
  }
  const none = await new ArmaPCService('demo', new Catalog(createDemoAdapters()), matcher(null)).search('16 GB de RAM', 'Machala', []);
  assert.equal(none.products.length, 2);
  assert.match(none.matchingDecisions.find((d) => d.source === 'fallback')!.reason, /credenciales/);
});

test('a response cut by max_output_tokens says why, and the token budget is configurable', async () => {
  const fake = fakeFetch(() => json({ id: 'resp_cut', object: 'response', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [{ type: 'reasoning' }], output_text: '' }));
  const res = await new ArmaPCService('demo', new Catalog(createDemoAdapters()), matcher(fake.impl, { maxOutputTokens: 1500 })).search('16 GB de RAM', 'Machala', []);
  assert.equal(JSON.parse(String(fake.calls[0].init.body)).max_output_tokens, 1500);
  const decision = res.matchingDecisions.find((d) => d.source === 'fallback')!;
  assert.equal(decision.requestId, 'resp_cut');
  assert.match(decision.reason, /max_output_tokens/);
  assert.match(decision.reason, /ADAPTION_MAX_OUTPUT_TOKENS|otro modelo/);
  assert.equal(res.products.length, 2);
});

test('remote calls per search are capped', async () => {
  // Distinct wording per listing, so each pair is a new question (identical listings would hit the cache).
  const listings = Array.from({ length: 5 }, (_, i) => ({ ...pair16()[1], id: `ram-${i}`, name: `Kit 16GB DDR4 3200 variante ${i}`, store: ['A', 'B', 'C'][i % 3] }));
  const fake = fakeFetch(() => json(responseBody('{"label":"different","reason":"x"}')));
  await serviceWith(listings, matcher(fake.impl, { maxCallsPerSearch: 2 })).search('16 GB de RAM', 'Machala', []);
  assert.equal(fake.calls.length, 2);
});

test('HTTP search exposes how each grouping was decided, never the key', async () => {
  const fake = fakeFetch(() => json(responseBody('{"label":"same","reason":"ok"}', 'resp_http')));
  const server = createApp(createService('demo', false, 300000, matcher(fake.impl))).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const r = await fetch(`http://127.0.0.1:${address.port}/api/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: '16 GB de RAM', city: 'Machala' }) });
    const text = await r.text();
    assert.equal(r.status, 200);
    assert.ok(!text.includes(KEY));
    const body = JSON.parse(text);
    assert.equal(body.products[0].matching.source, 'remote');
    assert.ok(Array.isArray(body.matchingDecisions));
  } finally {
    server.close();
  }
});

// ── Dataset sync ──────────────────────────────────────────────────────────────

const ryzenRow = {
  enhanced_prompt: 'Ficha A: "Procesador AMD Ryzen 9 7950X3D", MPN 100-100001277WOF. Ficha B: "AMD Ryzen 9 7950X3D 16 núcleos", MPN 100-100001277WOF. ¿Es el mismo producto?',
  enhanced_completion: '{"label":"same","reason":"Mismo MPN."}',
};
const ramRow = {
  enhanced_prompt: 'Ficha A: "Kingston FURY Beast 2x16GB DDR4 3200 CL16", MPN KF432C16BBK2/32. Ficha B: "Kingston Fury 32GB (2x16) DDR4-3200", MPN KF432C16BBK2/32.',
  enhanced_completion: '{"label":"same","reason":"Mismo MPN y atributos."}',
};
const noEvidenceRow = { enhanced_prompt: 'Ficha A: "RAM 16GB DDR4". Ficha B: "Memoria 16 GB DDR4".', enhanced_completion: 'same' };
const unlabeledRow = { enhanced_prompt: 'Ficha A: "GPU 8GB". Ficha B: "Tarjeta 8GB".', enhanced_completion: 'No lo sé.' };

function datasetApi(rows: unknown[], opts: { listing?: { dataset_id: string; name: string }[]; download?: string } = {}) {
  const jsonl = opts.download ?? rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  return fakeFetch((url) => {
    if (url.pathname === '/api/v1/datasets') {
      const all = opts.listing ?? [{ dataset_id: 'ds-1', name: 'pc_hardware_matching_es' }];
      const page = url.searchParams.get('cursor') ? all.slice(1) : all.slice(0, 1);
      return json({ datasets: page.map((d) => ({ ...d, status: 'succeeded', created_at: 'x', updated_at: 'x' })), next_cursor: url.searchParams.get('cursor') || all.length < 2 ? null : 'c2' });
    }
    if (url.pathname === '/api/v1/datasets/ds-1') return json({ dataset_id: 'ds-1', kind: 'invented', name: 'pc_hardware_matching_es', status: 'succeeded', row_count: rows.length, configured_column_mapping: null });
    if (url.pathname === '/api/v1/datasets/ds-1/download') {
      assert.equal(url.searchParams.get('fileFormat'), 'jsonl');
      return new Response(jsonl, { status: 200 });
    }
    if (url.pathname === '/api/v1/models') return json({ object: 'list', data: [{ id: 'qwen3.5-397b', created: 1, object: 'model', owned_by: 'platform' }] });
    if (url.pathname === '/api/v1/stacks') return json({ object: 'list', data: [{ id: 's1', object: 'stack', name: 'ArmaPC matcher', model_id: 'stack/armapc-matcher', status: 'active', model: 'qwen3.5-397b', tools: [] }], has_more: false });
    return json({ error: { message: 'not found' } }, 404);
  });
}

test('labels inside ```json fences are read from the JSON, not from words in the reason', async () => {
  const { parseLabel } = await import('../src/adaption/dataset.js');
  assert.equal(parseLabel('```json\n{\n  "reason": "No es different: mismo MPN.",\n  "label": "same"\n}\n```'), 'same');
});

test('audit corrects the Ryzen pair with its source and leaves identities without evidence pending', () => {
  const ryzen = auditRow(ryzenRow);
  assert.equal(ryzen.originalLabel, 'same');
  assert.equal(ryzen.status, 'corrected');
  assert.equal(ryzen.label, 'uncertain');
  assert.match(ryzen.reason!, /Ryzen 9 9950X/);
  assert.match(ryzen.source!, /amd\.com/);
  assert.equal(auditRow(ramRow).status, 'ok');
  assert.equal(auditRow(noEvidenceRow).status, 'pending');
  assert.equal(auditRow(unlabeledRow).status, 'pending');
});

test('sync finds the dataset by exact name across pages, stores a validated copy and is idempotent', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'adaption-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const rows = [ryzenRow, ramRow, ramRow, noEvidenceRow, unlabeledRow];
  const api = datasetApi(rows, { listing: [{ dataset_id: 'ds-0', name: 'pc_hardware_matching_es_old' }, { dataset_id: 'ds-1', name: 'pc_hardware_matching_es' }] });
  const report = await syncDataset({ client: client(api.impl), datasetName: 'pc_hardware_matching_es', dataDir: dir, model: 'stack/armapc-matcher' });
  assert.equal(report.datasetId, 'ds-1');
  assert.equal(report.name, 'pc_hardware_matching_es');
  assert.equal(report.rowsRead, 5);
  assert.equal(report.rows, 4, 'duplicate rows are stored once');
  assert.equal(report.corrected, 1);
  assert.equal(report.pending, 2);
  assert.equal(report.model.verified, true);
  const first = await readFile(join(dir, 'ds-1', 'rows.jsonl'), 'utf8');
  const again = await syncDataset({ client: client(datasetApi(rows).impl), datasetId: 'ds-1', datasetName: 'pc_hardware_matching_es', dataDir: dir });
  assert.equal(await readFile(join(dir, 'ds-1', 'rows.jsonl'), 'utf8'), first);
  assert.equal(again.rows, 4);
  assert.ok(!(await readFile(join(dir, 'ds-1', 'manifest.json'), 'utf8')).includes(KEY));
});

test('a broken download keeps the last valid copy', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'adaption-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await syncDataset({ client: client(datasetApi([ramRow]).impl), datasetId: 'ds-1', datasetName: 'pc_hardware_matching_es', dataDir: dir });
  const before = await readFile(join(dir, 'ds-1', 'rows.jsonl'), 'utf8');
  await assert.rejects(syncDataset({ client: client(datasetApi([], { download: '{"enhanced_prompt":"a"}\n{roto' }).impl), datasetId: 'ds-1', datasetName: 'pc_hardware_matching_es', dataDir: dir }), /JSONL/);
  assert.equal(await readFile(join(dir, 'ds-1', 'rows.jsonl'), 'utf8'), before);
});

test('several datasets with the exact name are listed for the user to choose', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'adaption-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const api = datasetApi([], { listing: [{ dataset_id: 'ds-1', name: 'pc_hardware_matching_es' }, { dataset_id: 'ds-9', name: 'pc_hardware_matching_es' }] });
  await assert.rejects(syncDataset({ client: client(api.impl), datasetName: 'pc_hardware_matching_es', dataDir: dir }), (e: unknown) => e instanceof AmbiguousDatasetError && e.ids.join() === 'ds-1,ds-9');
});

test('reviewed examples feed inference; evaluation and pending rows are held out', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'adaption-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const many = Array.from({ length: 30 }, (_, i) => ({ ...ramRow, enhanced_prompt: `${ramRow.enhanced_prompt} #${i}` }));
  await syncDataset({ client: client(datasetApi([...many, ryzenRow, noEvidenceRow]).impl), datasetId: 'ds-1', datasetName: 'pc_hardware_matching_es', dataDir: dir });
  const manifest = JSON.parse(await readFile(join(dir, 'ds-1', 'manifest.json'), 'utf8'));
  assert.ok(manifest.evaluationRows > 0, 'some rows are reserved for evaluation');
  const { loadExamples } = await import('../src/adaption/dataset.js');
  const examples = await loadExamples(dir, 'ds-1');
  assert.ok(examples.length > 0);
  assert.ok(examples.every((e) => e.status !== 'pending' && !e.evaluation));
  const fake = fakeFetch(() => json(responseBody('{"label":"same","reason":"ok"}')));
  await new ArmaPCService('demo', new Catalog(createDemoAdapters()), matcher(fake.impl, { examples: async () => examples })).search('16 GB de RAM', 'Machala', []);
  const sent = JSON.stringify(JSON.parse(String(fake.calls[0].init.body)).input);
  assert.match(sent, /KF432C16BBK2/);
  assert.ok(!sent.includes('7950X3D'), 'CPU examples are not sent for a RAM pair');
  await writeFile(join(dir, 'unused'), '');
});
