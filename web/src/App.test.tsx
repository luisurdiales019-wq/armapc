import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { ApiClientError, createApiClient, parseSearchResponse, type ApiClient } from './api/client';
import type { SearchResponse } from './types';
import { searches } from './test/fixtures';
import { formatUsd } from './lib/format';

const mockClient = () => createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 });

function setup(client: ApiClient = mockClient()) {
  const user = userEvent.setup();
  render(<App client={client} />);
  return { user, client };
}

async function runMachalaExample(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
  return screen.findByRole('list', { name: 'Resultados' });
}

const card = (list: HTMLElement, name: RegExp) => within(list).getByRole('article', { name });

describe('ArmaPC', () => {
  it('runs the Machala example and shows the kit format on each card', async () => {
    const { user } = setup();
    const list = await runMachalaExample(user);
    expect(within(list).getAllByRole('article')).toHaveLength(3);
    expect(within(card(list, /DDR4 2 × 16 GB/)).getByText('2 × 16 GB')).toBeInTheDocument();
    expect(within(card(list, /DDR4 1 × 32 GB/)).getByText('1 × 32 GB')).toBeInTheDocument();
    expect(within(card(list, /DDR4 1 × 32 GB/)).getByText(/canal simple/)).toBeInTheDocument();
  });

  it('flags the DDR5 kit as incompatible with the reason from the API', async () => {
    const { user } = setup();
    const ddr5 = card(await runMachalaExample(user), /DDR5/);
    expect(within(ddr5).getByText('Incompatible')).toBeInTheDocument();
    expect(within(ddr5).getByText('La generación DDR de la RAM no coincide con la placa.')).toBeInTheDocument();
  });

  it('labels simulated data and never offers a store link for demo offers', async () => {
    const { user } = setup();
    const list = await runMachalaExample(user);
    expect(screen.getByText(/Datos simulados/)).toBeInTheDocument();
    const kit = card(list, /DDR4 2 × 16 GB/);
    expect(within(kit).getAllByText('Precio simulado').length).toBeGreaterThan(0);
    await user.click(within(kit).getByRole('button', { name: /Ver 2 ofertas/ }));
    expect(within(kit).getAllByRole('listitem', { name: /Tienda/ })).toHaveLength(2);
    expect(within(kit).queryByRole('link')).not.toBeInTheDocument();
    expect(within(kit).getAllByText(/sin enlace de compra/)).toHaveLength(2);
  });

  it('lists the missing specs for an incomplete board', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Placa sin generación DDR/ }));
    const list = await screen.findByRole('list', { name: 'Resultados' });
    const kit = card(list, /DDR4 2 × 16 GB/);
    expect(within(kit).getByText('Sin verificar')).toBeInTheDocument();
    // Visible without opening anything: the buyer must see what is missing.
    expect(within(kit).getByText('Falta comprobar')).toBeVisible();
    expect(within(kit).getByText(/Generación DDR: falta especificación de la placa/)).toBeVisible();
  });

  it('shows sold out and unconfirmed shipping, never free shipping, for the GPU', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText(/Qué pieza buscas/), 'tarjeta gráfica');
    await user.type(screen.getByLabelText('Ciudad de entrega'), 'Machala');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    const gpuCard = card(await screen.findByRole('list', { name: 'Resultados' }), /GPU/);
    await user.click(within(gpuCard).getByRole('button', { name: /Ver 4 ofertas/ }));
    expect(within(gpuCard).getByText('Agotado')).toBeInTheDocument();
    expect(within(gpuCard).getAllByText('Envío por confirmar').length).toBeGreaterThan(0);
    expect(within(gpuCard).queryByText('Envío gratis')).not.toBeInTheDocument();
    expect(within(gpuCard).getAllByText(/Total con envío: pendiente/).length).toBeGreaterThan(0);
  });

  it('compares one store against several without sending owned parts', async () => {
    const client = mockClient();
    const compareSpy = vi.spyOn(client, 'compare');
    const { user } = setup(client);
    const list = await runMachalaExample(user);
    await user.click(within(card(list, /DDR4 2 × 16 GB/)).getByRole('button', { name: /Añadir al armado/ }));
    await user.clear(screen.getByLabelText(/Qué pieza buscas/));
    await user.type(screen.getByLabelText(/Qué pieza buscas/), 'GPU');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    const gpuCard = card(await screen.findByRole('list', { name: 'Resultados' }), /GPU/);
    await user.click(within(gpuCard).getByRole('button', { name: /Añadir al armado/ }));

    const panel = screen.getByRole('complementary', { name: 'Mi armado' });
    expect(within(panel).getByText('B760M DDR4')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Comparar dónde comprar' }));

    await within(panel).findByText(/una sola tienda ahorra/);
    const summary = within(panel).getByRole('status', { name: 'Resumen de la comparación' });
    expect(summary).toHaveTextContent(/377,00/);
    expect(summary).toHaveTextContent(/382,00/);
    expect(summary).toHaveTextContent(/una sola tienda ahorra/);
    const ids = compareSpy.mock.calls[0][0].productIds;
    expect(ids).toHaveLength(2);
    expect(ids.join()).not.toMatch(/B760M/);
    expect(within(panel).getAllByText(/Envío por confirmar/).length).toBeGreaterThan(0);
    expect(within(panel).getAllByText(/Total pendiente/).length).toBeGreaterThan(0);
  });

  it('hides a comparison as soon as the build changes', async () => {
    const { user } = setup();
    const list = await runMachalaExample(user);
    await user.click(within(card(list, /DDR4 2 × 16 GB/)).getByRole('button', { name: /Añadir al armado/ }));
    const panel = screen.getByRole('complementary', { name: 'Mi armado' });
    await user.click(within(panel).getByRole('button', { name: 'Comparar dónde comprar' }));
    await within(panel).findByText(/opción más baja/);
    await user.click(within(card(list, /DDR4 1 × 32 GB/)).getByRole('button', { name: /Añadir al armado/ }));
    expect(within(panel).getByRole('status', { name: 'Resumen de la comparación' })).not.toHaveTextContent(/opción más baja/);
  });

  it('shows an empty state when nothing matches', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText(/Qué pieza buscas/), '64 GB de RAM');
    await user.type(screen.getByLabelText('Ciudad de entrega'), 'Machala');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await screen.findByText('Ninguna pieza coincide con tu búsqueda')).toBeInTheDocument();
  });

  it('asks for the missing fields before searching', async () => {
    const client = mockClient();
    const searchSpy = vi.spyOn(client, 'search');
    const { user } = setup(client);
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(screen.getByText('Escribe qué pieza buscas.')).toBeInTheDocument();
    expect(screen.getByText('Indica la ciudad de entrega.')).toBeInTheDocument();
    expect(searchSpy).not.toHaveBeenCalled();
  });

  it('shows server errors in an alert', async () => {
    const failing: ApiClient = {
      search: vi.fn().mockRejectedValue(Object.assign(new Error('No se pudo conectar con el servidor de ArmaPC. Revisa tu conexión e inténtalo de nuevo.'), { code: 'NETWORK' })),
      compare: vi.fn(),
    };
    const { user } = setup(failing);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor de ArmaPC. Revisa tu conexión e inténtalo de nuevo.');
  });

  it('keeps only the latest search when responses arrive out of order', async () => {
    let resolveFirst!: (r: SearchResponse) => void;
    const client: ApiClient = {
      search: vi.fn()
        .mockImplementationOnce(() => new Promise<SearchResponse>((r) => { resolveFirst = r; }))
        .mockResolvedValueOnce(searches.gpu),
      compare: vi.fn(),
    };
    const { user } = setup(client);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    await user.clear(screen.getByLabelText(/Qué pieza buscas/));
    await user.type(screen.getByLabelText(/Qué pieza buscas/), 'GPU');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    await screen.findByRole('article', { name: /GPU/ });
    resolveFirst(searches.machala);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('article', { name: /DDR5/ })).not.toBeInTheDocument();
  });
});

describe('build announcements', () => {
  it('announces how many parts are in the build', async () => {
    const user = userEvent.setup();
    render(<App client={createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 })} />);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    const list = await screen.findByRole('list', { name: 'Resultados' });
    await user.click(within(within(list).getByRole('article', { name: /DDR4 2 × 16 GB/ })).getByRole('button', { name: 'Añadir al armado' }));
    expect(screen.getByRole('status', { name: 'Estado del armado' })).toHaveTextContent('1 pieza por comprar en tu armado');
  });
});

describe('build stays consistent across searches', () => {
  it('keeps the delivery city of the last successful search when a new one fails', async () => {
    const real = createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 });
    const client: ApiClient = {
      search: vi.fn().mockImplementationOnce(real.search).mockRejectedValueOnce(new Error('No se pudo conectar con el servidor de ArmaPC.')),
      compare: vi.fn(real.compare),
    };
    const user = userEvent.setup();
    render(<App client={client} />);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    await screen.findByRole('list', { name: 'Resultados' });
    await user.clear(screen.getByLabelText('Ciudad de entrega'));
    await user.type(screen.getByLabelText('Ciudad de entrega'), 'Quito');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    await screen.findByRole('alert');
    expect(screen.getByRole('complementary', { name: 'Mi armado' })).toHaveTextContent('Entrega en Machala');
  });

  it('refreshes build items with the compatibility of a newer search', async () => {
    const user = userEvent.setup();
    render(<App client={createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 })} />);
    await user.click(screen.getByRole('button', { name: /Placa sin generación DDR/ }));
    const list = await screen.findByRole('list', { name: 'Resultados' });
    await user.click(within(within(list).getByRole('article', { name: /DDR5/ })).getByRole('button', { name: 'Añadir al armado' }));
    const panel = screen.getByRole('complementary', { name: 'Mi armado' });
    expect(within(panel).getByText('Sin verificar')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    await screen.findByText('La generación DDR de la RAM no coincide con la placa.');
    expect(within(panel).getAllByText('Incompatible').length).toBeGreaterThan(0);
    expect(within(panel).getByText(/Tu armado incluye una pieza incompatible/)).toBeInTheDocument();
  });

  it('says a part is sold out everywhere instead of price unknown', async () => {
    const soldOut = { ...searches.gpu, products: [{ ...searches.gpu.products[0], offers: searches.gpu.products[0].offers.filter((o) => o.inStock === false) }] };
    const client: ApiClient = { search: vi.fn().mockResolvedValue(soldOut), compare: vi.fn() };
    const user = userEvent.setup();
    render(<App client={client} />);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    const gpuCard = await screen.findByRole('article', { name: /GPU/ });
    expect(within(gpuCard).getByText('Agotado en todas las tiendas')).toBeInTheDocument();
    expect(within(gpuCard).queryByText('Sin precio disponible')).not.toBeInTheDocument();
  });
});

describe('build panel', () => {
  it('keeps the comparison live region mounted before any comparison', async () => {
    render(<App client={createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 })} />);
    const panel = screen.getByRole('complementary', { name: 'Mi armado' });
    expect(within(panel).getByRole('status', { name: 'Resumen de la comparación' })).toBeEmptyDOMElement();
  });

  it('labels simulated prices of the parts to buy', async () => {
    const user = userEvent.setup();
    render(<App client={createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 })} />);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    const list = await screen.findByRole('list', { name: 'Resultados' });
    await user.click(within(within(list).getByRole('article', { name: /DDR4 2 × 16 GB/ })).getByRole('button', { name: 'Añadir al armado' }));
    const panel = screen.getByRole('complementary', { name: 'Mi armado' });
    expect(within(panel).getAllByText('Precio simulado').length).toBeGreaterThan(0);
  });
});

describe('final review fixes', () => {
  it('marks build items as unverified when the owned parts change', async () => {
    const user = userEvent.setup();
    render(<App client={createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 })} />);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    const list = await screen.findByRole('list', { name: 'Resultados' });
    await user.click(within(within(list).getByRole('article', { name: /DDR4 2 × 16 GB/ })).getByRole('button', { name: 'Añadir al armado' }));
    const panel = screen.getByRole('complementary', { name: 'Mi armado' });
    expect(within(panel).getByText('Compatible')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: /Quitar B760M DDR4 de las piezas que tengo/ }));
    expect(within(panel).queryByText('Compatible')).not.toBeInTheDocument();
    expect(within(panel).getByText('Sin verificar con tus piezas actuales')).toBeInTheDocument();
  });

  it('offers to remove the part the catalog no longer has after a compare 404', async () => {
    const real = createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 });
    const client: ApiClient = {
      search: real.search,
      compare: vi.fn(async (req) => { throw new ApiClientError('PRODUCT_NOT_FOUND', `Producto desconocido o catálogo actualizado: ${req.productIds[0]}. Repite la búsqueda.`, 404); }),
    };
    const user = userEvent.setup();
    render(<App client={client} />);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    const list = await screen.findByRole('list', { name: 'Resultados' });
    await user.click(within(within(list).getByRole('article', { name: /DDR4 2 × 16 GB/ })).getByRole('button', { name: 'Añadir al armado' }));
    const panel = screen.getByRole('complementary', { name: 'Mi armado' });
    await user.click(within(panel).getByRole('button', { name: 'Comparar dónde comprar' }));
    const alert = await within(panel).findByRole('alert');
    expect(alert).toHaveTextContent(/RAM 32 GB DDR4 2 × 16 GB \[SIMULADO\] ya no está en el catálogo/);
    await user.click(within(alert).getByRole('button', { name: /Quitar RAM 32 GB DDR4 2 × 16 GB/ }));
    expect(within(panel).getByText(/Todavía no has añadido piezas/)).toBeInTheDocument();
  });

  it('shows a sold-out offer as not available instead of a pending total', async () => {
    const user = userEvent.setup();
    render(<App client={createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 })} />);
    await user.type(screen.getByLabelText(/Qué pieza buscas/), 'GPU');
    await user.type(screen.getByLabelText('Ciudad de entrega'), 'Machala');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    const gpuCard = await screen.findByRole('article', { name: /GPU/ });
    await user.click(within(gpuCard).getByRole('button', { name: /Ver 4 ofertas/ }));
    expect(within(gpuCard).getByText('Total con envío: no disponible (agotado)')).toBeInTheDocument();
  });
});

describe('keyboard focus', () => {
  it('keeps focus on the add button when it toggles to remove', async () => {
    const user = userEvent.setup();
    render(<App client={createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 })} />);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    const kit = within(await screen.findByRole('list', { name: 'Resultados' })).getByRole('article', { name: /DDR4 2 × 16 GB/ });
    within(kit).getByRole('button', { name: 'Añadir al armado' }).focus();
    await user.keyboard(' ');
    expect(document.activeElement).toBe(within(kit).getByRole('button', { name: 'Quitar del armado' }));
  });
});

describe('AdaptionLabs provenance', () => {
  it('says when AdaptionLabs confirmed that offers from different stores are the same product', async () => {
    const product = {
      ...searches.machala.products.find((p) => p.mpn === 'DEMO-D4-2X16')!,
      matching: { label: 'same', source: 'remote', reasons: ['Mismo kit DDR4 2 × 8 GB 3200.'], unknownAttributes: [], requestId: 'resp_abc' },
    };
    const client: ApiClient = { search: vi.fn().mockResolvedValue(parseSearchResponse({ ...searches.machala, products: [product] })), compare: vi.fn() };
    const user = userEvent.setup();
    render(<App client={client} />);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    const card = await screen.findByRole('article', { name: /DDR4 2 × 16 GB/ });
    expect(within(card).getByText(/AdaptionLabs confirmó que estas 2 ofertas son el mismo producto/)).toBeInTheDocument();
    expect(within(card).getByText(/resp_abc/)).toBeInTheDocument();
  });

  it('does not mention AdaptionLabs when local rules grouped the offers', async () => {
    const user = userEvent.setup();
    render(<App client={createApiClient({ baseUrl: '', mode: 'mock', mockDelayMs: 0 })} />);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    const card = await screen.findByRole('article', { name: /DDR4 2 × 16 GB/ });
    expect(within(card).queryByText(/AdaptionLabs/)).not.toBeInTheDocument();
  });
});

describe('redesigned search and cards', () => {
  it('shows each store price cheapest first, the cheapest marked, and the saving', async () => {
    const { user } = setup();
    const list = await runMachalaExample(user);
    const kit = card(list, /DDR4 2 × 16 GB/);
    const ladder = within(kit).getByRole('list', { name: /Precio por tienda/ });
    const rows = within(ladder).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/^B/);
    expect(within(rows[0]).getByText('Más barato')).toBeInTheDocument();
    expect(rows[1]).toHaveTextContent(/^A/);
    expect(within(kit).getByText(/Ahorras/)).toHaveTextContent(formatUsd(5));
  });

  it('asks for the city before running a quick search, then searches that text', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'RTX 5060' }));
    expect(screen.getByText('Indica la ciudad de entrega.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Ciudad de entrega'), 'Machala');
    await user.click(screen.getByRole('button', { name: 'RAM DDR5 16 GB' }));
    expect(await screen.findByRole('list', { name: 'Resultados' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Qué pieza buscas/)).toHaveValue('RAM DDR5 16 GB');
  });

  it('can hide parts that are sold out everywhere', async () => {
    const { user } = setup();
    const list = await runMachalaExample(user);
    const before = within(list).getAllByRole('article').length;
    await user.click(screen.getByRole('button', { name: 'Solo con stock' }));
    expect(screen.getByRole('button', { name: 'Solo con stock' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('list', { name: 'Resultados' })).getAllByRole('article').length).toBeLessThanOrEqual(before);
  });
});

describe('AdaptionLabs reference', () => {
  it('shortens a long request reference and keeps the full one on hover', async () => {
    const longId = `resp_${'x'.repeat(600)}`;
    const product = {
      ...searches.machala.products.find((p) => p.mpn === 'DEMO-D4-2X16')!,
      matching: { label: 'same', source: 'remote', reasons: ['Mismo kit.'], unknownAttributes: [], requestId: longId },
    };
    const client: ApiClient = { search: vi.fn().mockResolvedValue(parseSearchResponse({ ...searches.machala, products: [product] })), compare: vi.fn() };
    const user = userEvent.setup();
    render(<App client={client} />);
    await user.click(screen.getByRole('button', { name: /Machala: B760M DDR4/ }));
    const card = await screen.findByRole('article', { name: /DDR4 2 × 16 GB/ });
    const ref = within(card).getByTitle(longId);
    expect(ref.textContent!.length).toBeLessThan(30);
    expect(ref).toHaveTextContent(/^resp_x+…$/);
  });
});
