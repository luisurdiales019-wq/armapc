import type { Product } from '../types';
import { formatUsd } from '../lib/format';
import { offerLadder, storeName } from '../lib/offers';
import { Badge } from './Badge';

/**
 * Store prices drawn as circuit traces, cheapest first: the cheapest one ends on a gold contact pad.
 * Each trace is as long as its price relative to the dearest offer, so the gap reads at a glance.
 */
export function OfferLadder({ product }: { product: Product }) {
  const rows = offerLadder(product);
  if (!rows.length) return null;
  return (
    <ol className="ladder" aria-label="Precio por tienda, del más barato al más caro">
      {rows.map(({ offer, widthPct, best }) => (
        <li key={offer.id} className={`ladder__row${best ? ' ladder__row--best' : ''}`}>
          <span className="ladder__store">{storeName(offer.store)}</span>
          <span className="ladder__trace" aria-hidden="true"><span style={{ width: `${widthPct}%` }} /></span>
          <span className="ladder__price">{formatUsd(offer.priceUsd!)}</span>
          {best && <span className="ladder__note"><Badge tone="best">Más barato</Badge></span>}
        </li>
      ))}
    </ol>
  );
}
