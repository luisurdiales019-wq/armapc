import { describe, expect, it } from 'vitest';
import { cheapestOffer, compatibilityLabel, isSimulated, offerTotal, safeStoreUrl, shippingLabel, stockLabel, storeCount } from './offers';
import { gpu, kit2x16, liveOffer } from '../test/fixtures';

describe('shippingLabel', () => {
  it('never shows unknown shipping as free', () => {
    expect(shippingLabel(liveOffer({ shippingUsd: null }))).toEqual({ text: 'Envío por confirmar', tone: 'warn' });
    expect(shippingLabel(liveOffer({ shippingUsd: 0 }))).toEqual({ text: 'Envío gratis', tone: 'ok' });
    expect(shippingLabel(liveOffer({ shippingUsd: 12 })).text).toMatch(/^Envío \$/);
  });
});

describe('stockLabel', () => {
  it('labels sold out and unknown stock', () => {
    expect(stockLabel(liveOffer({ inStock: false }))).toEqual({ text: 'Agotado', tone: 'bad' });
    expect(stockLabel(liveOffer({ inStock: null }))).toEqual({ text: 'Stock sin confirmar', tone: 'warn' });
    expect(stockLabel(liveOffer({ inStock: true }))).toEqual({ text: 'En stock', tone: 'ok' });
  });
});

describe('offerTotal', () => {
  it('only totals when every component is known', () => {
    expect(offerTotal(liveOffer({ priceUsd: 60, shippingUsd: 10 }))).toBe(70);
    expect(offerTotal(liveOffer({ priceUsd: 60, shippingUsd: 0 }))).toBe(60);
    expect(offerTotal(liveOffer({ priceUsd: 60, shippingUsd: null }))).toBeNull();
    expect(offerTotal(liveOffer({ priceUsd: null, shippingUsd: 10 }))).toBeNull();
    expect(offerTotal(liveOffer({ priceUsd: 0.1, shippingUsd: 0.2 }))).toBe(0.3);
  });
});

describe('cheapestOffer and storeCount', () => {
  it('ignores sold-out offers when picking the lowest price', () => {
    expect(cheapestOffer(gpu)?.priceUsd).toBe(290);
    expect(cheapestOffer(kit2x16)?.store).toBe('B');
  });
  it('returns null when no offer has a usable price', () => {
    expect(cheapestOffer({ ...gpu, offers: [liveOffer({ priceUsd: null })] })).toBeNull();
  });
  it('counts distinct stores', () => {
    expect(storeCount(gpu)).toBe(3);
    expect(storeCount(kit2x16)).toBe(2);
  });
});

describe('safeStoreUrl', () => {
  it('accepts only http and https links of real offers', () => {
    expect(safeStoreUrl(liveOffer({ url: 'https://tienda.ec/p' }))).toBe('https://tienda.ec/p');
    expect(safeStoreUrl(liveOffer({ url: 'http://tienda.ec/p' }))).toBe('http://tienda.ec/p');
    expect(safeStoreUrl(liveOffer({ url: 'javascript:alert(1)' }))).toBeNull();
    expect(safeStoreUrl(liveOffer({ url: 'ftp://tienda.ec/p' }))).toBeNull();
    expect(safeStoreUrl(liveOffer({ url: '' }))).toBeNull();
    expect(safeStoreUrl(liveOffer({ url: null }))).toBeNull();
    expect(safeStoreUrl(liveOffer({ url: '/relative' }))).toBeNull();
  });
  it('never links simulated offers', () => {
    expect(safeStoreUrl(kit2x16.offers[0])).toBeNull();
    expect(safeStoreUrl(liveOffer({ simulated: true }))).toBeNull();
  });
});

describe('isSimulated', () => {
  it('depends on the response mode and the offer flag', () => {
    expect(isSimulated(liveOffer(), 'live')).toBe(false);
    expect(isSimulated(liveOffer(), 'demo')).toBe(true);
    expect(isSimulated(liveOffer({ simulated: true }), 'live')).toBe(true);
  });
});

describe('compatibilityLabel', () => {
  it('uses visible text for every state', () => {
    expect(compatibilityLabel('compatible')).toEqual({ text: 'Compatible', tone: 'ok' });
    expect(compatibilityLabel('incompatible')).toEqual({ text: 'Incompatible', tone: 'bad' });
    expect(compatibilityLabel('unknown')).toEqual({ text: 'Sin verificar', tone: 'unknown' });
  });
});
