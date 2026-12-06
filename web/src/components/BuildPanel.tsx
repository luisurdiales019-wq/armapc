import type { OwnedPart } from '../types';
import type { BuildState } from '../lib/build';
import { canCompare, isCheckedWithCurrentParts, partsSubtotal, priceSummary } from '../lib/build';
import { categoryLabel, formatUsd, kitFormat, plural } from '../lib/format';
import { cheapestOffer, compatibilityLabel, productImage, storeName } from '../lib/offers';
import type { CompareState } from '../state/useArmaPC';
import { Badge } from './Badge';
import { ComparisonView, useComparison } from './ComparisonView';
import { ModeNotice } from './ModeNotice';
import { Loading } from './Notices';

interface Props {
  build: BuildState;
  city: string;
  compare: CompareState;
  onRemoveOwned(index: number): void;
  onRemoveProduct(id: string): void;
  onCompare(): void;
}

function OwnedItem({ part, onRemove }: { part: OwnedPart; onRemove(): void }) {
  return (
    <li className="build-item build-item--owned">
      <span className="build-item__name">{part.description}</span>
      <span className="build-item__facts">{categoryLabel(part.category)}</span>
      <button type="button" className="button button--quiet" onClick={onRemove} aria-label={`Quitar ${part.description} de las piezas que tengo`}>Quitar</button>
    </li>
  );
}

function subtotalText(build: BuildState): { amount: string; missing?: string } {
  const { knownUsd, missing } = partsSubtotal(build);
  const missingText = missing ? `${plural(missing, 'pieza no tiene', 'piezas no tienen')} precio disponible (agotada o sin precio).` : undefined;
  if (knownUsd === null) return { amount: 'Sin precio disponible', missing: missingText };
  return { amount: `${missing ? 'Al menos' : 'Desde'} ${formatUsd(knownUsd)}`, missing: missingText };
}

const hasSimulatedOffer = (offers: { simulated?: boolean }[]) => offers.some((o) => o.simulated);

export function BuildPanel({ build, city, compare, onRemoveOwned, onRemoveProduct, onCompare }: Props) {
  const check = canCompare(build);
  const incompatible = build.toBuy.filter((p) => p.compatibility === 'incompatible' && isCheckedWithCurrentParts(build, p.id));
  // A 404 names the product the catalog no longer has: point at that row instead of a raw id.
  const missingFromCatalog = compare.status === 'error' && compare.errorCode === 'PRODUCT_NOT_FOUND'
    ? build.toBuy.filter((p) => compare.error?.includes(p.id))
    : [];
  const subtotal = subtotalText(build);
  const anySimulated = build.toBuy.some((p) => hasSimulatedOffer(p.offers));
  const comparison = useComparison(compare.status === 'ok' ? compare.response : null, build.toBuy);

  return (
    <aside id="armado" className="build-panel" aria-labelledby="armado-title" tabIndex={-1}>
      <div className="build-panel__header">
        <h2 id="armado-title">Mi armado</h2>
        <p>{city ? `Entrega en ${city}` : 'Busca una pieza para empezar.'}</p>
      </div>
      <div className="build-panel__body">
        <section className="build-section" aria-labelledby="owned-title">
          <h3 id="owned-title">Ya las tengo</h3>
          {build.owned.length ? (
            <>
              <p className="build-section__hint">No suman al presupuesto ni entran en la comparación.</p>
              <ul className="build-list">{build.owned.map((part, i) => <OwnedItem key={`${part.description}-${i}`} part={part} onRemove={() => onRemoveOwned(i)} />)}</ul>
            </>
          ) : (
            <p className="build-section__hint">Añade tus piezas en «Ya tengo esta pieza» para comprobar la compatibilidad.</p>
          )}
        </section>

        <section className="build-section" aria-labelledby="tobuy-title">
          <h3 id="tobuy-title">Por comprar</h3>
          {build.toBuy.length ? (
            <ul className="build-list">
              {build.toBuy.map((product) => {
                const compat = isCheckedWithCurrentParts(build, product.id)
                  ? compatibilityLabel(product.compatibility)
                  : { text: 'Sin verificar con tus piezas actuales', tone: 'unknown' as const };
                const format = kitFormat(product);
                const image = productImage(product);
                const best = cheapestOffer(product);
                return (
                  <li key={product.id} className={`build-item${image ? ' build-item--photo' : ''}`}>
                    {image && <img className="build-item__photo" src={image} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                    <span className="build-item__name">{product.name}</span>
                    <span className="build-item__facts">
                      {format && <span>{format}</span>}
                      <span>{priceSummary(product)}{best && product.offers.length > 1 ? ` en ${storeName(best.store)}` : ''}</span>
                      <Badge tone={compat.tone}>{compat.text}</Badge>
                      {hasSimulatedOffer(product.offers) && <Badge tone="sim">Precio simulado</Badge>}
                    </span>
                    <button type="button" className="button button--quiet" onClick={() => onRemoveProduct(product.id)} aria-label={`Quitar ${product.name} del armado`}>Quitar</button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="build-section__hint">Todavía no has añadido piezas. Usa «Añadir al armado» en un resultado.</p>
          )}
        </section>

        {incompatible.length > 0 && (
          <div className="notice notice--bad" role="note">
            <strong>Tu armado incluye una pieza incompatible</strong>
            <ul>{incompatible.map((p) => <li key={p.id}>{p.name}: {p.reason}</li>)}</ul>
            La comparación de precios no vuelve a comprobar la compatibilidad.
          </div>
        )}

        {build.toBuy.length > 0 && (
          <div className="subtotal">
            <span>Piezas por comprar</span>
            <span className="subtotal__amount">{subtotal.amount}</span>
            {anySimulated && <span><Badge tone="sim">Precio simulado</Badge></span>}
            {subtotal.missing && <span className="subtotal__note">{subtotal.missing}</span>}
            <span className="subtotal__note">Suma el precio más bajo de cada pieza, sin envío. El total con envío sale de la comparación.</span>
          </div>
        )}

        <div className="build-section">
          <button type="button" className="button button--primary" aria-disabled={!check.ok || compare.status === 'loading' || undefined} aria-describedby={check.ok ? undefined : 'compare-hint'} onClick={() => { if (check.ok && compare.status !== 'loading') onCompare(); }}>
            Comparar dónde comprar
          </button>
          {!check.ok && <p id="compare-hint" className="build-section__hint">{check.reason}</p>}
        </div>

        {/* Always mounted, so the loading state and the result sentence are announced. */}
        <div role="status" aria-label="Resumen de la comparación" aria-busy={compare.status === 'loading'}>
          {compare.status === 'loading' && <Loading>Comparando tiendas…</Loading>}
          {comparison && <p className="comparison__summary">{comparison.sentence}</p>}
        </div>
        {compare.status === 'error' && (
          <div className="notice notice--bad" role="alert">
            <strong>No se pudo comparar</strong>
            {missingFromCatalog.length ? (
              <ul>
                {missingFromCatalog.map((p) => (
                  <li key={p.id}>
                    {p.name} ya no está en el catálogo. Quítala del armado y vuelve a buscarla.{' '}
                    <button type="button" className="button button--quiet" onClick={() => onRemoveProduct(p.id)} aria-label={`Quitar ${p.name} del armado`}>Quitar</button>
                  </li>
                ))}
              </ul>
            ) : compare.error}
          </div>
        )}
        {comparison && (
          <>
            <ModeNotice mode={comparison.response.mode} />
            <ComparisonView comparison={comparison} />
          </>
        )}
      </div>
    </aside>
  );
}
