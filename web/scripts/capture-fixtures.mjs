// Captures real responses from the Codex backend (MODE=demo) as fixtures for mock mode.
// Usage: start the backend (npm run dev at the repository root), then `npm run capture`.
import { readFile, writeFile } from 'node:fs/promises';

const base = process.env.ARMAPC_BACKEND_URL ?? 'http://127.0.0.1:3001';
const out = new URL('../src/api/fixtures/', import.meta.url);
const machalaQuery = 'Vivo en Machala, tengo una B760M DDR4 y busco 32 GB de RAM';

async function post(path, body) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

const health = await (await fetch(base + '/health')).json();
if (health.mode !== 'demo') throw new Error('The backend must run with MODE=demo to capture fixtures.');

const search = {
  machala: await post('/api/search', { query: machalaQuery, city: 'Machala', ownedParts: [{ category: 'motherboard', description: 'B760M DDR4' }] }),
  incompleteBoard: await post('/api/search', { query: '32 GB de RAM', city: 'Machala', ownedParts: [{ category: 'motherboard', description: 'B760M' }] }),
  noBoard: await post('/api/search', { query: '32 GB de RAM', city: 'Machala', ownedParts: [] }),
  gpu: await post('/api/search', { query: 'GPU', city: 'Machala', ownedParts: [] }),
  // The demo backend has no shipping rate outside Machala: Quito stands for any other city.
  otherCity: await post('/api/search', { query: '32 GB de RAM', city: 'Quito', ownedParts: [] }),
  gpuOtherCity: await post('/api/search', { query: 'GPU', city: 'Quito', ownedParts: [] }),
  empty: await post('/api/search', { query: '64 GB de RAM', city: 'Machala', ownedParts: [] }),
};

const ids = [...search.machala.products.map((p) => p.id), search.gpu.products[0].id];
const compare = {};
for (let mask = 1; mask < 1 << ids.length; mask++) {
  const subset = ids.filter((_, i) => mask & (1 << i)).sort();
  compare[`machala|${subset.join('+')}`] = await post('/api/compare', { productIds: subset, city: 'Machala' });
  compare[`otra|${subset.join('+')}`] = await post('/api/compare', { productIds: subset, city: 'Quito' });
}
compare.unknownShipping = JSON.parse(await readFile(new URL('../../examples/compare.unknown-shipping.response.json', import.meta.url), 'utf8'));

await writeFile(new URL('search.json', out), JSON.stringify(search, null, 2) + '\n');
await writeFile(new URL('compare.json', out), JSON.stringify(compare, null, 2) + '\n');
console.log(`Captured ${Object.keys(search).length} searches and ${Object.keys(compare).length} comparisons from ${base}.`);
