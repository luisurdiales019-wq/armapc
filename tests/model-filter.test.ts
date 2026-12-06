import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIntent } from '../src/intent.js';
import { Catalog } from '../src/catalog.js';
import { ArmaPCService } from '../src/service.js';
import { RemoteMatcher } from '../src/adaption/matcher.js';
import { demoListings } from '../src/adapters/demo.js';
import { titleAttributes } from '../src/adapters/titles.js';
import type { Listing } from '../src/domain.js';

test('intent names the CPU or GPU model asked for', () => {
  assert.equal(parseIntent('busco procesador Ryzen 5 8500G', 'Machala').model, 'Ryzen 5 8500G');
  assert.equal(parseIntent('Core Ultra 5 225F', 'Machala').model, 'Core Ultra 5 225F');
  assert.equal(parseIntent('necesito un intel core i5-14400', 'Machala').model, 'Core i5-14400');
  assert.equal(parseIntent('tarjeta de video RTX 5060 Ti 16GB', 'Machala').model, 'RTX 5060 TI');
  assert.equal(parseIntent('rtx5060', 'Machala').model, 'RTX 5060');
  assert.equal(parseIntent('32 GB de RAM DDR4', 'Machala').model, null);
  assert.equal(parseIntent('procesador ryzen', 'Machala').model, null);
});

const item = (id: string, name: string, category: 'cpu' | 'gpu'): Listing =>
  ({ ...demoListings()[0], id, store: 'S', name, manufacturer: null, mpn: null, category, attributes: titleAttributes(name, category), simulated: false });
const service = (listings: Listing[]) => new ArmaPCService('live',
  new Catalog([{ id: 'S', catalog: async () => listings, shippingCents: async () => null }]),
  new RemoteMatcher({ client: null, model: null, examples: async () => [], maxCallsPerSearch: 0, log: () => {} }));

test('search keeps only the CPU model asked for', async () => {
  const s = service([item('S-1', 'Procesador AMD Ryzen 5 8500G AM5', 'cpu'), item('S-2', 'Procesador AMD Ryzen 7 8700G AM5', 'cpu'), item('S-3', 'Procesador Intel Celeron G5905', 'cpu')]);
  assert.deepEqual((await s.search('procesador Ryzen 5 8500G', 'Machala', [])).products.map(p => p.name), ['Procesador AMD Ryzen 5 8500G AM5']);
  assert.equal((await s.search('procesador', 'Machala', [])).products.length, 3);
});

test('search keeps only the GPU chipset asked for, Ti apart', async () => {
  const s = service([item('S-1', 'Tarjeta de Video MSI GeForce RTX™ 5060 8GB GDDR7', 'gpu'), item('S-2', 'Tarjeta de Video ASUS Prime GeForce RTX 5060 Ti OC 16GB', 'gpu'), item('S-3', 'Tarjeta de Video Asus RTX5060 8GB', 'gpu')]);
  assert.deepEqual((await s.search('RTX 5060', 'Machala', [])).products.map(p => p.offers[0].id).sort(), ['S-1', 'S-3']);
  assert.deepEqual((await s.search('rtx 5060 ti', 'Machala', [])).products.map(p => p.offers[0].id), ['S-2']);
});

test('intent names the CPU family when no exact model is given', () => {
  assert.equal(parseIntent('ryzen 5', 'Machala').family, 'Ryzen 5');
  assert.equal(parseIntent('busco un procesador Ryzen 7', 'Machala').family, 'Ryzen 7');
  assert.equal(parseIntent('intel core i5', 'Machala').family, 'Core i5');
  assert.equal(parseIntent('core ultra 7', 'Machala').family, 'Core Ultra 7');
  assert.equal(parseIntent('Ryzen 5 8500G', 'Machala').family, null);
  assert.equal(parseIntent('procesador', 'Machala').family, null);
});

test('search keeps only the CPU family asked for', async () => {
  const s = service([
    item('S-1', 'Procesador AMD Ryzen 5 8500G AM5', 'cpu'), item('S-2', 'Procesador AMD Ryzen 3 3200G', 'cpu'),
    item('S-3', 'Procesador Intel Celeron G5905', 'cpu'), item('S-4', 'Procesador AMD Ryzen 5 5600GE', 'cpu'),
    item('S-5', 'Procesador Intel Core i5-14400', 'cpu'), item('S-6', 'Procesador Intel Core Ultra 5 225', 'cpu'),
  ]);
  assert.deepEqual((await s.search('ryzen 5', 'Machala', [])).products.map(p => p.offers[0].id).sort(), ['S-1', 'S-4']);
  assert.deepEqual((await s.search('core i5', 'Machala', [])).products.map(p => p.offers[0].id), ['S-5']);
  assert.deepEqual((await s.search('core ultra 5', 'Machala', [])).products.map(p => p.offers[0].id), ['S-6']);
});
