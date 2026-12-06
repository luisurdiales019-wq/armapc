# ArmaPC

Compara precios de piezas de PC entre tiendas de Ecuador, junta la misma pieza aunque cada tienda la nombre distinto y te dice si encaja con lo que ya tienes. Precios en USD.

![Portada de ArmaPC con la tarjeta del Ryzen 5 8500G y sus precios en tres tiendas](docs/devpost/thumbnail.png)

## Qué hace

- **Lee en vivo cuatro tiendas:** Compugamer, Computron y Tecnobytes (WooCommerce) y Novicompu (VTEX).
- **Reconoce cada producto** como memoria RAM, tarjeta gráfica o procesador a partir de su título.
- **Junta la misma pieza de varias tiendas** en una sola tarjeta, con los precios ordenados del más barato al más caro y el ahorro frente a la tienda más cara.
- **Revisa la compatibilidad** con las piezas que ya tienes. Con una placa B760M DDR4, una memoria DDR5 aparece como incompatible y explica por qué.
- **Arma una lista de compra** y compara dónde comprar todo junto.
- **No inventa datos:** si una tienda no publica el envío, lo dice, y solo muestra un total cuando cada número está confirmado.

## Cómo decide que dos ofertas son el mismo producto

1. **Reglas con evidencia.** Dos ofertas se juntan si coinciden el fabricante y el número de parte (MPN), o el fabricante y el modelo del procesador. Nunca se juntan si un dato conocido choca, como DDR4 contra DDR5 o un procesador con disipador contra uno sin él.
2. **AdaptionLabs para los casos dudosos.** Cuando las reglas no alcanzan, el servidor consulta un modelo de [AdaptionLabs](https://adaptionlabs.ai) con ejemplos revisados de un dataset propio. Solo se juntan las ofertas si responde `same`.
3. **Ante la duda, separadas.** Sin clave, con un error o con una respuesta poco clara, las ofertas quedan separadas y la búsqueda sigue funcionando.

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `src/` | API en Node.js, TypeScript y Express 5 |
| `src/adapters/` | Un adaptador por plataforma de tienda y el clasificador de títulos |
| `src/adaption/` | Cliente de AdaptionLabs, sincronización del dataset y caché de decisiones |
| `tests/` | Pruebas del backend (`node:test`) |
| `web/` | Interfaz en React 19, TypeScript y Vite |
| `docs/` | Contrato de la API, diseño y notas de integración |
| `examples/` | Peticiones y respuestas reales de la API |

## Ejecutar

Requiere Node.js 22 o posterior.

**API** (desde la raíz):

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

La API queda en `http://127.0.0.1:3001`. Por defecto arranca en modo demo, con tiendas ficticias y sin red.

**Web** (desde `web/`):

```powershell
npm ci
npm run dev
```

La web queda en `http://localhost:5173`. Sin más configuración usa datos de ejemplo grabados.

### Con las tiendas reales

1. En `.env`, cambia `MODE=demo` por `MODE=live` y reinicia la API. La primera carga del catálogo tarda alrededor de un minuto.
2. Arranca la web apuntando a la API:

```powershell
$env:VITE_API_MODE='live'; npm run dev
```

Demo y live nunca se mezclan. Si una tienda falla, las demás siguen respondiendo y la respuesta lo avisa; solo hay error si fallan todas.

### AdaptionLabs (opcional)

Agrega `ADAPTION_API_KEY` y `ADAPTION_MODEL` en `.env`. Los pasos completos están en [docs/adaptionlabs.md](docs/adaptionlabs.md). La clave vive solo en el servidor: nunca aparece en respuestas, registros ni en el navegador.

## Pruebas

```powershell
npm test; npm run typecheck      # backend
cd web; npm test; npm run build  # frontend
```

`npm run smoke:live` consulta las tiendas reales y guarda el resultado en `examples/live-check.json`.

## API

- `POST /api/search` con `{query, city, ownedParts}` devuelve los productos con sus ofertas por tienda y su compatibilidad.
- `POST /api/compare` con `{productIds, city}` devuelve las combinaciones de compra, de la más barata a la más cara.

El contrato completo está en [docs/FRONTEND.md](docs/FRONTEND.md).

## Límites conocidos

- Ninguna de las cuatro tiendas publica el costo de envío, así que en modo live el envío siempre figura como «por confirmar».
- El número de parte solo se reconoce en títulos de Kingston, Adata, Corsair, Crucial y tarjetas Asus. Muchos productos quedan con una sola oferta.
- La compatibilidad comprueba la generación DDR de la memoria. Socket, fuente y dimensiones quedan pendientes.
- Los precios son los publicados por cada tienda al momento de la consulta. No incluyen cargos de checkout.

## Créditos

Hecho con ayuda de Codex (backend inicial) y Claude Code.
