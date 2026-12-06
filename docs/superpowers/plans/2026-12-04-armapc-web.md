# ArmaPC Web · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Interfaz web en español para buscar una pieza, entender si encaja en el armado y decidir en qué tienda comprarla, consumiendo la API de Codex o fixtures con su misma forma.

**Architecture:** App React en `web/` (aislada del backend de la raíz). Lógica pura en `src/lib/*` con tests; un solo cliente HTTP (`src/api/client.ts`) que lee la configuración y, en modo mock, sirve fixtures capturadas del backend real. El estado vive en un `useReducer` (`src/state/`). En desarrollo, Vite hace de proxy de `/api` hacia `127.0.0.1:3001` porque el backend no abre CORS.

**Tech Stack:** React 19, TypeScript, Vite, Vitest + jsdom, Testing Library (`@testing-library/react`, `user-event`, `jest-dom`). CSS plano con variables. Sin otras dependencias de ejecución.

**Spec:** `ArmaPC_Claude_Code_skills.md` (encargo del usuario) + contrato real en `docs/FRONTEND.md`, `examples/*.json` y `docs/api-discrepancias.md`.

## Global Constraints

- No modificar nada fuera de `web/` salvo `docs/` (discrepancias, plan, notas) y `CLAUDE.md`.
- `VITE_API_BASE_URL` y `VITE_API_MODE=mock|live` se leen **solo** en `web/src/api/client.ts`. Sin `VITE_API_MODE`, el modo es `mock`.
- El rótulo de datos simulados depende del `mode` de cada respuesta (`demo`) y de `offer.simulated`, nunca de la configuración.
- Insignias con texto visible, literal: «Compatible», «Incompatible», «Sin verificar», «Envío gratis», «Envío por confirmar», «Agotado», «Precio simulado».
- `shippingUsd: null` ⇒ «Envío por confirmar»; `0` ⇒ «Envío gratis»; `inStock: false` ⇒ «Agotado»; `inStock: null` ⇒ «Stock sin confirmar».
- Un total solo existe si todos sus componentes son números; si no, se muestra subtotal + «envío por confirmar».
- Las piezas propias nunca entran en `productIds` ni en ningún subtotal.
- Enlace a tienda solo si la URL es `http:`/`https:` válida **y** la oferta no es simulada; `target="_blank" rel="noopener noreferrer"`.
- Importes con `Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' })`; diferencias en centavos enteros.
- Contraste AA, `:focus-visible` visible, objetivos táctiles ≥ 44 px, `prefers-reduced-motion` respetado, móvil primero.
- Sin HTML sin escapar (`dangerouslySetInnerHTML` prohibido). Sin secretos en el bundle.

## Review Focus

1. **Respuestas fuera de orden:** dos búsquedas seguidas ⇒ solo se pinta la última. Test en Task 6.
2. **Carrito modificado tras comparar:** añadir/quitar pieza o cambiar ciudad invalida la comparación mostrada. Test en Task 3.
3. **Producto repetido o más de 5 piezas:** el backend responde 400; la UI no duplica IDs y desactiva «Comparar» con explicación a partir de 6. Test en Task 3.
4. **Catálogo actualizado (404 `PRODUCT_NOT_FOUND`):** se muestra el mensaje del servidor y se invita a repetir la búsqueda. Test en Task 4.
5. **Aritmética de coma flotante:** 0,1 + 0,2 y diferencias de totales se calculan en centavos. Test en Task 2.

---

### Task 1: Andamiaje, tipos y fixtures capturadas

**Files:**
- Create: `web/package.json`, `web/index.html`, `web/vite.config.ts`, `web/tsconfig.json`, `web/.env.example`, `web/.gitignore`, `web/src/main.tsx`, `web/src/vite-env.d.ts`, `web/src/test/setup.ts`
- Create: `web/src/types.ts`
- Create: `web/scripts/capture-fixtures.mjs`, `web/src/api/fixtures/search.json`, `web/src/api/fixtures/compare.json`

**Interfaces — Produces (`types.ts`):**
```ts
export type Compatibility = 'compatible' | 'incompatible' | 'unknown';
export type ResponseMode = 'demo' | 'live';
export interface Offer { id: string; store: string; priceUsd: number | null; shippingUsd: number | null; inStock: boolean | null; checkedAt: string; url: string | null; simulated?: boolean; source?: string }
export interface Attributes { memoryType?: string | null; capacityGb?: number | null; moduleCount?: number | null; moduleGb?: number | null; speedMts?: number | null; latency?: number | null; formFactor?: string | null; chipset?: string | null; vramGb?: number | null }
export interface Product { id: string; name: string; category: string; mpn: string | null; compatibility: Compatibility; reason: string; offers: Offer[]; manufacturer?: string | null; attributes?: Attributes; compatibilityDetails?: { checked: string[]; pending: string[] } }
export interface OwnedPart { category: string; description: string }
export interface SearchRequest { query: string; city: string; ownedParts: OwnedPart[] }
export interface SearchResponse { mode: ResponseMode; products: Product[]; warnings: string[] }
export interface CompareOption { offerIds: string[]; subtotalUsd: number | null; shippingUsd: number | null; totalUsd: number | null; shippingComplete: boolean; stockComplete?: boolean; pendingReasons?: string[] }
export interface CompareRequest { productIds: string[]; city: string }
export interface CompareResponse { mode: ResponseMode; options: CompareOption[]; pendingOptions: CompareOption[]; warnings: string[]; pricingScope?: string }
```

- [ ] Escribir `package.json` (scripts `dev`, `build` = `tsc -b && vite build`, `test` = `vitest run`, `preview`, `capture`), instalar dependencias.
- [ ] `vite.config.ts` con `defineConfig` de `vitest/config`: plugin React, `server.proxy['/api'] = 'http://127.0.0.1:3001'`, `test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'] }`. `setup.ts` importa `@testing-library/jest-dom/vitest` y hace `cleanup` tras cada test.
- [ ] `capture-fixtures.mjs` (backend demo en marcha): guarda en `search.json` un mapa `{ machala, incompleteBoard, gpu, quito, empty }` con las respuestas reales de: el caso de Machala con placa `B760M DDR4`; la misma consulta con placa `B760M`; `GPU`; `32 GB de RAM` en Quito; `64 GB de RAM`. Guarda en `compare.json` un mapa `"<ciudad>|<ids ordenados unidos por +>"` con la respuesta real para cada subconjunto no vacío de los 4 productos demo en Machala, más el kit 2 × 16 GB en Quito, más `examples/compare.unknown-shipping.response.json` bajo la clave `unknownShipping`.
- [ ] Verificar: `npm run capture` escribe ambos archivos; `npx tsc --noEmit` sin errores.

### Task 2: Lógica de presentación (`lib/format.ts`, `lib/offers.ts`)

**Files:** Create `web/src/lib/format.ts`, `web/src/lib/offers.ts`; Test `web/src/lib/format.test.ts`, `web/src/lib/offers.test.ts`

**Interfaces — Produces:**
```ts
// format.ts
formatUsd(value: number): string
toCents(value: number): number              // Math.round(value * 100)
fromCents(cents: number): number
formatDate(iso: string): string             // es-EC, día mes año; '' si inválida
kitFormat(product: Product): string | null  // ram: "2 × 16 GB"; gpu: "8 GB de VRAM"; null si falta
kitNote(product: Product): string | null    // 1 módulo / 2+ módulos (texto abajo)
categoryLabel(category: string): string     // ram→"Memoria RAM", gpu→"Tarjeta gráfica", cpu→"Procesador", motherboard→"Placa madre", pc→"PC completa", otro→"Otra pieza"
// offers.ts
shippingLabel(o: Offer): { text: string; tone: 'ok'|'warn'|'neutral' }   // null→"Envío por confirmar"/warn, 0→"Envío gratis"/ok, n→"Envío " + formatUsd(n)/neutral
stockLabel(o: Offer): { text: string; tone: 'ok'|'bad'|'warn' }         // true→"En stock", false→"Agotado", null→"Stock sin confirmar"
offerTotal(o: Offer): number | null         // price+shipping, null si alguno es null
cheapestOffer(p: Product): Offer | null     // menor priceUsd conocido con inStock !== false
storeCount(p: Product): number              // tiendas distintas
safeStoreUrl(o: Offer): string | null       // null si simulated, si url no parsea o protocolo ≠ http/https
isSimulated(o: Offer, mode: ResponseMode): boolean // o.simulated === true || mode === 'demo'
```
`kitNote`: 1 módulo ⇒ «Un solo módulo de {gb} GB: ocupa una ranura y deja otras libres para ampliar; por sí solo funciona en canal simple.» · 2 módulos ⇒ «Kit de {n} módulos de {gb} GB: ocupa {n} ranuras y aprovecha el doble canal si la placa lo admite.»

- [ ] Tests (fallan primero): `formatUsd(60)` contiene `60,00` y `$`; `toCents(0.1)+toCents(0.2) === 30`; `kitFormat` del kit demo = `"2 × 16 GB"`, del módulo = `"1 × 32 GB"`, GPU = `"8 GB de VRAM"`, RAM sin `moduleCount` = `null`; `shippingLabel` para `null`/`0`/`12` da los tres textos; `stockLabel(false).text === 'Agotado'`; `offerTotal` con envío `null` = `null` y con 60+10 = 70; `cheapestOffer` de la GPU ignora la agotada de 100 y devuelve 290; `storeCount(gpu) === 3`; `safeStoreUrl` rechaza `javascript:alert(1)`, `''`, `null`, `ftp://x`, oferta simulada; acepta `https://tienda.ec/p` cuando `simulated: false`.
- [ ] Implementar; `npx vitest run src/lib` en verde.

### Task 3: Armado y comparación (`lib/build.ts`, `lib/compare.ts`)

**Files:** Create `web/src/lib/build.ts`, `web/src/lib/compare.ts`; Test `web/src/lib/build.test.ts`, `web/src/lib/compare.test.ts`

**Interfaces — Produces:**
```ts
// build.ts
export const MAX_COMPARE = 5;
export interface BuildState { owned: OwnedPart[]; toBuy: Product[] }
buildReducer(s: BuildState, a: BuildAction): BuildState
type BuildAction = { type:'addOwned'; part: OwnedPart } | { type:'removeOwned'; index: number } | { type:'addProduct'; product: Product } | { type:'removeProduct'; id: string }
compareProductIds(s: BuildState): string[]          // solo toBuy, sin duplicados
partsSubtotal(s: BuildState): number | null         // suma de cheapestOffer de toBuy; null si alguna no tiene precio
canCompare(s: BuildState): { ok: boolean; reason?: string } // 0 piezas: "Añade al menos una pieza por comprar."; >5: "Puedes comparar hasta 5 piezas a la vez."
// compare.ts
export interface OptionView { option: CompareOption; stores: string[]; singleStore: boolean; complete: boolean }
describeOptions(resp: CompareResponse, offerStore: Map<string,string>): OptionView[] // options primero (orden del servidor), luego pendingOptions
offerStoreMap(products: Product[]): Map<string,string>
summarizeComparison(views: OptionView[]): { bestSingle: OptionView | null; bestMulti: OptionView | null; differenceUsd: number | null; sentence: string }
```
`summarizeComparison` usa solo opciones completas. `differenceUsd = bestMulti.total − bestSingle.total` (en centavos). Frases: ambas ⇒ «Comprar todo en {tienda} cuesta {total}; repartir entre {tiendas} cuesta {total}. {Una sola tienda ahorra X | Repartir ahorra X | Cuestan lo mismo}.»; solo una clase ⇒ describe esa; ninguna completa ⇒ «Ninguna opción tiene todos los envíos confirmados; se muestran los subtotales.»

- [ ] Tests: añadir el mismo producto dos veces deja uno; las piezas propias nunca aparecen en `compareProductIds`; `partsSubtotal` del kit (60) + GPU (290) = 350 y con owned no cambia; `canCompare` con 6 piezas da el texto de 5; con la fixture `Machala|kit+gpu`, `bestSingle` total 377, `bestMulti` total 382, frase contiene «ahorra» y `differenceUsd === 5`; con `unknownShipping`, las opciones pendientes tienen `complete:false` y `totalUsd` nunca se lee.
- [ ] Implementar; tests en verde.

### Task 4: Cliente API (`api/guards.ts`, `api/mock.ts`, `api/client.ts`)

**Files:** Create `web/src/api/guards.ts`, `web/src/api/mock.ts`, `web/src/api/client.ts`; Test `web/src/api/client.test.ts`

**Interfaces — Produces:**
```ts
export class ApiClientError extends Error { code: string; status: number | null }
export interface ApiClient { search(r: SearchRequest, signal?: AbortSignal): Promise<SearchResponse>; compare(r: CompareRequest, signal?: AbortSignal): Promise<CompareResponse> }
createApiClient(cfg: { baseUrl: string; mode: 'mock' | 'live'; fetchImpl?: typeof fetch; mockDelayMs?: number }): ApiClient
export const api: ApiClient   // única lectura de import.meta.env
parseSearchResponse(x: unknown): SearchResponse    // lanza ApiClientError('INVALID_RESPONSE')
parseCompareResponse(x: unknown): CompareResponse  // normaliza pendingOptions/warnings ausentes a []
mockSearch(r: SearchRequest): SearchResponse; mockCompare(r: CompareRequest): CompareResponse
```
Mock: placa con «DDR4» ⇒ `machala`; placa sin `DDR` ⇒ `incompleteBoard`; consulta con gpu/gráfica/video ⇒ `gpu`; «64» ⇒ `empty`; ciudad ≠ Machala ⇒ `quito`; resto ⇒ `machala`. Compare por clave; si no existe ⇒ `ApiClientError('PRODUCT_NOT_FOUND', 404)`.
Errores en español: red ⇒ «No se pudo conectar con el servidor de ArmaPC.»; timeout 15 s ⇒ «El servidor tardó demasiado en responder.»; cuerpo `{error:{message}}` ⇒ ese mensaje; otro ⇒ «Error inesperado del servidor (HTTP n).»

- [ ] Tests: modo mock devuelve la fixture `machala` sin llamar a `fetch`; modo live hace `POST {baseUrl}/api/search` con JSON y `Content-Type`; 404 con cuerpo de error ⇒ `ApiClientError` con `code 'PRODUCT_NOT_FOUND'` y el mensaje del servidor; respuesta sin `products` ⇒ `INVALID_RESPONSE`; respuesta de compare sin `pendingOptions` ⇒ `[]`; oferta con `url` numérica ⇒ `INVALID_RESPONSE`.
- [ ] Implementar; tests en verde.

### Task 5: Sistema de diseño (Fase 1)

**Files:** Create `web/src/styles/tokens.css`, `web/src/styles/app.css`, `docs/frontend-direccion-visual.md`

- [ ] Tokens como variables CSS: color (superficie, texto, acento, tonos ok/bad/warn/neutral/info con pares fondo/texto AA), espaciado, tipografía, radios, sombras, foco. Nota breve de dirección visual.
- [ ] `app.css`: base móvil, rejilla de dos columnas desde 960 px (resultados | armado), `.visually-hidden`, `:focus-visible`, `min-height: 44px` en controles, `@media (prefers-reduced-motion: reduce)`.

### Task 6: Estado y componentes

**Files:** Create `web/src/state/useArmaPC.ts`, `web/src/components/{Badge,SearchForm,ProductCard,OfferList,BuildPanel,ComparisonView,ModeNotice}.tsx`, `web/src/App.tsx`; Test `web/src/App.test.tsx`

**Interfaces — Consumes:** todo lo anterior. **Produces:** `useArmaPC(client: ApiClient)` → `{ state, runSearch(r), addProduct, removeProduct, addOwned, removeOwned, runCompare(), setCity }`; los componentes reciben el cliente por prop desde `App` (`<App client={api} />`) para poder testear.

- [ ] Ejemplos seleccionables: «Machala: B760M DDR4 + 32 GB de RAM» (consulta «Vivo en Machala, tengo una B760M DDR4 y busco 32 GB de RAM», ciudad Machala, placa `B760M DDR4`) y «Placa sin generación DDR» (placa `B760M`).
- [ ] Tests de integración (cliente mock con `mockDelayMs: 0`): el ejemplo de Machala muestra 3 resultados, «2 × 16 GB» y «1 × 32 GB» en las tarjetas, «Incompatible» con el motivo DDR en la DDR5 y «Precio simulado»; abrir el kit lista 2 ofertas sin enlace de compra; añadir kit, buscar GPU, añadir GPU y comparar muestra «377» y «382» y la frase de ahorro; la placa propia no aparece en la petición de compare (espía en `compare`); en la búsqueda `gpu`, la oferta agotada muestra «Agotado» y la de C «Envío por confirmar» y ningún «Envío gratis»; `empty` muestra el estado sin resultados; un cliente que rechaza muestra el error en `role="alert"`; dos búsquedas con la primera resuelta después ⇒ se ve la segunda.
- [ ] Implementar; `npm test` y `npm run build` en verde.

### Task 7: Revisión, navegador y cierre

- [ ] Fase 3 (auditorías de la especificación) y correcciones.
- [ ] Fase 4: backend + `VITE_API_MODE=live`, recorrido a 375 × 812 y 1440 × 900 y con teclado; capturas en `docs/capturas/`.
- [ ] Fase 5: `CLAUDE.md`, instrucciones de inicio, informe.
