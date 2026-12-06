import { useMemo } from 'react';
import type { CompareResponse, Offer, Product } from '../types';
import { describeOptions, offerStoreMap, pendingBadges, pendingHint, summarizeComparison, type OptionView } from '../lib/compare';
import { formatUsd, joinList } from '../lib/format';
import { Badge } from './Badge';
import { WarningList } from './Notices';
import { storeName } from '../lib/offers';

type OfferIndex = Map<string, { offer: Offer; product: Product }>;

function shippingFigure(shippingUsd: number | null): string {
  if (shippingUsd === null) return 'Por confirmar';
  if (shippingUsd === 0) return 'Gratis';
  return formatUsd(shippingUsd);
}

function optionTitle(view: OptionView): string {
  if (view.hasUnknownOffer) return 'Opción con ofertas que ya no están en tu búsqueda';
  return view.singleStore ? `Todo en la tienda ${view.stores[0]}` : `Repartido entre las tiendas ${joinList(view.stores)}`;
}

function OptionCard({ view, offers }: { view: OptionView; offers: OfferIndex }) {
  const { option } = view;
  return (
    <li className={`option${view.complete ? '' : ' option--pending'}`}>
      <p className="option__title">
        {optionTitle(view)}
        {!view.complete && pendingBadges(view).map((text) => <Badge key={text} tone="warn">{text}</Badge>)}
      </p>
      <ul className="option__lines" aria-label="Piezas de esta opción">
        {option.offerIds.map((offerId) => {
          const match = offers.get(offerId);
          return (
            <li key={offerId} className="option__line">
              <span>{match ? `${match.product.name}, tienda ${storeName(match.offer.store)}` : `Oferta ${offerId}`}</span>
              <span>{match?.offer.priceUsd != null ? formatUsd(match.offer.priceUsd) : 'Precio por confirmar'}</span>
            </li>
          );
        })}
      </ul>
      <dl className="option__figures">
        <dt>Piezas</dt>
        <dd>{option.subtotalUsd === null ? 'Por confirmar' : formatUsd(option.subtotalUsd)}</dd>
        <dt>Envío</dt>
        <dd>{shippingFigure(option.shippingUsd)}</dd>
        <dt className="is-total">Total</dt>
        <dd className="is-total">{view.complete ? formatUsd(option.totalUsd!) : 'Total pendiente'}</dd>
      </dl>
      {!view.complete && <p className="build-section__hint">{pendingHint(view)}</p>}
    </li>
  );
}

export interface Comparison {
  response: CompareResponse;
  offers: OfferIndex;
  sentence: string;
  complete: OptionView[];
  pending: OptionView[];
}

export function useComparison(response: CompareResponse | null, products: Product[]): Comparison | null {
  return useMemo(() => {
    if (!response) return null;
    const offers: OfferIndex = new Map(products.flatMap((product) => product.offers.map((offer) => [offer.id, { offer, product }] as const)));
    const views = describeOptions(response, offerStoreMap(products));
    return { response, offers, sentence: summarizeComparison(views).sentence, complete: views.filter((v) => v.complete), pending: views.filter((v) => !v.complete) };
  }, [response, products]);
}

/** Options and notes. The summary sentence lives in BuildPanel's always-mounted live region. */
export function ComparisonView({ comparison }: { comparison: Comparison }) {
  const { response, offers, complete, pending } = comparison;
  return (
    <div className="comparison">
      <WarningList warnings={response.warnings} />
      {complete.length > 0 && (
        <section className="build-section" aria-label="Opciones con total confirmado">
          <h3>Con total confirmado, de menor a mayor</h3>
          <ul className="option-list">{complete.map((v) => <OptionCard key={v.option.offerIds.join()} view={v} offers={offers} />)}</ul>
        </section>
      )}
      {pending.length > 0 && (
        <section className="build-section" aria-label="Opciones con datos pendientes">
          <h3>Con datos pendientes</h3>
          <p className="build-section__hint">Falta el envío, el stock o el precio de alguna tienda, así que no tienen total ni orden por precio.</p>
          <ul className="option-list">{pending.map((v) => <OptionCard key={v.option.offerIds.join()} view={v} offers={offers} />)}</ul>
        </section>
      )}
      {response.pricingScope && <p className="comparison__scope">{response.pricingScope}</p>}
    </div>
  );
}
