import { describe, expect, it } from 'vitest';
import { availability, isCheckedWithCurrentParts, buildReducer, canCompare, compareProductIds, emptyBuild, MAX_COMPARE, partsSubtotal, priceSummary } from './build';
import { gpu, kit2x16, single1x32 } from '../test/fixtures';
import type { Product } from '../types';

const board = { category: 'motherboard', description: 'B760M DDR4' };

describe('buildReducer', () => {
  it('does not add the same product twice', () => {
    let s = buildReducer(emptyBuild, { type: 'addProduct', product: kit2x16 });
    s = buildReducer(s, { type: 'addProduct', product: kit2x16 });
    expect(s.toBuy).toHaveLength(1);
  });
  it('removes products and owned parts', () => {
    let s = buildReducer(emptyBuild, { type: 'addProduct', product: kit2x16 });
    s = buildReducer(s, { type: 'addOwned', part: board });
    s = buildReducer(s, { type: 'removeProduct', id: kit2x16.id });
    s = buildReducer(s, { type: 'removeOwned', index: 0 });
    expect(s).toEqual(emptyBuild);
  });
  it('replaces owned parts when an example is chosen', () => {
    let s = buildReducer(emptyBuild, { type: 'addOwned', part: { category: 'cpu', description: 'i5-12400' } });
    s = buildReducer(s, { type: 'setOwned', parts: [board] });
    expect(s.owned).toEqual([board]);
  });
  it('ignores blank owned parts', () => {
    expect(buildReducer(emptyBuild, { type: 'addOwned', part: { category: 'motherboard', description: '   ' } }).owned).toHaveLength(0);
  });
});

describe('refreshProducts', () => {
  it('replaces build items with the latest copy from a new search', () => {
    let s = buildReducer(emptyBuild, { type: 'addProduct', product: { ...kit2x16, compatibility: 'unknown' } });
    s = buildReducer(s, { type: 'refreshProducts', products: [kit2x16, gpu] });
    expect(s.toBuy).toHaveLength(1);
    expect(s.toBuy[0].compatibility).toBe('compatible');
  });
});

describe('availability', () => {
  it('tells sold out apart from unknown price', () => {
    expect(availability(kit2x16)).toBe('available');
    expect(availability({ ...gpu, offers: gpu.offers.filter((o) => o.inStock === false) })).toBe('soldOut');
    expect(availability({ ...gpu, offers: [{ ...gpu.offers[0], priceUsd: null }] })).toBe('noPrice');
    expect(availability({ ...gpu, offers: [] })).toBe('noPrice');
  });
});

describe('compareProductIds', () => {
  it('sends only the parts to buy, never owned parts', () => {
    let s = buildReducer(emptyBuild, { type: 'addOwned', part: board });
    s = buildReducer(s, { type: 'addProduct', product: kit2x16 });
    s = buildReducer(s, { type: 'addProduct', product: gpu });
    expect(compareProductIds(s)).toEqual([kit2x16.id, gpu.id]);
  });
});

describe('partsSubtotal', () => {
  it('adds the lowest available price of each part to buy, excluding owned parts', () => {
    let s = buildReducer(emptyBuild, { type: 'addProduct', product: kit2x16 });
    s = buildReducer(s, { type: 'addProduct', product: gpu });
    expect(partsSubtotal(s)).toEqual({ knownUsd: 350, missing: 0 });
    expect(partsSubtotal(buildReducer(s, { type: 'addOwned', part: board }))).toEqual({ knownUsd: 350, missing: 0 });
  });
  it('keeps the known amount and counts the parts without a price', () => {
    const noPrice: Product = { ...single1x32, id: 'x', offers: [{ ...single1x32.offers[0], priceUsd: null }] };
    const s = buildReducer(buildReducer(emptyBuild, { type: 'addProduct', product: noPrice }), { type: 'addProduct', product: kit2x16 });
    expect(partsSubtotal(s)).toEqual({ knownUsd: 60, missing: 1 });
    expect(partsSubtotal(buildReducer(emptyBuild, { type: 'addProduct', product: noPrice }))).toEqual({ knownUsd: null, missing: 1 });
    expect(partsSubtotal(emptyBuild)).toEqual({ knownUsd: null, missing: 0 });
  });
});

describe('canCompare with sold-out parts', () => {
  it('explains that a part sold out everywhere blocks the comparison', () => {
    const soldOut = { ...gpu, offers: gpu.offers.filter((o) => o.inStock === false) };
    const s = buildReducer(buildReducer(emptyBuild, { type: 'addProduct', product: kit2x16 }), { type: 'addProduct', product: soldOut });
    expect(canCompare(s)).toEqual({ ok: false, reason: `${gpu.name} está agotada en todas las tiendas. Quítala para comparar.` });
  });
});

describe('owned-part context', () => {
  it('records which owned parts each product was checked against', () => {
    const owned = [board];
    let s = buildReducer(emptyBuild, { type: 'setOwned', parts: owned });
    s = buildReducer(s, { type: 'addProduct', product: kit2x16, checkedWith: owned });
    expect(isCheckedWithCurrentParts(s, kit2x16.id)).toBe(true);
    s = buildReducer(s, { type: 'setOwned', parts: [{ category: 'motherboard', description: 'B760M DDR5' }] });
    expect(isCheckedWithCurrentParts(s, kit2x16.id)).toBe(false);
    s = buildReducer(s, { type: 'refreshProducts', products: [kit2x16], checkedWith: s.owned });
    expect(isCheckedWithCurrentParts(s, kit2x16.id)).toBe(true);
  });
});

describe('canCompare', () => {
  it('needs at least one part to buy', () => {
    expect(canCompare(buildReducer(emptyBuild, { type: 'addOwned', part: board }))).toEqual({ ok: false, reason: 'Añade al menos una pieza por comprar.' });
  });
  it(`allows up to ${MAX_COMPARE} parts`, () => {
    let s = emptyBuild;
    for (let i = 0; i < 6; i++) s = buildReducer(s, { type: 'addProduct', product: { ...kit2x16, id: `p${i}` } });
    expect(canCompare(s)).toEqual({ ok: false, reason: 'Puedes comparar hasta 5 piezas a la vez.' });
    expect(canCompare(buildReducer(s, { type: 'removeProduct', id: 'p0' }))).toEqual({ ok: true });
  });
});

describe('priceSummary', () => {
  it('describes the lowest price, a sold-out part or a missing price', () => {
    expect(priceSummary(kit2x16).replace(/\s/g, ' ')).toMatch(/^Desde \$ ?60,00$/);
    expect(priceSummary({ ...gpu, offers: gpu.offers.filter((o) => o.inStock === false) })).toBe('Agotado en todas las tiendas');
    expect(priceSummary({ ...gpu, offers: [] })).toBe('Sin precio disponible');
  });
});
