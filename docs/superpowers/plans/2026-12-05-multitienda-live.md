# Modo live multitienda: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que `MODE=live` lea el catálogo completo de Compugamer, Computron, Tecnobytes y Novicompu. Que junte ofertas del mismo producto cuando coinciden fabricante y MPN, y que siga funcionando aunque se caiga alguna tienda.

**Architecture:**
- Un clasificador de títulos compartido decide si un producto es `ram`, `gpu`, `cpu` o se descarta.
- Dos adaptadores genéricos lo usan: WooCommerce Store API y VTEX.
- `Catalog` pasa a guardar una foto por tienda, refresca en segundo plano y reporta las tiendas no disponibles, que el servicio convierte en `warnings`.
- `matchProducts` acepta fabricante y MPN iguales como `same` aunque falten atributos.

**Tech Stack:** Node ≥ 22, TypeScript, Express 5, zod, `node:test` vía tsx.

**Spec:** `docs/superpowers/specs/2026-12-05-multitienda-live-design.md`

## Global Constraints

- El contrato API solo admite cambios aditivos. Las tiendas caídas se informan en el campo `warnings`, que ya existe, y no se crean campos nuevos.
- Demo y live nunca se mezclan. Una tienda caída nunca se rellena con datos demo.
- Si todas las tiendas fallan → 502 `CATALOG_UNAVAILABLE`, con el mensaje actual.
- Ids de listing: `<storeId>-<productId>`, con storeId `compugamer`, `computron`, `tecnobytes` o `novicompu`.
- Las peticiones HTTP llevan `User-Agent: ArmaPC/1.0 (catalog comparison)`, `Accept: application/json` y un timeout de 15000 ms cada una. Las páginas de una misma tienda van en serie y las tiendas en paralelo.
- WooCommerce: `per_page=100` y `maxPages` por defecto 30.
- VTEX: 50 por petición (`_from`..`_from+49`) y `_from` ≤ 2500.
- TTL de la foto completa: `CATALOG_TTL_MS` (300000 por defecto). Foto parcial: 60000. Última foto buena de una tienda caída: 1800000.
- Texto del warning: `No se pudo consultar la tienda <id>; los resultados no incluyen sus precios.`
- Razón de matching por MPN: `Fabricante y MPN coinciden; sin conflicto en los atributos conocidos.`
- El SKU de la tienda y el `productReference` de VTEX nunca cuentan como MPN.
- Los ids de producto demo no cambian, porque `web/src/api/fixtures/*.json` los usan.
- No hay repositorio git, así que no hay commits. El punto de control de cada tarea es `npm test` y `npm run typecheck` en verde.

## Review Focus

- **Entidades HTML en los títulos** (`&#8243;`, `&#8211;`, `&amp;`). Se decodifican antes de clasificar y antes de guardar `name`. → Task 1.
- **VTEX con `Price` 0, ausente o sin vendedor.** Da `priceCents: null`, nunca $0. → Task 3.
- **Una tienda se cuelga o falla mientras las demás responden.** La búsqueda devuelve las demás con el warning y no hay 502. → Task 5.
- **Falla un refresco en segundo plano.** No borra la foto vigente. Una tienda solo desaparece cuando su última descarga buena supera los 30 min, y si ya no queda ninguna tienda, la siguiente llamada devuelve 502. → Task 5.
- **Mismo MPN con un atributo conocido distinto** (por ejemplo, un MPN mal extraído en un kit de otra capacidad). Las ofertas siguen separadas. → Task 4.

---

### Task 1: Clasificador de títulos compartido

**Files:**
- Create: `src/adapters/titles.ts`
- Modify: `src/adapters/compugamer.ts`: mover allí la lógica de título y reutilizarla.
- Test: `tests/titles.test.ts`

**Interfaces:**
- Produces:
  - `decodeEntities(s: string): string` decodifica `&amp;`, `&quot;`, `&#NNNN;` y `&#xHH;`.
  - `classifyTitle(name: string): 'ram' | 'gpu' | 'cpu' | null` recibe el nombre ya decodificado.
  - `titleAttributes(name: string, category: 'ram' | 'gpu' | 'cpu'): Attributes` devuelve `emptyAttributes()` más lo extraído. Es la lógica actual de `compugamer.ts`, sin cambios.
  - `titleMpn(name: string, brand: string | null): string | null` aplica las reglas por marca actuales (Kingston, Adata, Corsair) y devuelve el MPN en mayúsculas.

- [ ] **Step 1: Escribir el test de la tabla (títulos reales del 5 de diciembre de 2026)**

```ts
const cases: [string, 'ram'|'gpu'|'cpu'|null][] = [
  ['Memoria RAM Corsair Vengeance RGB DDR5 16GB (2x8GB) 5200MHz CL40 | Negro (CMH16GX5M2B5200C40) AM5 INTEL 1700/1851','ram'],
  ['RAM (LAPTOP) LEXAR 32GB DDR4 3200MHZ','ram'],
  ['Memoria Udimm 16GB DDR5 5600 MHz Adata','ram'],
  ['Memoria Sodimm Hiksemi 8GB DDR4 3200MHz Hikvision','ram'],
  ['DDR4 Udimm 3200 Mhz 16GB para computadoras de escritorio','ram'],
  ['Memoria RAM 8GB DDR5 5600MHz 1.1V para Laptop','ram'],
  ['Memoria RAM ENV DDR4 Sodimm | 16GB, 3200 Mhz','ram'],
  ['Tarjeta de Video ASUS Dual GeForce RTX 3060 OC V2 12GB GDDR6 | PCIe 4.0 DUAL-RTX3060-O12G-V2','gpu'],
  ['Tarjeta De Video Dual Nvidia® Geforce Rtx™ 5060 Ti 16GB GDDR7 Evo Oc Pcie 5.0 C 1XHDMI/3XDP ASUS','gpu'],
  ['Procesador AMD Ryzen 5 5600GE | 6 Núcleos - 12 Hilos - 4.4 GHz Boost - 35W - Socket AM4 DDR4','cpu'],
  ['PROCESADOR INTEL CORE I7-13700 2.10GHz 16 NUCLEOS FCLGA1700 DDR4/DDR5','cpu'],
  ['Procesador Intel Celeron G5905 2 Núcleos 3,5 GHz LGA 1200 DDR4 4 MB Caché 58W','cpu'],
  ['Procesador de alimentos black decker 850w 8tazas negro',null],
  ['Cooler Kit Thinksystem Del Procesador Lenovo',null],
  ['Laptop Gamer ASUS | AMD Ryzen 7 | NVIDIA GeForce RTX 4050 | 16" WUXGA 144Hz | 16GB RAM | 512GB SSD',null],
  ['PC Gamer AMD Ryzen 5 8400F | RTX 5060 8GB VRAM - 16GB RAM DDR5 - 500GB SSD NVMe',null],
  ['Computador PC Intel U5 225 4.9GHZ-16GB DDR5-512GB Ssd-fuente 650W 80+ BRONZE-MTP-W11 Xtratech',null],
  ['All in One ENV | Intel Core i5 | Pantalla 19" | 4GB RAM | 128GB SSD',null],
  ['Kit Combo 2 Productos Tarjeta de Video RTX 3060 12GB + Fuente de Poder 750W 80 Plus',null],
  ['Tarjeta de memoria ENV 64GB 85 MB/s',null],
  ['Pendrive ENV 16GB USB 2.0',null],
  ['Placa Madre Asus Prime A620M-A AM5 DDR5 Micro-ATX',null],
  ['Tarjeta Madre Asus Prime H610M-F D4 R2.0 LGA1700 DDR4',null],
  ['Mainboard Intel Prime H610M-K-DDR5-LGA1700 12AVA 13AVA 14AVA-MATX-PCIE4.0-DP-HDMI-VGA ASUS',null],
  ['Pasta Térmica, ARCTIC MX4 4GR para CPU, LAPTOPS, PS5',null],
  ['Soporte Para Laptop Hasta 16″ Giratorio 360° Antideslizante Negro Ezmi',null],
];
for (const [name, expected] of cases) test(`classifyTitle: ${name}`, () => assert.equal(classifyTitle(name), expected));
test('decodeEntities', () => assert.equal(decodeEntities('15.6&#8243; FHD &#8211; A&amp;B'), '15.6″ FHD – A&B'));
test('titleAttributes keeps Compugamer behaviour', () => {
  const a = titleAttributes('Memoria RAM Corsair Vengeance RGB DDR5 16GB (2x8GB) 5200MHz CL40', 'ram');
  assert.deepEqual([a.capacityGb, a.moduleCount, a.moduleGb, a.memoryType, a.speedMts, a.latency, a.rgb], [16, 2, 8, 'DDR5', 5200, 40, true]);
  assert.equal(titleAttributes('RAM (LAPTOP) LEXAR 32GB DDR4 3200MHZ', 'ram').formFactor, 'SODIMM');
});
test('titleMpn only for known brands', () => {
  assert.equal(titleMpn('Memoria RAM Corsair ... (CMH16GX5M2B5200C40)', 'Corsair'), 'CMH16GX5M2B5200C40');
  assert.equal(titleMpn('DDR4 Udimm 3200 Mhz 16GB', 'ENV'), null);
});
```

- [ ] **Step 2: Ejecutar y comprobar que falla**

Run: `npx tsx --test tests/titles.test.ts`. Esperado: FAIL, porque no existe `../src/adapters/titles.js`.

- [ ] **Step 3: Implementar `src/adapters/titles.ts`**

`classifyTitle` decide por el comienzo del título, en este orden:
1. Exclusiones de equipo o accesorio: Laptop, PC, Computador(a), All in One, Combo/Kit Combo, Pendrive, Tarjeta de memoria, Cooler, Soporte, Pasta, Parlante, Mainboard, Placa/Tarjeta Madre, Motherboard.
2. `cpu`: «Procesador», salvo «Procesador de alimentos».
3. `gpu`: «Tarjeta de video/gráfica», o GPU/RTX/GTX/RX con número.
4. `ram`: «Memoria» o «RAM» con DDR o GB, o un título que empieza por DDR3/4/5.

Las regexes concretas son decisión del implementador, mientras la tabla pase. Después, `normalizeCompugamer` pasa a llamar a estas funciones.

- [ ] **Step 4: Verificar**

Run: `npx tsx --test tests/titles.test.ts tests/backend.test.ts`. Esperado: todo en PASS, incluido `'Laptop con RAM 32GB'` → `null` en backend.test.ts.

---

### Task 2: Adaptador WooCommerce genérico

**Files:**
- Create: `src/adapters/http.ts`, `src/adapters/woocommerce.ts`
- Modify: `src/adapters/compugamer.ts`, que queda como envoltorio fino.
- Test: `tests/stores.test.ts`

**Interfaces:**
- Consumes: `decodeEntities`, `classifyTitle`, `titleAttributes` y `titleMpn` (Task 1).
- Produces:
  - `getJson(fetcher: typeof fetch, url: string): Promise<{ body: unknown; headers: Headers }>`, en `http.ts`. Aplica las cabeceras y el timeout globales. Si la respuesta no es ok, lanza `Error(\`${new URL(url).host} HTTP ${status}\`)`.
  - `interface WooStoreConfig { id: string; baseUrl: string; maxPages?: number }`
  - `normalizeWooCommerce(raw: unknown, checkedAt: string, storeId: string, source: string): Listing | null`. Es la normalización actual de Compugamer generalizada: devuelve id `${storeId}-${p.id}` y `store: storeId`.
  - `class WooCommerceAdapter implements StoreAdapter { constructor(config: WooStoreConfig, fetcher?: typeof fetch) }`. `shippingCents` devuelve `null`.
  - `compugamer.ts` mantiene sus exports: `COMPUGAMER_SOURCE`, `normalizeCompugamer(raw, checkedAt, source?)` y `CompugamerAdapter(fetcher?)`, que extiende `WooCommerceAdapter` con `{id:'compugamer', baseUrl:'https://www.compugamer.com.ec'}`.

- [ ] **Step 1: Escribir los tests**

```ts
const woo = (id: number, name: string) => ({ id, name, type: 'simple', permalink: `https://computron.com.ec/p/${id}`, prices: { price: '37334', currency_code: 'USD', currency_minor_unit: 2 }, brands: [{ name: 'ADATA' }], is_in_stock: true });
test('woocommerce: ids by store, decoded names, all pages', async () => {
  const urls: string[] = [];
  const f = (async (u: string) => { urls.push(u); const page = Number(new URL(u).searchParams.get('page'));
    return new Response(JSON.stringify(Array.from({ length: page < 12 ? 100 : 63 }, (_, i) => woo(page * 1000 + i, 'Memoria Udimm 16GB DDR5 5600 MHz Adata'))), { headers: { 'x-wp-totalpages': '12' } }); }) as typeof fetch;
  const rows = await new WooCommerceAdapter({ id: 'computron', baseUrl: 'https://computron.com.ec' }, f).catalog();
  assert.equal(rows.length, 1163); assert.equal(urls.length, 12);
  assert.ok(urls[0].startsWith('https://computron.com.ec/wp-json/wc/store/v1/products?per_page=100&page=1'));
  assert.equal(rows[0].id, 'computron-1000'); assert.equal(rows[0].store, 'computron'); assert.equal(rows[0].category, 'ram');
});
test('woocommerce: exceeding maxPages fails that store', async () => {
  const f = (async () => new Response(JSON.stringify(Array.from({ length: 100 }, (_, i) => woo(i, 'x'))), { headers: { 'x-wp-totalpages': '5' } })) as typeof fetch;
  await assert.rejects(new WooCommerceAdapter({ id: 's', baseUrl: 'https://s.test', maxPages: 3 }, f).catalog(), /s supera/);
});
test('woocommerce: entities decoded in name', () => {
  assert.equal(normalizeWooCommerce(woo(1, 'Procesador AMD Ryzen 7 8700F &#8211; 8 núcleos'), 'T', 'tecnobytes', 'src')!.name, 'Procesador AMD Ryzen 7 8700F – 8 núcleos');
});
```

- [ ] **Step 2: Ejecutar y comprobar que falla.** Run: `npx tsx --test tests/stores.test.ts`. Esperado: FAIL por módulo inexistente.

- [ ] **Step 3: Implementar.** La paginación es la de `CompugamerAdapter.catalog()` con el tope `maxPages`. El error al pasarse debe ser `${id} supera ${maxPages*100} publicaciones; amplía maxPages.`

- [ ] **Step 4: Verificar.** Run: `npm test`. Esperado: PASS, con los tests de Compugamer en backend.test.ts sin cambios.

---

### Task 3: Adaptador VTEX (Novicompu)

**Files:**
- Create: `src/adapters/vtex.ts`
- Test: `tests/stores.test.ts`

**Interfaces:**
- Consumes: `getJson` (Task 2) y las funciones de Task 1.
- Produces:
  - `interface VtexStoreConfig { id: string; baseUrl: string }`
  - `normalizeVtex(raw: unknown, checkedAt: string, storeId: string, source: string): Listing | null`
  - `class VtexAdapter implements StoreAdapter { constructor(config: VtexStoreConfig, fetcher?: typeof fetch) }`. `shippingCents` devuelve `null`.

- [ ] **Step 1: Escribir los tests**

```ts
const vtex = (productId: string, productName: string, offer: object, items = 1) => ({ productId, productName, brand: 'ENV', link: `https://www.novicompu.com/${productId}/p`, productReference: '1PENV9623',
  items: Array.from({ length: items }, () => ({ sellers: [{ sellerDefault: true, commertialOffer: offer }] })) });
test('vtex: normalizes decimal price, stock, no MPN from productReference', () => {
  const l = normalizeVtex(vtex('9080', 'DDR4 Udimm 3200 Mhz 16GB para computadoras de escritorio', { Price: 145.5, IsAvailable: true, AvailableQuantity: 2 }), 'T', 'novicompu', 'src')!;
  assert.deepEqual([l.id, l.category, l.priceCents, l.inStock, l.mpn, l.manufacturer, l.url], ['novicompu-9080', 'ram', 14550, true, null, 'ENV', 'https://www.novicompu.com/9080/p']);
  assert.equal(normalizeVtex(vtex('1', 'DDR4 Udimm 3200 Mhz 8GB', { Price: 0, IsAvailable: false, AvailableQuantity: 0 }), 'T', 'novicompu', 's')!.priceCents, null);
  assert.equal(normalizeVtex(vtex('1', 'DDR4 Udimm 3200 Mhz 8GB', { Price: 76, IsAvailable: false, AvailableQuantity: 0 }), 'T', 'novicompu', 's')!.inStock, false);
  assert.equal(normalizeVtex(vtex('2', 'DDR4 Udimm 3200 Mhz 8GB', { Price: 76 }, 2), 'T', 'novicompu', 's'), null);
  assert.equal(normalizeVtex({ ...vtex('3', 'DDR4 Udimm 3200 Mhz 8GB', {}), items: [{ sellers: [] }] }, 'T', 'novicompu', 's'), null);
});
test('vtex: pages each top-level category, splits >2500 into children, dedupes', async () => {
  // Fake: tree [{id:1001, children:[{id:1017},{id:1019}]}, {id:1009, children:[]}]; C:/1001/ reports resources 0-49/3000,
  // C:/1001/1017/ has 60 products (two pages), C:/1001/1019/ has 1 product duplicated from 1017, C:/1009/ has 1 product.
  // Expect: no request with fq=C:/1001/ beyond the first probe, 2 pages for 1017, 61 unique listings (only RAM-titled ones kept).
});
test('vtex: a leaf category over 2500 fails the store', async () => { /* leaf reports 0-49/2600 → rejects /novicompu/ */ });
```

El implementador escribe el fake de los dos últimos tests con los conteos indicados en los comentarios.

- [ ] **Step 2: Ejecutar y comprobar que falla.** Run: `npx tsx --test tests/stores.test.ts`. Esperado: FAIL.

- [ ] **Step 3: Implementar.** Los pasos de `catalog()` son:
  1. Pedir `GET {base}/api/catalog_system/pub/category/tree/1`.
  2. Por cada categoría, sondear `products/search?fq=C:<path>/&_from=0&_to=49` y leer el total de la cabecera `resources` (`a-b/TOTAL`).
  3. Si el total es mayor que 2500, bajar a las hijas. Una hoja con más de 2500 hace fallar la tienda.
  4. Si no, paginar hasta el total.
  5. Desduplicar por `productId`.

  En la normalización, el vendedor es el que tiene `sellerDefault`, o si no el primero. El precio es `Math.round(Price*100)` si es finito y mayor que 0; si no, `null`. Stock: `IsAvailable && AvailableQuantity > 0`. Se asume USD.

- [ ] **Step 4: Verificar.** Run: `npm test`. Esperado: PASS.

---

### Task 4: Juntar por fabricante + MPN

**Files:**
- Modify: `src/matching.ts`, en `matchProducts` y `ruleGroupId`.
- Test: `tests/backend.test.ts`

**Interfaces:**
- Produces: `matchProducts` mantiene su firma y suma un caso `same` nuevo. Desde ahí, `groupProducts` y `groupWithResolver` juntan esas ofertas.

- [ ] **Step 1: Actualizar y agregar los tests**

En `'matching uses manufacturer, MPN and variant attributes…'`, la aserción de `missing` (`ecc:null`) pasa de `'uncertain'` a `'same'`. Es el cambio de política aprobado. Se agregan:

```ts
test('same manufacturer + MPN joins across stores despite unknown attributes', () => {
  const [a] = demoListings();
  const thin = { ...a, id: 'computron-1', store: 'computron', manufacturer: 'ARMAPC DEMO', attributes: { ...a.attributes, ecc: null, buffered: null, voltage: null, color: null, latency: null } };
  const m = matchProducts(a, thin);
  assert.equal(m.label, 'same'); assert.deepEqual(m.reasons, ['Fabricante y MPN coinciden; sin conflicto en los atributos conocidos.']);
  assert.ok(m.unknownAttributes.includes('color'));
  assert.equal(groupProducts([a, thin]).length, 1);
  assert.equal(groupProducts([a, thin])[0].id, groupProducts([{ ...thin, id: 'aaa-1' }, a])[0].id); // order-independent
  assert.equal(matchProducts(a, { ...thin, attributes: { ...thin.attributes, capacityGb: 16 } }).label, 'different');
  assert.equal(matchProducts(a, { ...thin, mpn: 'OTHER' }).label, 'different');
});
test('demo product ids unchanged', () => {
  assert.equal(groupProducts(demoListings()).find(g => g.listings[0].mpn === 'DEMO-D4-2X16')!.id, '<id actual>');
});
```

Antes de cambiar el código, el implementador corre `groupProducts(demoListings())` y pega el id actual en `<id actual>`.

- [ ] **Step 2: Ejecutar y comprobar que falla.** Run: `npx tsx --test tests/backend.test.ts`. Esperado: FAIL en los tests nuevos.

- [ ] **Step 3: Implementar**
  - En `matchProducts`, después de las contradicciones y de calcular `conflicts` y `unknown`: si no hay conflictos y el fabricante y el MPN son conocidos e iguales en ambos, devuelve `same` con la razón global y conserva `unknownAttributes`.
  - En `ruleGroupId`:
    - Si todos los listings del grupo tienen `matchProducts(l,l).unknownAttributes` vacío, usa la identidad actual, para que los ids demo no cambien.
    - Si no, usa `JSON.stringify(['mpn', normalize(manufacturer), normalize(mpn), category])`.

- [ ] **Step 4: Verificar.** Run: `npm test`. Esperado: PASS. En particular, los tests de `tests/adaption.test.ts` siguen pasando: el par `demo-ram16-b`/`c` sigue llegando a inferencia y el regression del Ryzen sigue `uncertain`.

---

### Task 5: Catálogo tolerante a fallos con refresco en segundo plano

**Files:**
- Modify: `src/catalog.ts`; `src/service.ts`, para sumar los warnings en `search` y `compare`.
- Test: `tests/catalog.test.ts`

**Interfaces:**
- Produces:
  - `new Catalog(adapters: StoreAdapter[], ttlMs = 300000, options: { partialTtlMs?: number; staleStoreMaxMs?: number; now?: () => number } = {})`. Valores por defecto: 60000 y 1800000.
  - `listings(): Promise<Listing[]>`:
    - Sin foto, espera la carga.
    - Con una foto vencida, devuelve la foto actual y lanza un refresco en segundo plano, uno a la vez.
    - Con `ttlMs <= 0` no hay caché: cada llamada carga y espera, como necesita el test actual de backend.test.ts.
  - `unavailableStores(): string[]` devuelve las tiendas de la foto actual que no tienen datos.
  - `idle(): Promise<void>` resuelve cuando no hay ninguna carga en curso. Sirve para los tests.
  - `preload(): void` inicia la carga y traga el error.
  - `groups()` y `shipping()` no cambian.
  - `ArmaPCService` suma `catalogWarnings(): string[]`, privado, con el texto global por cada tienda no disponible. Se agrega al final de `warnings` en `search` y en `compare`.

- [ ] **Step 1: Escribir los tests** (los adaptadores falsos y `now` los controla el test)

```ts
test('one store fails: others served, warning, no 502', async () => { /* A ok, B rejects → listings from A; unavailableStores() = ['B']; service.search warnings include 'No se pudo consultar la tienda B; los resultados no incluyen sus precios.'; compare warnings too */ });
test('all stores fail on first load → CATALOG_UNAVAILABLE', async () => { /* rejects with code CATALOG_UNAVAILABLE */ });
test('expired snapshot is served while refreshing in background', async () => { /* ttl 1000; load; now += 1001; change A data; listings() returns old; await idle(); listings() returns new; adapter called exactly twice */ });
test('partial snapshot expires after partialTtlMs', async () => { /* B fails; now += 60001; listings() triggers refresh (call count of B increases) */ });
test('failed refresh keeps last good store data up to 30 min, then drops it', async () => { /* A ok then always rejects; now += 300001 → refresh fails, A still served, no warning; now += 1800001 → after refresh A dropped; next listings() rejects CATALOG_UNAVAILABLE */ });
test('invalid cents fail only that store', async () => { /* B returns priceCents -1 → B unavailable, A served */ });
test('ttl 0 always reloads', async () => { /* two calls → two adapter calls, second sees mutated data */ });
```

- [ ] **Step 2: Ejecutar y comprobar que falla.** Run: `npx tsx --test tests/catalog.test.ts`. Esperado: FAIL.

- [ ] **Step 3: Implementar.**
  - Se guarda un `Map<storeId, {listings, fetchedAt}>`.
  - Cada carga hace `Promise.allSettled` y valida por tienda: centavos válidos y sin ids duplicados.
    - Si una tienda responde bien, se reemplaza su entrada.
    - Si falla, se conserva su entrada si `now - fetchedAt ≤ staleStoreMaxMs`; si no, se borra.
  - La foto es la unión de las entradas. `unavailableStores` lista las tiendas sin entrada.
  - Si no queda ninguna entrada, la foto pasa a `null` y la carga lanza el `ApiError` 502 de siempre.
  - `expiresAt` es `now + partialTtlMs` si alguna tienda falló en esa carga, y `now + ttlMs` si no.
  - Una carga en segundo plano que falla nunca rechaza un `listings()` que ya devolvió foto.

- [ ] **Step 4: Verificar.** Run: `npm test`. Esperado: PASS, incluido `'catalog cache coalesces requests; source failure cannot become demo'`.

---

### Task 6: Conectar las cuatro tiendas, precarga y documentación

**Files:**
- Create: `src/adapters/stores.ts`
- Modify:
  - `src/app.ts`: `createService` en live.
  - `src/server.ts`: precarga en live.
  - `scripts/live.ts`: el reporte suma `offersByStore` (conteo de ofertas por tienda) y `multiStoreProducts` (productos con ofertas de más de una tienda).
  - Documentación: `.env.example`, `CLAUDE.md`, `docs/FRONTEND.md` y `docs/api-discrepancias.md`.
- Test: `tests/stores.test.ts`

**Interfaces:**
- Consumes: `WooCommerceAdapter` (Task 2), `VtexAdapter` (Task 3) y `Catalog.preload()` (Task 5).
- Produces: `createLiveAdapters(fetcher: typeof fetch = fetch): StoreAdapter[]`, que devuelve en orden:
  - `compugamer`: `https://www.compugamer.com.ec`
  - `computron`: `https://computron.com.ec`
  - `tecnobytes`: `https://www.tecnobytesec.com`
  - `novicompu` (VTEX): `https://www.novicompu.com`

- [ ] **Step 1: Escribir el test.** `createLiveAdapters().map(a => a.id)` debe ser `['compugamer','computron','tecnobytes','novicompu']`. `GET /health` de `createApp(createService('live'))` debe responder `stores` con esa misma lista, sin red.

- [ ] **Step 2: Ejecutar y comprobar que falla**, y después implementar el cableado. En `server.ts`, guardar el servicio en una variable y, si `env.MODE === 'live'`, llamar a `service.catalog.preload()`.

- [ ] **Step 3: Documentación.**
  - `.env.example`: actualizar el comentario de live con las cuatro tiendas.
  - `CLAUDE.md`: actualizar la nota de `MODE=live` (varias tiendas, fallos parciales con warnings, refresco en segundo plano) y apuntar a la spec.
  - `docs/FRONTEND.md`: explicar que en live pueden llegar warnings de tienda no disponible y que el envío es siempre `null`.
  - `docs/api-discrepancias.md`: registrar la nueva política de matching por fabricante + MPN y el warning de tienda caída.

- [ ] **Step 4: Verificar todo.**
  - Run: `npm test`, `npm run typecheck` y `npm run build`. Esperado: todo en verde.
  - Run: `npm run smoke:live`, que usa la red. Esperado: `stores` con las 4 tiendas, `ram32Products > 0` y, en el reporte `examples/live-check.json`, ofertas de al menos 2 tiendas.
  - Manual: con `MODE=live` en `.env`, correr `npm run dev` y luego `web` con `$env:VITE_API_MODE='live'; npm run dev`.
    - La búsqueda «16 GB de RAM DDR4» muestra ofertas de más de una tienda.
    - Si hay un kit Kingston, Adata o Corsair con el mismo MPN en dos tiendas, aparece como un solo producto con dos ofertas.
    - Anotar el resultado real, aunque sea «no hubo MPN compartido hoy».
