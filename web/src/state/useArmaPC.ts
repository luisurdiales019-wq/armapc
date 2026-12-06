import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { ApiClient } from '../api/client';
import type { CompareResponse, OwnedPart, Product, SearchRequest, SearchResponse } from '../types';
import { buildReducer, canCompare, compareProductIds, emptyBuild } from '../lib/build';

export type Status = 'idle' | 'loading' | 'ok' | 'error';

export interface SearchState {
  status: Status;
  request: SearchRequest | null;
  response: SearchResponse | null;
  error: string | null;
}

export interface CompareState {
  status: Status;
  response: CompareResponse | null;
  error: string | null;
  errorCode?: string | null;
  /** City and product ids the result belongs to; a different build hides it. */
  key: string | null;
}

const idleSearch: SearchState = { status: 'idle', request: null, response: null, error: null };
const idleCompare: CompareState = { status: 'idle', response: null, error: null, key: null };

const messageOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Ocurrió un error inesperado.');
const isAbort = (error: unknown) => (error as { code?: string } | null)?.code === 'ABORTED';
const sameParts = (a: OwnedPart[], b: OwnedPart[]) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function useArmaPC(client: ApiClient) {
  const [build, dispatch] = useReducer(buildReducer, emptyBuild);
  const [search, setSearch] = useState<SearchState>(idleSearch);
  const [compare, setCompare] = useState<CompareState>(idleCompare);
  // City of the last successful search: build items and their offers belong to it.
  const [city, setCity] = useState('');
  const searchController = useRef<AbortController | null>(null);
  const compareController = useRef<AbortController | null>(null);

  useEffect(() => () => {
    searchController.current?.abort();
    compareController.current?.abort();
  }, []);

  const runSearch = useCallback(async (request: SearchRequest) => {
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    setSearch((s) => ({ ...s, status: 'loading', request, error: null }));
    try {
      const response = await client.search(request, controller.signal);
      if (controller.signal.aborted) return;
      setSearch({ status: 'ok', request, response, error: null });
      setCity(request.city);
      dispatch({ type: 'refreshProducts', products: response.products, checkedWith: request.ownedParts });
    } catch (error) {
      if (controller.signal.aborted || isAbort(error)) return;
      setSearch({ status: 'error', request, response: null, error: messageOf(error) });
    }
  }, [client]);

  const productIds = compareProductIds(build);
  // Offer ids too: a newer search can refresh a product's offers, and the old comparison no longer applies.
  const currentKey = `${city}|${productIds.join('+')}|${build.toBuy.flatMap((p) => p.offers.map((o) => o.id)).join('+')}`;

  const runCompare = useCallback(async () => {
    if (!canCompare(build).ok || !city) return;
    compareController.current?.abort();
    const controller = new AbortController();
    compareController.current = controller;
    const key = currentKey;
    setCompare({ status: 'loading', response: null, error: null, key });
    try {
      const response = await client.compare({ productIds, city }, controller.signal);
      if (controller.signal.aborted) return;
      setCompare({ status: 'ok', response, error: null, key });
    } catch (error) {
      if (controller.signal.aborted || isAbort(error)) return;
      setCompare({ status: 'error', response: null, error: messageOf(error), errorCode: (error as { code?: string }).code ?? null, key });
    }
  }, [build, city, client, currentKey, productIds]);

  // Remember which owned parts the product's compatibility came from.
  const checkedWith = search.request?.ownedParts;
  const addProduct = useCallback((product: Product) => dispatch({ type: 'addProduct', product, checkedWith }), [checkedWith]);
  const removeProduct = useCallback((id: string) => dispatch({ type: 'removeProduct', id }), []);
  const addOwned = useCallback((part: OwnedPart) => dispatch({ type: 'addOwned', part }), []);
  const removeOwned = useCallback((index: number) => dispatch({ type: 'removeOwned', index }), []);
  const setOwned = useCallback((parts: OwnedPart[]) => dispatch({ type: 'setOwned', parts }), []);

  return {
    build,
    search,
    city,
    compare: compare.key === currentKey ? compare : idleCompare,
    ownedOutdated: search.request !== null && !sameParts(search.request.ownedParts, build.owned),
    runSearch,
    runCompare,
    addProduct,
    removeProduct,
    addOwned,
    removeOwned,
    setOwned,
  };
}
