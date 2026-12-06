import { memo, useId, useState } from 'react';
import type { Product, ResponseMode } from '../types';
import { categoryLabel, formatUsd, kitFormat, kitNote, plural, specParts } from '../lib/format';
import { compatibilityLabel, isSimulated, productImage, savingsUsd, sharedShippingLabel, storeCount } from '../lib/offers';
import { priceSummary } from '../lib/build';
import { Badge } from './Badge';
import { Dimms } from './Dimms';
import { OfferList } from './OfferList';
import { OfferLadder } from './OfferLadder';

/** AdaptionLabs references run to hundreds of characters: show the start, keep the whole one in the title. */
const shortRef = (id: string): string => (id.length > 24 ? `${id.slice(0, 20)}…` : id);

/** Stand-in for products without a store photo: a chip outline, in the board's colors. */
function PhotoPlaceholder() {
  return (
    <svg className="product__placeholder" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="16" y="16" width="32" height="32" rx="4" />
      <path d="M24 16V8M32 16V8M40 16V8M24 56v-8M32 56v-8M40 56v-8M16 24H8M16 32H8M16 40H8M56 24h-8M56 32h-8M56 40h-8" />
    </svg>
  );
}

function CheckList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <>
      <dt>{title}</dt>
      <dd><ul>{items.map((item) => <li key={item}>{item}</li>)}</ul></dd>
    </>
  );
}

interface Props {
  product: Product;
  mode: ResponseMode;
  inBuild: boolean;
  onAdd(product: Product): void;
  onRemove(id: string): void;
}

export const ProductCard = memo(function ProductCard({ product, mode, inBuild, onAdd, onRemove }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const format = kitFormat(product);
  const note = kitNote(product);
  const specs = specParts(product);
  const image = productImage(product);
  const savings = savingsUsd(product);
  const sharedShipping = sharedShippingLabel(product);
  const stores = storeCount(product);
  const soldOutCount = product.offers.filter((o) => o.inStock === false).length;
  const compat = compatibilityLabel(product.compatibility);
  const checked = product.compatibilityDetails?.checked ?? [];
  const pending = product.compatibilityDetails?.pending ?? [];
  // Unverified: what is missing is the main message, so it stays visible (a test enforces it).
  const showPendingOpen = product.compatibility === 'unknown' && pending.length > 0;
  const simulated = product.offers.some((o) => isSimulated(o, mode));
  const isRam = product.category === 'ram';
  // Offers grouped by AdaptionLabs inference (now or from cache), not by local rules.
  const inferred = product.offers.length > 1 && (product.matching?.source === 'remote' || product.matching?.source === 'cache');

  return (
    <article className={`product${product.compatibility === 'incompatible' ? ' product--incompatible' : ''}`} aria-labelledby={`${id}-name`}>
      <div className="product__media">
        {image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" decoding="async" /> : <PhotoPlaceholder />}
      </div>
      <div className="product__body">
        <header className="product__head">
          <h3 id={`${id}-name`} className="product__name">{product.name}</h3>
          <ul className="specs" aria-label="Datos clave">
            <li>{categoryLabel(product.category)}</li>
            {specs.map((spec) => <li key={spec}>{spec}</li>)}
            {product.mpn && <li>MPN <span translate="no">{product.mpn}</span></li>}
          </ul>
        </header>

        {(format || isRam) && (
          <div className={`kit${format ? '' : ' kit--unknown'}`}>
            {isRam && format && <Dimms count={product.attributes?.moduleCount ?? 1} />}
            <p className="kit__format">
              <span className="visually-hidden">Formato: </span>
              {format ?? 'Formato del kit sin confirmar'}
            </p>
            {note && <p className="kit__note">{note}</p>}
          </div>
        )}

        <div className="compat">
          <div><Badge tone={compat.tone}>{compat.text}</Badge></div>
          <p className="compat__reason">{product.reason}</p>
          {showPendingOpen ? (
            <dl className="compat__pending"><CheckList title="Falta comprobar" items={pending} /></dl>
          ) : (checked.length > 0 || pending.length > 0) && (
            <details>
              <summary>Qué se comprobó y qué falta</summary>
              <dl>
                <CheckList title="Comprobado" items={checked} />
                <CheckList title="Falta comprobar" items={pending} />
              </dl>
            </details>
          )}
        </div>

        <OfferLadder product={product} />

        <div className="price">
          <span className="price__amount">{priceSummary(product)}</span>
          <span className="price__stores">
            en {plural(stores, 'tienda', 'tiendas')}
            {soldOutCount > 0 && ` (${plural(soldOutCount, 'oferta agotada', 'ofertas agotadas')})`}
          </span>
          {simulated && <Badge tone="sim">Precio simulado</Badge>}
          {sharedShipping && <Badge tone={sharedShipping.tone}>{sharedShipping.text}</Badge>}
        </div>
        {savings !== null && <p className="price__savings">Ahorras <strong>{formatUsd(savings)}</strong> frente a la tienda más cara.</p>}

        {inferred && (
          <p className="product__matching">
            AdaptionLabs confirmó que estas {product.offers.length} ofertas son el mismo producto
            {product.matching!.reasons[0] ? `: ${product.matching!.reasons[0]}` : '.'}
            {product.matching!.requestId && <span className="product__matching-ref"> Referencia <span translate="no" title={product.matching!.requestId}>{shortRef(product.matching!.requestId)}</span>.</span>}
          </p>
        )}

        <div className="product__actions">
          <button type="button" className="button" aria-expanded={open} aria-controls={open ? `${id}-offers` : undefined} onClick={() => setOpen((v) => !v)}>
            {open ? 'Ocultar detalles' : `Ver ${plural(product.offers.length, 'oferta', 'ofertas')}`}
          </button>
          {inBuild ? (
            <button type="button" className="button button--quiet" onClick={() => onRemove(product.id)}>Quitar del armado</button>
          ) : (
            <button type="button" className="button button--primary" onClick={() => onAdd(product)}>Añadir al armado</button>
          )}
        </div>

        {open && <OfferList id={`${id}-offers`} offers={product.offers} mode={mode} />}
      </div>
    </article>
  );
});
