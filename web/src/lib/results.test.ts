import { describe, expect, it } from 'vitest';
import { offerLadder, productImage, savingsUsd, sharedShippingLabel, storeName } from './offers';
import { sortProducts, visibleProducts } from './results';
import { kit2x16, liveOffer } from '../test/fixtures';
import type { Product } from '../types';

const product = (id: string, offers: Product['offers']): Product => ({ ...kit2x16, id, offers });
const cpu = product('p-8500g', [
  liveOffer({ id: 'cg', store: 'compugamer', priceUsd: 179.99, imageUrl: 'https://www.compugamer.com.ec/img/8500g.webp' }),
  liveOffer({ id: 'ct', store: 'computron', priceUsd: 244.03 }),
  liveOffer({ id: 'tb', store: 'tecnobytes', priceUsd: 175, imageUrl: 'https://tecnobytesec.com/img/8500g.png' }),
]);

describe('storeName', () => {
  it('shows known stores by their commercial name and leaves others as they are', () => {
    expect(storeName('compugamer')).toBe('Compugamer');
    expect(storeName('tecnobytes')).toBe('Tecnobytes');
    expect(storeName('novicompu')).toBe('Novicompu');
    expect(storeName('A')).toBe('A');
  });
});

describe('offerLadder', () => {
  it('orders priced, available offers from cheapest to most expensive and scales each trace', () => {
    const rows = offerLadder(cpu);
    expect(rows.map((r) => r.offer.id)).toEqual(['tb', 'cg', 'ct']);
    expect(rows.map((r) => r.best)).toEqual([true, false, false]);
    expect(rows[2].widthPct).toBe(100);
    expect(rows[0].widthPct).toBeCloseTo(71.7, 1);
  });
  it('leaves out sold-out offers and offers without a price', () => {
    const p = product('x', [liveOffer({ id: 'a', priceUsd: 50 }), liveOffer({ id: 'b', priceUsd: 40, inStock: false }), liveOffer({ id: 'c', priceUsd: null })]);
    expect(offerLadder(p).map((r) => r.offer.id)).toEqual(['a']);
  });
});

describe('savingsUsd', () => {
  it('is the gap between the most expensive and the cheapest available offer, in cents', () => {
    expect(savingsUsd(cpu)).toBe(69.03);
    expect(savingsUsd(product('one', [liveOffer({ priceUsd: 10 })]))).toBeNull();
    expect(savingsUsd(product('same', [liveOffer({ id: 'a', priceUsd: 10 }), liveOffer({ id: 'b', priceUsd: 10 })]))).toBeNull();
  });
});

describe('productImage', () => {
  it('uses the photo of the cheapest offer that has one, http(s) only', () => {
    expect(productImage(cpu)).toBe('https://tecnobytesec.com/img/8500g.png');
    expect(productImage(product('bad', [liveOffer({ imageUrl: 'javascript:alert(1)' })]))).toBeNull();
    expect(productImage(product('none', [liveOffer()]))).toBeNull();
  });
  it('never shows a photo for simulated offers', () => {
    expect(productImage(product('sim', [liveOffer({ simulated: true, imageUrl: 'https://example.com/x.png' })]))).toBeNull();
  });
});

describe('sharedShippingLabel', () => {
  it('says once that shipping is unknown when no offer has a quote', () => {
    expect(sharedShippingLabel(cpu)).toEqual({ text: 'Envío por confirmar', tone: 'warn' });
    expect(sharedShippingLabel(product('q', [liveOffer({ shippingUsd: 0 }), liveOffer({ id: 'b', shippingUsd: null })]))).toBeNull();
  });
});

describe('sortProducts and visibleProducts', () => {
  const cheap = product('cheap', [liveOffer({ priceUsd: 20 })]);
  const wide = product('wide', [liveOffer({ id: 'a', priceUsd: 30 }), liveOffer({ id: 'b', store: 'computron', priceUsd: 31 })]);
  const soldOut = product('sold', [liveOffer({ priceUsd: 5, inStock: false })]);
  it('keeps the API order for relevance, sorts by cheapest offer or by store count', () => {
    expect(sortProducts([wide, cheap, soldOut], 'relevance').map((p) => p.id)).toEqual(['wide', 'cheap', 'sold']);
    expect(sortProducts([wide, soldOut, cheap], 'price').map((p) => p.id)).toEqual(['cheap', 'wide', 'sold']);
    expect(sortProducts([cheap, wide], 'stores').map((p) => p.id)).toEqual(['wide', 'cheap']);
  });
  it('hides products sold out everywhere only when asked', () => {
    expect(visibleProducts([cheap, soldOut], 'relevance', false).map((p) => p.id)).toEqual(['cheap', 'sold']);
    expect(visibleProducts([cheap, soldOut], 'relevance', true).map((p) => p.id)).toEqual(['cheap']);
  });
});
