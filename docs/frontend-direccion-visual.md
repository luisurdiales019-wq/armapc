# ArmaPC web · Dirección visual

**Tema:** la placa de circuito. El verde de la máscara de soldadura es la marca, el fondo es papel serigrafiado (#F4F6F3) y el dorado de los contactos es el único acento. Nada de negro con neón ni de crema con terracota.

**Elemento memorable:** el formato del kit dibujado como módulos de memoria (DIMM) en cada tarjeta de RAM. Dos módulos de 16 GB se ven como dos barras; uno de 32 GB, como una sola. Es decoración que informa: explica de un vistazo por qué 1 × 32 GB y 2 × 16 GB son productos distintos. Todo lo demás es sobrio.

**Tipografía:** Archivo variable, en ancho semiexpandido, para títulos y para el formato del kit (con aire de ficha técnica). Atkinson Hyperlegible para el texto y los importes, porque distingue bien 1/l/I y 0/O. Las dos van autoalojadas (@fontsource), sin CDN.

**Estructura:** móvil primero en una sola columna: búsqueda, resultados y armado, con una barra fija «Mi armado» que salta al panel. Desde 960 px, resultados a la izquierda y armado fijo a la derecha. Texto alineado a la izquierda.

**Radios por jerarquía:** etiquetas 3 px (como serigrafía), controles 8 px, tarjetas 12 px, panel 16 px. Sombras planas de 1–2 px, sin difuminado.

**Reglas que se evitaron a propósito:** etiquetas en mayúsculas, metadatos unidos con «·», flechas en botones, fuente monoespaciada para datos, una sola tarjeta genérica para todo, animaciones de entrada. El único movimiento es la barra de carga, que se detiene con `prefers-reduced-motion`.

**Accesibilidad:** todas las parejas texto/fondo de las insignias superan 4,5:1 (mínimo 5,0:1, comprobado con script). Foco azul de 3 px, 7,7:1 sobre el fondo. Objetivos táctiles de 44 px como mínimo. Cada estado lleva texto visible e icono; el color nunca va solo.

Tokens: `web/src/styles/tokens.css` (primitivos → semánticos → de componente).

## Rediseño del 5 de diciembre de 2026

- **Portada como placa:** fondo verde con pistas y contactos dorados (SVG en `app.css`), titular grande y una sola barra de búsqueda (pieza, ciudad y «Buscar» en dorado). Debajo, atajos de búsqueda y los casos de ejemplo. «Ya tengo esta pieza» se pliega en un `<details>` y se abre solo cuando un ejemplo trae piezas.
- **Nuevo elemento memorable, la escalera de precios** (`OfferLadder`): una pista por tienda, de la más barata a la más cara, con largo proporcional al precio. La más barata termina en un contacto dorado con la insignia «Más barato», y debajo va «Ahorras … frente a la tienda más cara». Los módulos DIMM siguen en las tarjetas de RAM.
- **Tarjeta con foto** de la tienda (o un chip dibujado si no hay foto) y chips de datos clave. En móvil la foto queda junto al nombre y el resto ocupa todo el ancho.
- **Ordenar** (precio más bajo por defecto, más tiendas u orden de la búsqueda) y **«Solo con stock»**.
- **Nombres de tienda** comerciales (`storeName`): «Tienda Compugamer». Las tiendas demo A, B y C no cambian.
- «Falta comprobar» sigue visible sin abrir nada cuando la compatibilidad es «Sin verificar», como exige la prueba.

