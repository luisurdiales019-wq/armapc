# Modo live con varias tiendas reales

Fecha: 2026-12-05. Estado: borrador para aprobación (revisado por un builder; decisiones
del usuario: tiendas encontradas, catálogo completo, juntar por fabricante + MPN).

## Intención

Hoy `MODE=live` solo lee Compugamer, así que ArmaPC no puede comparar nada real: cada
producto tiene una sola oferta. El objetivo es que live lea varias tiendas ecuatorianas
a la vez, para que el agrupado por producto, las ofertas y `compare` muestren precios
reales de distintas tiendas.

## Tiendas (elegidas por el usuario)

| id | Plataforma | Base | Productos (5-dic-2026) |
|---|---|---|---|
| `compugamer` | WooCommerce Store API | `https://www.compugamer.com.ec` | 243 |
| `computron` | WooCommerce Store API | `https://computron.com.ec` | 1163 |
| `tecnobytes` | WooCommerce Store API | `https://www.tecnobytesec.com` | 225 |
| `novicompu` | VTEX catálogo público | `https://www.novicompu.com` | 2999 (tienda general: licores, juguetes, etc.) |

Ninguna publica costo de envío: `shippingCents` devuelve `null` en las cuatro.

## Objetivos

- Live lee el catálogo **completo** de las cuatro tiendas (enfoque B, elegido por el usuario)
  y clasifica cada producto como `ram`, `gpu`, `cpu` o lo descarta, **solo por el título**.
- Una tienda caída no tumba la búsqueda: se muestran las demás y se avisa en `warnings`.
- Agregar otra tienda WooCommerce es una entrada de configuración, sin código nuevo.

## No objetivos

- Envío real de cada tienda (sigue `null` → «Envío por confirmar»).
- Nombres comerciales de tienda en la UI (se sigue mostrando el `id`: «Tienda computron»).
- Usar las categorías propias de cada tienda (enfoque A, descartado por el usuario).
- Juntar ofertas por atributos del título sin MPN (opción 3, descartada por el usuario:
  arriesgaría unir kits que solo difieren en color o RGB). Esos pares siguen yendo a AdaptionLabs.
- Variantes: productos `variable` (WooCommerce) o con varios SKU (VTEX) se descartan, como hoy.

## Anti-objetivos (fallaría aunque "funcione")

- Mezclar demo y live, o rellenar una tienda caída con datos demo.
- Clasificar mal de forma visible: una microSD, un pendrive, una laptop o un procesador
  con «DDR4» en el título mostrados como RAM.
- Mostrar envío desconocido como gratis.
- Que una tienda lenta o caída haga fallar toda búsqueda con 502.

## Restricciones

- Contrato API estable; solo cambios aditivos (CLAUDE.md). Discrepancias nuevas en
  `docs/api-discrepancias.md`.
- `compare` usa la misma foto del catálogo que la búsqueda; los ids de grupo deben coincidir.
- WooCommerce Store API: `per_page` máx. 100, cabecera `x-wp-totalpages`. Computron necesita
  12 páginas (hoy el límite es 10).
- VTEX `/api/catalog_system/pub/products/search`: máx. 50 por petición y `_from` ≤ 2500
  (pedir `_from=2600` devuelve 400). Precios en decimal (`72`, `145.5`), no en centavos.
- Los `robots.txt` no bloquean las rutas de API usadas. Identificarse con
  `User-Agent: ArmaPC/1.0 (catalog comparison)` y no lanzar ráfagas.

## Enfoques considerados

- **A. Solo categorías de componentes de cada tienda.** Pocas peticiones; la categoría la da
  la tienda. Requiere mantener ids de categoría por tienda. Descartado por el usuario.
- **B. Catálogo completo + clasificación por título (elegido).** Sin configuración de
  categorías; más peticiones (~85 por recarga) y reglas de título más exigentes.
- **C. Buscar en cada tienda con la consulta del usuario.** Descartado: rompe `compare`, que
  reconstruye grupos desde una foto estable del catálogo.

## Diseño

### 1. Clasificador de títulos compartido (`src/adapters/titles.ts`)

Sale de `compugamer.ts` la lógica de título y se generaliza:

- `classifyTitle(name): 'ram'|'gpu'|'cpu'|null`, con orden y exclusiones explícitas:
  1. Descartar si es equipo o accesorio: laptop/portátil **como producto** (no «SODIMM para
     laptop», que sigue siendo RAM), PC/computadora/all-in-one, kit
     combinado (CPU+placa+RAM), microSD/tarjeta de memoria/SD, pendrive/USB, disco/SSD,
     cooler/disipador, soporte, cable.
  2. `cpu` si empieza o contiene «Procesador» / Ryzen / Core i3-i9 / Core Ultra / Celeron /
     Pentium / Athlon como producto principal. Va **antes** que RAM porque los títulos de
     CPU mencionan «DDR4».
  3. `gpu` si es tarjeta de video/gráfica o contiene RTX/GTX/RX + número / Radeon / Arc.
  4. `ram` si menciona memoria RAM, o DDR3/4/5 junto con DIMM/UDIMM/SODIMM/GB
     (cubre «DDR4 Udimm 3200 Mhz 16GB…» de Novicompu y «Memoria Udimm 16GB DDR5…» de Computron).
- `titleAttributes(name, category)` y `titleMpn(name, brand)`: la extracción actual
  (kit, capacidad, tipo, velocidad, CL, formato, RGB, chipset, VRAM, MPN por marca),
  sin cambios para títulos de Compugamer.
- *Decisión de Claude:* el clasificador es más amplio que el prefijo actual, así que
  Compugamer mostrará algunos productos que hoy oculta. Es intencional (más cobertura);
  la regresión se exige en la extracción de atributos, no en el conjunto visible.
- Se prueba con una tabla de títulos reales de las cuatro tiendas, incluidos falsos
  positivos conocidos.

### 2. Adaptador WooCommerce genérico (`src/adapters/woocommerce.ts`)

- `new WooCommerceAdapter({id, baseUrl, maxPages = 30}, fetcher)`.
- Pagina `per_page=100` en serie hasta `x-wp-totalpages`; si supera `maxPages`, falla esa
  tienda con mensaje claro (no se trunca en silencio).
- `normalizeWooCommerce(raw, checkedAt, storeId, source)` = el `normalizeCompugamer` actual
  con id `<storeId>-<productId>` y el clasificador compartido.
- `CompugamerAdapter` y `normalizeCompugamer` quedan como envoltorios finos para no romper
  tests ni ids existentes (`compugamer-<id>`).

### 3. Adaptador VTEX (`src/adapters/vtex.ts`)

- Para sortear el tope de 2500, lee el árbol `GET /api/catalog_system/pub/category/tree/1`
  y pagina cada categoría de primer nivel con `fq=C:/<id>/`, 50 por petición. Si una
  categoría de primer nivel pasa de 2500, baja a sus hijas.
- Desduplica por `productId` (un producto puede estar en varias categorías).
- Normaliza: solo productos con un único SKU; `items[0].sellers` → vendedor por defecto
  (`sellerDefault` o el primero); precio `Math.round(Price*100)` si es finito y > 0,
  si no `null`; `inStock` = `IsAvailable && AvailableQuantity>0`, `false` si no;
  url = `link`; marca = `brand`; id `novicompu-<productId>`. `productReference` no es MPN.
- Moneda: la tienda opera en USD; se asume USD (VTEX no lo repite por producto).

### 4. Catálogo tolerante a fallos (`src/catalog.ts`)

- `Promise.allSettled` por adaptador. Si **todas** fallan → 502 `CATALOG_UNAVAILABLE` como hoy.
- *Decisión de Claude — refresco en segundo plano:* una búsqueda nunca espera una descarga
  salvo la primera de todas. Al vencer `CATALOG_TTL_MS` se sigue sirviendo la foto anterior
  mientras se descarga la nueva; al terminar, se reemplaza de golpe. Así la búsqueda no
  choca con el timeout de 15 s del frontend (`web/src/api/client.ts`).
- Cada tienda guarda su última descarga buena. Si una tienda falla al refrescar, se conserva
  su última foto hasta 30 min (su `checkedAt` muestra la antigüedad real); pasado eso, sale
  del catálogo y entra en `unavailableStores: string[]`.
- *Decisión de Claude — ids que cambian:* los ids de grupo solo cambian cuando se
  reemplaza la foto (como mucho una vez por TTL). `compare` mantiene el comportamiento
  actual: 404 `PRODUCT_NOT_FOUND` y el frontend pide repetir la búsqueda. No se versionan fotos.
- `search` y `compare` agregan a `warnings` (campo existente):
  «No se pudo consultar la tienda X; los resultados no incluyen sus precios.»
- Las tiendas descargan en paralelo entre sí; dentro de una tienda, páginas en serie
  (cortesía), timeout 15 s por petición.
- En live, el servidor precarga el catálogo al arrancar. Si llega una búsqueda antes de que
  termine la primera descarga, espera; es el único caso en que una búsqueda espera.

### 5. Configuración y documentación

- `createService('live')` arma los cuatro adaptadores desde una lista en
  `src/adapters/stores.ts`.
- `/health` ya lista `stores`; no cambia.
- Actualizar `.env.example` (comentario de live), `CLAUDE.md`, `docs/FRONTEND.md` (warning de
  tienda caída) y `docs/api-discrepancias.md`.
- Frontend: sin cambios obligatorios; el warning ya se muestra. Recapturar fixtures no es necesario
  (son de demo).

### 6. Juntar el mismo producto entre tiendas: fabricante + MPN (elegido por el usuario)

Problema: hoy `matchProducts` (`src/matching.ts`) solo devuelve `same` si se conocen
fabricante, MPN **y** todos los atributos de variante (en RAM: ECC, buffered, voltaje, color…).
Los títulos nunca traen esos datos, así que en live ninguna oferta se junta con otra.

Regla nueva en `matchProducts`, aplicada después de las contradicciones de referencia
(`referenceConflicts`) y de los conflictos:

- Si ambos tienen fabricante y MPN conocidos e iguales (con `normalize`), la categoría
  coincide y **ningún atributo conocido en ambos choca**, el par es `same` aunque falten
  atributos. Razón: «Fabricante y MPN coinciden; sin conflicto en los atributos conocidos.»
  `unknownAttributes` sigue listando lo que falta.
- Un atributo conocido distinto (DDR4 contra DDR5, 16 contra 32 GB) sigue dando `different`.
- Sin MPN en alguno de los dos → comportamiento actual (`uncertain`, y si es par plausible,
  AdaptionLabs).
- El id de grupo de un grupo confirmado por MPN se calcula con
  `[fabricante, MPN, categoría]` normalizados, no con los atributos, para que no cambie según
  qué tienda quede primera.
- Aplica también en demo. Los grupos demo no cambian: los kits demo con MPN ya tenían todos
  los atributos y `demo-ram16-c` no tiene MPN, así que ese par sigue llegando a inferencia.
- El MPN solo se reconoce con las reglas por marca de `titleMpn` (hoy Kingston, Adata y
  Corsair); el SKU de la tienda y el `productReference` de VTEX **no** son MPN.

### 7. AdaptionLabs

Con más tiendas habrá más pares `uncertain` entre tiendas; el tope
`ADAPTION_MAX_CALLS_PER_SEARCH` ya limita las llamadas. Los pares que ahora se confirman por
MPN dejan de llegar a inferencia. Sin cambios en `src/adaption/`.

## Pruebas (sin red; `fetch` falso)

- Tabla del clasificador: títulos reales por tienda y falsos positivos (microSD, pendrive,
  laptop, PC armada, procesador con DDR4, kit CPU+placa+RAM, cooler).
- WooCommerce: paginación hasta `x-wp-totalpages`, fallo al superar `maxPages`, ids por tienda.
- VTEX: división por categoría, desduplicado, precio decimal → centavos, SKU múltiple
  descartado, stock.
- Catálogo: una tienda falla → resultados de las demás + warning; todas fallan → 502;
  la foto parcial expira antes.
- Matching: mismo fabricante + MPN en dos tiendas con atributos faltantes → un grupo con dos
  ofertas; mismo MPN pero DDR4 contra DDR5 → separados; MPN distinto → separados;
  sin MPN → sigue `uncertain`; el id de grupo no depende del orden de las tiendas.
- Regresión: los tests actuales de Compugamer, demo y AdaptionLabs siguen pasando (el par
  `demo-ram16-b`/`demo-ram16-c` sigue llegando a inferencia).
- Verificación manual: con `MODE=live`, buscar un kit Kingston/Adata/Corsair que vendan dos
  tiendas muestra un producto con ofertas de ambas, y una búsqueda de RAM DDR4 muestra
  resultados de más de una tienda.

## Decisiones dejadas al builder

- Expresiones regulares exactas del clasificador, guiadas por la tabla de pruebas.
- Concurrencia exacta dentro de VTEX (en serie o 2 a la vez) si la precarga tarda demasiado.
- Texto final de los warnings, en el tono de los existentes.

## Anexo (2026-12-05): procesadores por modelo y más números de parte

Decisión del usuario, tomada después de la prueba en vivo: hoy solo 6 títulos traen MPN y ningún producto se juntaba entre tiendas, mientras que el mismo procesador aparece en varias.

- **CPU por modelo:** dos procesadores son `same` cuando coinciden el fabricante y el modelo
  (`cpuModel`: «Ryzen 7 8700F», «Core i5-14400», «Core Ultra 5 225F») y ningún atributo
  conocido choca. Razón: «Fabricante y modelo de procesador coinciden; sin conflicto en los
  atributos conocidos.» Un modelo distinto da `different`. El modelo no se publica como `mpn`:
  la UI lo mostraría como «MPN».
- **Atributo `cooler` (aditivo):** vale `true` si el título dice «incluye disipador/cooler», «con
  disipador» o «box»; `false` si dice «no incluye / sin disipador o cooler», «tray» u «OEM»; y
  `null` si no dice nada. Caja contra bandeja nunca se juntan. Si uno de los dos títulos no
  lo dice, sí se juntan (riesgo aceptado).
- **Clasificación:** «CPU …» es una PC armada, no un procesador, y un procesador que «solo se vende
  con PC armada» se descarta.
- **Más familias de MPN:** Kingston `KVR`/`KCP` (además de `KF`), Crucial `CT`/`CB` y Asus
  `DUAL|PRIME|TUF|ROG-RTX…`. Se quitan los espacios internos («KVR56U46BS8-  16»).
- **Ids:** un grupo de procesadores confirmado por modelo usa la identidad
  `['cpu-model', fabricante, modelo]`. Los ids demo no cambian porque `cooler` se omite de la
  identidad mientras es `null`.
