import type { ResponseMode } from '../types';

// Driven by the `mode` of each API response, never by build configuration.
export function ModeNotice({ mode }: { mode: ResponseMode }) {
  if (mode === 'demo') {
    return (
      <div className="notice notice--sim" role="note">
        <strong>Datos simulados</strong>
        Las tiendas y los precios de esta búsqueda son de demostración. No son ofertas reales y no puedes comprarlas.
      </div>
    );
  }
  return (
    <div className="notice notice--info" role="note">
      <strong>Precios publicados por las tiendas</strong>
      Cada oferta indica cuándo se consultó. El precio y el stock pueden cambiar antes de comprar.
    </div>
  );
}
