import { describe, expect, it } from 'vitest';
import { describeOptions, offerStoreMap, pendingBadges, pendingHint, summarizeComparison } from './compare';
import { comparisons, compareKey, gpu, kit2x16 } from '../test/fixtures';

const plain = (s: string) => s.replace(/\s/g, ' ');
const stores = offerStoreMap([kit2x16, gpu]);

describe('describeOptions', () => {
  it('lists purchasable options first, then pending ones', () => {
    const views = describeOptions(comparisons[compareKey('machala', [kit2x16.id, gpu.id])], stores);
    expect(views.map((v) => v.complete)).toEqual([true, true, true, true, false, false]);
    expect(views[0].stores).toEqual(['A']);
    expect(views[0].singleStore).toBe(true);
    expect(views[2].stores).toEqual(['A', 'B']);
    expect(views[2].singleStore).toBe(false);
  });
  it('marks options with unknown shipping as incomplete', () => {
    const views = describeOptions(comparisons.unknownShipping, stores);
    const pending = views.filter((v) => !v.complete);
    expect(pending.length).toBeGreaterThan(0);
    for (const v of pending) expect(v.option.totalUsd).toBeNull();
  });
});

describe('unknown offers and ordering', () => {
  const base = comparisons[compareKey('machala', [kit2x16.id, gpu.id])];
  it('never treats offers missing from the build as one store', () => {
    const views = describeOptions({ ...base, options: [{ ...base.options[0], offerIds: ['x1', 'x2'] }], pendingOptions: [] }, stores);
    expect(views[0].singleStore).toBe(false);
    expect(views[0].hasUnknownOffer).toBe(true);
    expect(summarizeComparison(views).bestSingle).toBeNull();
    expect(summarizeComparison(views).bestMulti).toBeNull();
  });
  it('orders complete options by total even if the server does not', () => {
    const views = describeOptions({ ...base, options: [...base.options].reverse() }, stores);
    const totals = views.filter((v) => v.complete).map((v) => v.option.totalUsd);
    expect(totals).toEqual([377, 377, 382, 394]);
  });
});

describe('pendingHint', () => {
  it('names what is actually missing', () => {
    const [view] = describeOptions({ mode: 'demo', options: [], warnings: [], pendingOptions: [{ offerIds: [kit2x16.offers[0].id], subtotalUsd: 65, shippingUsd: 12, totalUsd: null, shippingComplete: true, stockComplete: false, pendingReasons: ['stock'] }] }, stores);
    expect(pendingHint(view)).toMatch(/stock/);
    expect(pendingHint(view)).not.toMatch(/envío/);
    const shipping = describeOptions(comparisons.unknownShipping, stores).find((v) => !v.complete && v.option.pendingReasons?.join() === 'shipping')!;
    expect(pendingHint(shipping)).toMatch(/envío/);
  });
});

describe('summarizeComparison', () => {
  it('explains one store versus several with the response figures', () => {
    const s = summarizeComparison(describeOptions(comparisons[compareKey('machala', [kit2x16.id, gpu.id])], stores));
    expect(s.bestSingle?.option.totalUsd).toBe(377);
    expect(s.bestMulti?.option.totalUsd).toBe(382);
    expect(s.differenceUsd).toBe(5);
    expect(s.tiedSingleStores).toEqual(['A', 'B']);
    const text = plain(s.sentence);
    expect(text).toContain('377,00');
    expect(text).toContain('382,00');
    expect(text).toMatch(/Comprar todo en una sola tienda ahorra \$\s?5,00/);
  });
  it('describes a single-product cart without a multi-store option', () => {
    const s = summarizeComparison(describeOptions(comparisons[compareKey('machala', [kit2x16.id])], stores));
    expect(s.bestMulti).toBeNull();
    expect(s.bestSingle?.option.totalUsd).toBe(70);
    expect(plain(s.sentence)).toMatch(/tienda B/);
  });
  it('never invents a total when no option has confirmed shipping', () => {
    const s = summarizeComparison(describeOptions(comparisons[compareKey('otra', [kit2x16.id])], stores));
    expect(s.bestSingle).toBeNull();
    expect(s.differenceUsd).toBeNull();
    expect(s.sentence).toBe('Ninguna opción tiene precio, stock y envío confirmados. Abajo tienes los subtotales.');
  });
});

describe('empty comparison', () => {
  it('says there is no combination instead of pointing at subtotals', () => {
    const s = summarizeComparison(describeOptions({ mode: 'demo', options: [], pendingOptions: [], warnings: [] }, stores));
    expect(s.sentence).toBe('No hay ninguna combinación disponible con todas tus piezas.');
  });
});

describe('pendingBadges', () => {
  it('labels each missing piece of data once', () => {
    const [view] = describeOptions({ mode: 'demo', options: [], warnings: [], pendingOptions: [{ offerIds: [kit2x16.offers[0].id], subtotalUsd: 65, shippingUsd: null, totalUsd: null, shippingComplete: false, stockComplete: false, pendingReasons: ['stock', 'shipping', 'carrier', 'region'] }] }, stores);
    expect(pendingBadges(view)).toEqual(['Stock sin confirmar', 'Envío por confirmar', 'Dato por confirmar']);
  });
});
