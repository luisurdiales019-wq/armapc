import { useId } from 'react';
import type { Offer, ResponseMode } from '../types';
import { formatDate, formatUsd } from '../lib/format';
import { isSimulated, offerTotal, safeStoreUrl, shippingLabel, stockLabel, storeName } from '../lib/offers';
import { Badge } from './Badge';

const byPrice = (a: Offer, b: Offer) => (a.priceUsd ?? Infinity) - (b.priceUsd ?? Infinity);

function OfferItem({ offer, mode }: { offer: Offer; mode: ResponseMode }) {
  const id = useId();
  const stock = stockLabel(offer);
  const shipping = shippingLabel(offer);
  const total = offerTotal(offer);
  const simulated = isSimulated(offer, mode);
  const url = simulated ? null : safeStoreUrl(offer);
  const checked = formatDate(offer.checkedAt);

  return (
    <li className={`offer${offer.inStock === false ? ' offer--soldout' : ''}`} aria-labelledby={`${id}-store`}>
      <div className="offer__top">
        <span id={`${id}-store`} className="offer__store">Tienda {storeName(offer.store)}</span>
        <span className="offer__price">{offer.priceUsd === null ? 'Precio por confirmar' : formatUsd(offer.priceUsd)}</span>
      </div>
      <div className="offer__badges">
        <Badge tone={stock.tone}>{stock.text}</Badge>
        <Badge tone={shipping.tone}>{shipping.text}</Badge>
        {simulated && <Badge tone="sim">Precio simulado</Badge>}
      </div>
      <p className="offer__facts">
        {offer.inStock === false ? 'Total con envío: no disponible (agotado)' : total === null ? 'Total con envío: pendiente' : `Total con envío: ${formatUsd(total)}`}
      </p>
      {checked && <p className="offer__facts">Consultado el {checked} (hora de Ecuador)</p>}
      {url ? (
        <a className="offer__link" href={url} target="_blank" rel="noopener noreferrer">
          Ver en la tienda {storeName(offer.store)}
          <span className="visually-hidden"> (se abre en otra pestaña)</span>
        </a>
      ) : (
        <p className="offer__facts">
          {simulated ? 'Oferta de demostración: sin enlace de compra.' : 'La tienda no publicó un enlace válido para esta oferta.'}
        </p>
      )}
    </li>
  );
}

export function OfferList({ id, offers, mode }: { id: string; offers: Offer[]; mode: ResponseMode }) {
  return (
    <div id={id}>
      <p className="field__hint">El envío de cada oferta es para esa pieza sola. El total de un pedido con varias piezas sale de «Comparar dónde comprar».</p>
      <ul className="offers" aria-label="Ofertas">
        {[...offers].sort(byPrice).map((offer) => <OfferItem key={offer.id} offer={offer} mode={mode} />)}
      </ul>
    </div>
  );
}
