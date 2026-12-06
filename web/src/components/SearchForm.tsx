import { useId, useState, type FormEvent } from 'react';
import type { OwnedPart, SearchRequest } from '../types';
import { categoryLabel } from '../lib/format';

const CITIES = ['Machala', 'Guayaquil', 'Quito', 'Cuenca', 'Santo Domingo', 'Ambato', 'Portoviejo', 'Manta', 'Loja', 'Riobamba', 'Ibarra', 'Esmeraldas'];
const OWNED_CATEGORIES = ['motherboard', 'cpu', 'ram', 'gpu', 'psu', 'case', 'storage'];

/** One-click searches for the parts people compare most. */
const QUICK_SEARCHES = ['RAM DDR5 16 GB', 'RTX 5060', 'Ryzen 5 8500G', 'Core i5-14400'];

const EXAMPLES: { label: string; request: SearchRequest }[] = [
  {
    label: 'Machala: B760M DDR4 + 32 GB de RAM',
    request: { query: 'Vivo en Machala, tengo una B760M DDR4 y busco 32 GB de RAM', city: 'Machala', ownedParts: [{ category: 'motherboard', description: 'B760M DDR4' }] },
  },
  {
    label: 'Placa sin generación DDR: B760M + 32 GB de RAM',
    request: { query: '32 GB de RAM', city: 'Machala', ownedParts: [{ category: 'motherboard', description: 'B760M' }] },
  },
];

interface Props {
  owned: OwnedPart[];
  onAddOwned(part: OwnedPart): void;
  onRemoveOwned(index: number): void;
  onSetOwned(parts: OwnedPart[]): void;
  onSearch(request: SearchRequest): void;
}

export function SearchForm({ owned, onAddOwned, onRemoveOwned, onSetOwned, onSearch }: Props) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [ownedCategory, setOwnedCategory] = useState('motherboard');
  const [ownedDescription, setOwnedDescription] = useState('');
  const [errors, setErrors] = useState<{ query?: string; city?: string }>({});
  const [ownedOpen, setOwnedOpen] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const next = {
      ...(!query.trim() && { query: 'Escribe qué pieza buscas.' }),
      ...(!city.trim() && { city: 'Indica la ciudad de entrega.' }),
    };
    setErrors(next);
    if (next.query || next.city) {
      document.getElementById(next.query ? `${id}-query` : `${id}-city`)?.focus();
      return;
    }
    onSearch({ query: query.trim(), city: city.trim(), ownedParts: owned });
  }

  function addOwned() {
    if (!ownedDescription.trim()) return;
    onAddOwned({ category: ownedCategory, description: ownedDescription });
    setOwnedDescription('');
  }

  function applyExample(request: SearchRequest) {
    setQuery(request.query);
    setCity(request.city);
    setErrors({});
    onSetOwned(request.ownedParts);
    if (request.ownedParts.length) setOwnedOpen(true);
    onSearch(request);
  }

  function quickSearch(text: string) {
    setQuery(text);
    if (!city.trim()) {
      setErrors({ city: 'Indica la ciudad de entrega.' });
      document.getElementById(`${id}-city`)?.focus();
      return;
    }
    setErrors({});
    onSearch({ query: text, city: city.trim(), ownedParts: owned });
  }

  return (
    <section className="search" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="visually-hidden">Busca una pieza</h2>
      <form className="search__form" onSubmit={submit} noValidate>
        <div className="searchbar">
          <div className="searchbar__field searchbar__field--query">
            <label htmlFor={`${id}-query`}>¿Qué pieza buscas?</label>
            <input
              id={`${id}-query`}
              className="searchbar__input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ej.: 32 GB de RAM DDR4 o Ryzen 5 8500G"
              name="query"
              autoComplete="off"
              enterKeyHint="search"
              aria-invalid={errors.query ? true : undefined}
              aria-describedby={`${id}-query-hint${errors.query ? ` ${id}-query-error` : ''}`}
            />
          </div>
          <div className="searchbar__field">
            <label htmlFor={`${id}-city`}>Ciudad de entrega</label>
            <input
              id={`${id}-city`}
              className="searchbar__input"
              list={`${id}-cities`}
              name="city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Ej.: Machala"
              autoComplete="address-level2"
              aria-invalid={errors.city ? true : undefined}
              aria-describedby={errors.city ? `${id}-city-error` : undefined}
            />
            <datalist id={`${id}-cities`}>
              {CITIES.map((c) => <option key={c} value={c} />)}
            </datalist>
          </div>
          <button type="submit" className="searchbar__submit">Buscar</button>
        </div>
        <p id={`${id}-query-hint`} className="search__hint">Escribe un modelo exacto o lo que necesitas.</p>
        {errors.query && <p id={`${id}-query-error`} className="search__error">{errors.query}</p>}
        {errors.city && <p id={`${id}-city-error`} className="search__error">{errors.city}</p>}

        <div className="quick">
          <p id={`${id}-quick`}>Prueba con</p>
          <ul aria-labelledby={`${id}-quick`}>
            {QUICK_SEARCHES.map((text) => (
              <li key={text}><button type="button" className="quick__chip" onClick={() => quickSearch(text)}>{text}</button></li>
            ))}
          </ul>
        </div>

        <details className="owned" open={ownedOpen} onToggle={(e) => setOwnedOpen(e.currentTarget.open)}>
          <summary>
            {owned.length
              ? <>Tus piezas: {owned.map((p) => p.description).join(', ')}. <span className="owned__action">Cambiar</span></>
              : <>¿Ya tienes una placa o un procesador? <span className="owned__action">Comprueba si encaja</span></>}
          </summary>
          <fieldset className="owned__box">
            <legend>Ya tengo esta pieza</legend>
            <p className="owned__hint">Sirve para comprobar si lo que buscas encaja. No suma al presupuesto.</p>
            <div className="owned__form">
              <div className="field">
                <label htmlFor={`${id}-owned-cat`}>Tipo</label>
                <select id={`${id}-owned-cat`} name="ownedCategory" className="select" value={ownedCategory} onChange={(e) => setOwnedCategory(e.target.value)}>
                  {OWNED_CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${id}-owned-desc`}>Modelo</label>
                <input
                  id={`${id}-owned-desc`}
                  className="input"
                  value={ownedDescription}
                  onChange={(e) => setOwnedDescription(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOwned(); } }}
                  placeholder="Ej.: B760M DDR4…"
                  name="ownedModel"
                  spellCheck={false}
                  autoComplete="off"
                />
              </div>
              <button type="button" className="button" onClick={addOwned}>Añadir pieza que tengo</button>
            </div>
            {owned.length > 0 && (
              <ul className="chips" aria-label="Piezas que ya tienes">
                {owned.map((part, i) => (
                  <li key={`${part.category}-${part.description}-${i}`} className="chip">
                    <span>{categoryLabel(part.category)}: {part.description}</span>
                    <button type="button" className="button button--quiet" onClick={() => onRemoveOwned(i)} aria-label={`Quitar ${part.description}`}>
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        </details>
      </form>

      <div className="examples">
        <p id={`${id}-examples`}>Casos de ejemplo:</p>
        <ul aria-labelledby={`${id}-examples`}>
          {EXAMPLES.map((example) => (
            <li key={example.label}>
              <button type="button" className="example-button" onClick={() => applyExample(example.request)}>{example.label}</button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
