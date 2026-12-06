import type { CompareOption, CompareResponse, Product } from '../types';
import { formatUsd, fromCents, joinList, toCents } from './format';
import { storeName } from './offers';

export interface OptionView {
  option: CompareOption;
  stores: string[];
  singleStore: boolean;
  /** Price, stock and shipping confirmed: only then a total exists. */
  complete: boolean;
  /** Some offer is not in the build (catalog refreshed): it can't be described or recommended. */
  hasUnknownOffer: boolean;
}

export interface ComparisonSummary {
  bestSingle: OptionView | null;
  bestMulti: OptionView | null;
  tiedSingleStores: string[];
  differenceUsd: number | null;
  sentence: string;
}

export function offerStoreMap(products: Product[]): Map<string, string> {
  return new Map(products.flatMap((p) => p.offers.map((o) => [o.id, storeName(o.store)] as const)));
}

export function describeOptions(response: CompareResponse, offerStore: Map<string, string>): OptionView[] {
  const views = [...response.options, ...response.pendingOptions].map((option) => {
    const known = option.offerIds.map((id) => offerStore.get(id)).filter((s): s is string => s !== undefined);
    const hasUnknownOffer = known.length < option.offerIds.length;
    const stores = [...new Set(known)].sort();
    const complete = option.shippingComplete && option.stockComplete !== false && option.totalUsd !== null && option.subtotalUsd !== null && option.shippingUsd !== null;
    return { option, stores, singleStore: !hasUnknownOffer && stores.length === 1, complete, hasUnknownOffer };
  });
  // Complete options by total (stable, so server tie order is kept); pending ones keep their order.
  const byTotal = (a: OptionView, b: OptionView) => toCents(a.option.totalUsd!) - toCents(b.option.totalUsd!);
  return [...views.filter((v) => v.complete).sort(byTotal), ...views.filter((v) => !v.complete)];
}

/** One table for both the badge and the sentence that explain a pending option. */
const PENDING_REASONS: Record<string, { badge: string; noun: string }> = {
  shipping: { badge: 'Envío por confirmar', noun: 'el envío' },
  stock: { badge: 'Stock sin confirmar', noun: 'el stock' },
  price: { badge: 'Precio por confirmar', noun: 'el precio' },
};
const UNKNOWN_REASON = { badge: 'Dato por confirmar', noun: 'un dato' };
const reasonInfo = (r: string) => PENDING_REASONS[r] ?? UNKNOWN_REASON;

export function pendingReasons(view: OptionView): string[] {
  const { option } = view;
  if (option.pendingReasons?.length) return option.pendingReasons;
  const reasons: string[] = [];
  if (!option.shippingComplete) reasons.push('shipping');
  if (option.stockComplete === false) reasons.push('stock');
  if (option.subtotalUsd === null) reasons.push('price');
  return reasons;
}

export function pendingHint(view: OptionView): string {
  const missing = [...new Set(pendingReasons(view).map((r) => reasonInfo(r).noun))];
  const confirm = `Falta que la tienda confirme ${joinList(missing)}.`;
  return view.option.subtotalUsd === null ? confirm : `Pagarías al menos ${formatUsd(view.option.subtotalUsd)} en piezas. ${confirm}`;
}

export const pendingBadges = (view: OptionView): string[] => [...new Set(pendingReasons(view).map((r) => reasonInfo(r).badge))];

const breakdown = (o: CompareOption) => `${formatUsd(o.totalUsd!)} (${formatUsd(o.subtotalUsd!)} en piezas + ${formatUsd(o.shippingUsd!)} de envío)`;

function savingsSentence(diffCents: number): string {
  if (diffCents > 0) return `Comprar todo en una sola tienda ahorra ${formatUsd(fromCents(diffCents))}.`;
  if (diffCents < 0) return `Repartir el pedido ahorra ${formatUsd(fromCents(-diffCents))}.`;
  return 'Las dos formas cuestan lo mismo.';
}

const cheapest = (views: OptionView[]) => views.reduce<OptionView | null>((best, v) => (!best || toCents(v.option.totalUsd!) < toCents(best.option.totalUsd!) ? v : best), null);

export function summarizeComparison(views: OptionView[]): ComparisonSummary {
  const complete = views.filter((v) => v.complete && !v.hasUnknownOffer);
  const bestSingle = cheapest(complete.filter((v) => v.singleStore));
  const bestMulti = cheapest(complete.filter((v) => !v.singleStore));
  const tiedSingleStores = bestSingle
    ? [...new Set(complete.filter((v) => v.singleStore && toCents(v.option.totalUsd!) === toCents(bestSingle.option.totalUsd!)).map((v) => v.stores[0]))].sort()
    : [];

  if (!bestSingle && !bestMulti) {
    return { bestSingle, bestMulti, tiedSingleStores, differenceUsd: null, sentence: views.length
      ? 'Ninguna opción tiene precio, stock y envío confirmados. Abajo tienes los subtotales.'
      : 'No hay ninguna combinación disponible con todas tus piezas.' };
  }
  if (bestSingle && !bestMulti) {
    return { bestSingle, bestMulti, tiedSingleStores, differenceUsd: null, sentence: `La opción más baja con envío confirmado es comprar en la tienda ${bestSingle.stores[0]}: ${breakdown(bestSingle.option)}.` };
  }
  if (!bestSingle && bestMulti) {
    return { bestSingle, bestMulti, tiedSingleStores, differenceUsd: null, sentence: `Ninguna tienda tiene todas las piezas con envío confirmado. La opción más baja reparte el pedido entre las tiendas ${joinList(bestMulti.stores)}: ${breakdown(bestMulti.option)}.` };
  }

  const single = bestSingle!;
  const multi = bestMulti!;
  const diffCents = toCents(multi.option.totalUsd!) - toCents(single.option.totalUsd!);
  const others = tiedSingleStores.filter((s) => s !== single.stores[0]);
  const parts = [
    `Comprar todo en la tienda ${single.stores[0]} cuesta ${breakdown(single.option)}${others.length ? `; en la tienda ${joinList(others)} cuesta lo mismo` : ''}.`,
    `Repartir entre las tiendas ${joinList(multi.stores)} cuesta ${breakdown(multi.option)}.`,
    savingsSentence(diffCents),
  ];
  return { bestSingle, bestMulti, tiedSingleStores, differenceUsd: fromCents(diffCents), sentence: parts.join(' ') };
}
