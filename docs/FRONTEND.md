# Contrato de integración

Base local: `http://127.0.0.1:3001`. JSON UTF-8. `GET /health` expone modo y adaptadores activos, sin consultar la tienda. Los campos del contrato original se conservan; los metadatos adicionales son aditivos.

## POST /api/search

```json
{"query":"32 GB de RAM","city":"Machala","ownedParts":[{"category":"motherboard","description":"B760M DDR4"}]}
```

Respuesta: `{ "mode": "demo", "products": [...] }` o modo `live`, nunca ambos. Cada producto:

| Campo | Tipo / significado |
| --- | --- |
| id | string; usarlo en compare, sin derivarlo del nombre |
| name, category | string; categorías ram/gpu/cpu/pc/unknown |
| mpn | string o null |
| compatibility | compatible / incompatible / unknown, dentro del alcance comprobado |
| reason | explicación legible; siempre mostrarla junto al estado |
| offers | lista de ofertas |
| manufacturer, attributes | evidencia adicional; desconocidos null |
| compatibilityDetails | checked y pending; una placa incompleta siempre tiene pendientes |
| matching | etiqueta same/different/uncertain, reasons y unknownAttributes; los grupos emitidos nunca agrupan different/uncertain. `source` (`rules`, `cache`, `remote`) dice quién decidió la agrupación y `requestId` es la referencia de AdaptionLabs cuando la hubo |

En `live`, el catálogo junta cuatro tiendas reales: compugamer, computron, tecnobytes y novicompu. Ninguna publica envío, así que `shippingUsd` es siempre `null`. Si una tienda no responde, sus ofertas faltan y `warnings` (tanto en search como en compare) incluye «No se pudo consultar la tienda <id>; los resultados no incluyen sus precios.». Dos ofertas de tiendas distintas forman un mismo producto cuando coinciden el fabricante y el MPN y ningún atributo conocido choca; en ese caso, `matching.reasons` dice «Fabricante y MPN coinciden; sin conflicto en los atributos conocidos.» y `unknownAttributes` lista lo que falta. Los procesadores se juntan por fabricante y modelo («Fabricante y modelo de procesador coinciden; …») y `mpn` sigue en `null`. `attributes.cooler` (aditivo, `boolean | null`) indica si el procesador trae disipador (box) o no (tray/OEM); caja y bandeja nunca se juntan.

`matchingDecisions` (aditivo) lista las decisiones sobre pares de ofertas de estos resultados: `{listingIds, label, source: rules|cache|remote|fallback, reason, requestId}`. `fallback` significa que AdaptionLabs no se consultó o falló (sin credenciales, 429, tiempo agotado, respuesta inválida) y el par quedó en `uncertain`. Ver `docs/adaptionlabs.md`.

Oferta: `{id, store, priceUsd, shippingUsd, inStock, checkedAt, url}`. Precio y envío son `number | null`, stock es `boolean | null`, fecha ISO 8601. `shippingUsd` es la cotización individual de esa oferta en la ciudad consultada: **no sumar estos valores para el carrito**. Usar compare para cotizar un pedido conjunto. `source` identifica la procedencia y `simulated` obliga a rotular precios demo. `imageUrl` (aditivo, `string | null`) es la foto que publica la tienda, siempre http(s); en demo es `null` y el frontend nunca muestra fotos de ofertas simuladas.

`intent`, `extractor` y `warnings` describen la interpretación de la consulta. `intent.model` (aditivo, `string | null`) es el modelo de CPU («Ryzen 5 8500G», «Core Ultra 5 225F») o el chipset de GPU («RTX 5060 TI») que nombra la consulta; cuando existe, solo se devuelven productos de ese modelo, y una RTX 5060 no incluye la 5060 Ti. Si la consulta nombra solo una familia de procesador sin número («ryzen 5», «core i5», «core ultra 7»), `intent.family` (aditivo) la recoge y se devuelven solo procesadores de esa familia. No ocultar las limitaciones indicadas. `compatible` para B760M DDR4 solo confirma DDR4, no una aprobación universal de la pieza.

Ejemplo completo generado y verificado por HTTP: [search.response.json](../examples/search.response.json). El ejemplo contiene el kit DDR4 con dos ofertas, un módulo único DDR4 y el kit DDR5 incompatible.

## POST /api/compare

```json
{"productIds":["ID_DEVUELTO_POR_SEARCH"],"city":"Machala"}
```

Una unidad por producto. No repetir IDs. Respuesta con `mode`, `options` y extensión `pendingOptions`:

```json
{
  "mode": "demo",
  "options": [{
    "offerIds": ["demo-kit-b", "demo-gpu-b"],
    "subtotalUsd": 367,
    "shippingUsd": 10,
    "totalUsd": 377,
    "shippingComplete": true,
    "stockComplete": true,
    "status": "purchasable",
    "pendingReasons": []
  }],
  "pendingOptions": []
}
```

Este fragmento ilustra una opción; las respuestas completas están en [compare.response.json](../examples/compare.response.json) y [compare.unknown-shipping.response.json](../examples/compare.unknown-shipping.response.json).

`options` contiene únicamente combinaciones con precio, stock y envío confirmados, ordenadas por total ascendente. Puede haber empates. `pendingOptions` se muestra en una sección separada, sin etiqueta «más barata». No está ordenada por precio. Si falta una tarifa, tanto `shippingUsd` como `totalUsd` son `null`; `shippingComplete=false`. Stock desconocido se informa con `stockComplete=false`. Un precio desconocido deja subtotal/total en null. `0` significa una cantidad confirmada, no falta de datos.

Resolver `offerIds` usando las ofertas de search. No asumir que la disponibilidad o el precio siguen iguales: compare puede refrescar el catálogo. No valida la compatibilidad del carrito porque ese endpoint no recibe ownedParts; el frontend debe conservar y mostrar las advertencias de search.

## Errores y límites

Formato: `{ "error": { "code": "...", "message": "...", "details": [] } }`; details solo existe cuando corresponde a validación.

| HTTP | Casos |
| --- | --- |
| 400 | JSON/campos inválidos, ciudad ausente, IDs duplicados, más de cinco productos |
| 404 | Producto desconocido o cuya identidad cambió; repetir búsqueda |
| 413 | JSON mayor de 32 KB |
| 422 | Más de 10000 combinaciones |
| 502 | Fuente no disponible; no se cambia de modo automáticamente |
| 500 | Error interno |

La ciudad se puede omitir en search si se infiere de la consulta; compare siempre la requiere. Los campos desconocidos en las solicitudes se rechazan. ownedParts admite hasta veinte elementos. query admite hasta 2000 caracteres.

Para desarrollo, configurar el proxy `/api` del frontend hacia `http://127.0.0.1:3001`; así no es necesario exponer claves ni habilitar CORS global.
