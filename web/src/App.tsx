import { useMemo, useState } from 'react';
import { api, type ApiClient } from './api/client';
import { useArmaPC, type SearchState } from './state/useArmaPC';
import { SearchForm } from './components/SearchForm';
import { ProductCard } from './components/ProductCard';
import { BuildPanel } from './components/BuildPanel';
import { ModeNotice } from './components/ModeNotice';
import { Loading, WarningList } from './components/Notices';
import { plural } from './lib/format';
import { visibleProducts, type SortOrder } from './lib/results';
import type { Product, SearchRequest } from './types';

function resultsStatus(search: SearchState): string {
  if (search.status !== 'ok' || !search.response || !search.request) return '';
  const n = search.response.products.length;
  const where = `con entrega en ${search.request.city}`;
  return n === 0 ? `Sin resultados ${where}.` : `${plural(n, 'pieza', 'piezas')} para «${search.request.query}» ${where}.`;
}

interface ResultsProps {
  search: SearchState;
  inBuild: Set<string>;
  ownedOutdated: boolean;
  onAdd(product: Product): void;
  onRemove(id: string): void;
  onRetry(request: SearchRequest): void;
}

const SORT_LABELS: Record<SortOrder, string> = { price: 'Precio más bajo', stores: 'Más tiendas', relevance: 'Orden de la búsqueda' };

function Results({ search, inBuild, ownedOutdated, onAdd, onRemove, onRetry }: ResultsProps) {
  const { request, response } = search;
  const [order, setOrder] = useState<SortOrder>('price');
  const [inStockOnly, setInStockOnly] = useState(false);
  const shown = useMemo(() => (response ? visibleProducts(response.products, order, inStockOnly) : []), [response, order, inStockOnly]);
  return (
    <section className="results" aria-labelledby="results-title" aria-busy={search.status === 'loading'}>
      <div className="results__header">
        <h2 id="results-title">Resultados</h2>
        <p className="results__status" role="status">
          {search.status === 'loading' ? <Loading>Buscando…</Loading> : resultsStatus(search)}
        </p>
      </div>

      {search.status === 'idle' && <p className="results__status">Escribe qué pieza buscas o prueba el caso de ejemplo.</p>}

      {search.status === 'error' && (
        <div className="notice notice--bad" role="alert">
          <strong>No se pudo completar la búsqueda</strong>
          {search.error}
          {request && (
            <p><button type="button" className="button" onClick={() => onRetry(request)}>Reintentar</button></p>
          )}
        </div>
      )}

      {response && search.status === 'ok' && (
        <>
          <ModeNotice mode={response.mode} />
          {ownedOutdated && request && (
            <div className="notice notice--info" role="note">
              Cambiaste las piezas que ya tienes. La compatibilidad mostrada es de la búsqueda anterior.
              <p><button type="button" className="button" onClick={() => onRetry(request)}>Buscar de nuevo con mis piezas</button></p>
            </div>
          )}
          <WarningList title="Ten en cuenta" warnings={response.warnings} />
          {response.products.length === 0 ? (
            <div className="empty-state">
              <h3>Ninguna pieza coincide con tu búsqueda</h3>
              <p>Prueba con menos detalles (por ejemplo, «32 GB de RAM») o con el modelo exacto que aparece en la tienda.</p>
            </div>
          ) : (
            <>
            <div className="results__tools">
              <label className="tool">
                Ordenar por
                <select value={order} onChange={(e) => setOrder(e.target.value as SortOrder)}>
                  {(Object.keys(SORT_LABELS) as SortOrder[]).map((o) => <option key={o} value={o}>{SORT_LABELS[o]}</option>)}
                </select>
              </label>
              <button type="button" className="tool tool--toggle" aria-pressed={inStockOnly} onClick={() => setInStockOnly((v) => !v)}>Solo con stock</button>
            </div>
            {shown.length === 0 && (
              <div className="empty-state">
                <h3>Todas estas piezas están agotadas</h3>
                <p>Desactiva «Solo con stock» para verlas igual.</p>
              </div>
            )}
            <ul className="product-list" aria-label="Resultados">
              {shown.map((product) => (
                <li key={product.id}>
                  <ProductCard product={product} mode={response.mode} inBuild={inBuild.has(product.id)} onAdd={onAdd} onRemove={onRemove} />
                </li>
              ))}
            </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}

export default function App({ client = api }: { client?: ApiClient }) {
  const state = useArmaPC(client);
  const { build, search } = state;
  const inBuild = useMemo(() => new Set(build.toBuy.map((p) => p.id)), [build.toBuy]);
  const toBuyCount = build.toBuy.length ? `${plural(build.toBuy.length, 'pieza', 'piezas')} por comprar` : '';
  const retry = (request: SearchRequest) => state.runSearch({ ...request, ownedParts: build.owned });

  return (
    <>
      <a className="skip-link" href="#contenido">Ir al contenido</a>
      <a className="skip-link" href="#armado">Ir a mi armado</a>
      <header className="board">
        <div className="board__inner">
          <div className="brand">
            <h1 translate="no">ArmaPC</h1>
            <p>Compara precios de tiendas de computación de Ecuador.</p>
          </div>
          <p className="board__headline">Encuentra tu pieza al mejor precio de Ecuador</p>
          <SearchForm
            owned={build.owned}
            onAddOwned={state.addOwned}
            onRemoveOwned={state.removeOwned}
            onSetOwned={state.setOwned}
            onSearch={state.runSearch}
          />
        </div>
      </header>
      <main id="contenido" className="layout" tabIndex={-1}>
        <div className="results-column">
          <Results search={search} inBuild={inBuild} ownedOutdated={state.ownedOutdated} onAdd={state.addProduct} onRemove={state.removeProduct} onRetry={retry} />
        </div>
        <BuildPanel
          build={build}
          city={state.city}
          compare={state.compare}
          onRemoveOwned={state.removeOwned}
          onRemoveProduct={state.removeProduct}
          onCompare={state.runCompare}
        />
      </main>
      {/* Always mounted, so screen readers announce changes to the build. */}
      <p className="visually-hidden" role="status" aria-label="Estado del armado" aria-atomic="true">
        {toBuyCount && `${toBuyCount} en tu armado`}
      </p>
      {build.toBuy.length > 0 && (
        <nav className="build-jump" aria-label="Acceso rápido">
          <span>{toBuyCount}</span>
          <a href="#armado">Ver mi armado</a>
        </nav>
      )}
      <footer className="site-footer">
        <p>Precios en dólares estadounidenses. ArmaPC no vende piezas: enlaza a la ficha original de cada tienda.</p>
      </footer>
    </>
  );
}
