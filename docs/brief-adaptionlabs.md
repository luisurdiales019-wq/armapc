# Claude Code · Conecta ArmaPC a la API de AdaptionLabs

Trabaja en el repositorio existente de ArmaPC. Implementa una conexión desde el backend que desarrolló Codex hasta la API oficial de AdaptionLabs. Quiero poder abrir la página, buscar un componente y comprobar que el servidor consultó a AdaptionLabs cuando necesitó decidir si dos tiendas venden exactamente la misma variante. La instalación final debe poder recuperar mi dataset por API sin que yo tenga que subir un JSONL a mano.

## Configura el acceso en el servidor

Inspecciona primero cómo arranca el backend, cómo carga las variables de entorno y dónde se agrupan las ofertas. Usa el cliente HTTP y la arquitectura existentes. Añade al archivo de ejemplo de configuración estas variables vacías y explica cómo configurarlas en desarrollo y en el despliegue:

- `ADAPTION_API_KEY`: clave privada de la cuenta.
- `ADAPTION_DATASET_ID`: identificador del dataset existente `pc_hardware_matching_es`. Si falta el ID y hay clave, búscalo por nombre exacto mediante la API de listado, recorriendo las páginas necesarias. Si hay varias coincidencias, muestra sus identificadores y pide que elija.
- `ADAPTION_MODEL`: identificador de un modelo o stack de inferencia disponible en mi cuenta. Verifica el identificador contra la API o configuración oficial. El ID del dataset identifica ejemplos, no un modelo entrenado.

Usa autenticación Bearer desde el servidor. Guarda la clave en el entorno local o en los secretos del despliegue. Exclúyela del repositorio, los registros, la respuesta HTTP y el bundle del navegador. No me pidas pegarla en el chat.

## Sincroniza y verifica mi dataset

Implementa un comando de sincronización que consulte los metadatos y descargue los ejemplos desde estas rutas oficiales, con base `https://api.prod.adaptionlabs.ai`:

- `GET /api/v1/datasets/{dataset_id}`
- `GET /api/v1/datasets/{dataset_id}/download?fileFormat=jsonl`

Lee el formato que realmente devuelve la API. En un Instruction Dataset inventado, busca `enhanced_prompt` y `enhanced_completion`. Conserva la fila y la etiqueta originales, valida el JSON de la respuesta y audita cada par. Registra las correcciones con motivo y fuente cuando dependan de especificaciones del fabricante. Deja pendientes las identidades sin evidencia suficiente. Guarda la última copia válida y reemplázala solo al completar y validar la nueva descarga. Repetir el comando debe dar el mismo resultado sin duplicar filas. Informa el número real de filas y cuántas quedaron corregidas o pendientes. La sincronización se hace aparte de las búsquedas del comprador.

## Usa AdaptionLabs al comparar ofertas

1. Conecta el servicio al flujo de búsqueda que ya usa la página. Filtra primero los pares candidatos por categoría y modelo. Resuelve las diferencias verificables con reglas, como DDR4 frente a DDR5 o 2 × 16 GB frente a 1 × 32 GB.
2. Para un par plausible que las reglas no resuelvan, llama desde el backend a `POST /api/v1/responses` con el modelo configurado. Envía las dos fichas como datos de catálogo y una selección breve de ejemplos revisados relevantes para esa categoría. Reserva aparte los ejemplos de evaluación. Pide una respuesta JSON con `label` (`same`, `different` o `uncertain`) y `reason` breve en español. Valida la respuesta antes de usarla.
3. Agrupa las ofertas solo si el resultado es `same` y los atributos decisivos son coherentes. Conserva los precios, enlaces, disponibilidad y envíos de cada tienda. Ante contradicciones o evidencia insuficiente, deja las ofertas separadas. Las etiquetas revisadas sirven para identificar productos; los precios provienen de las tiendas.
4. Evita repetir llamadas para el mismo par aunque llegue en orden inverso. Invalida la caché si cambian las fichas, el modelo o los ejemplos de referencia. Aplica un tiempo de espera y un límite de llamadas por búsqueda. Si faltan credenciales, llega un 429 o falla el proveedor, conserva la búsqueda con reglas locales y deja las comparaciones sin resolver en `uncertain`. Registra qué decisión vino de reglas, caché o inferencia remota.
5. Usa el dataset existente y un modelo disponible en la cuenta. Este encargo cubre sincronización e inferencia; mantén fuera del flujo la creación de datasets nuevos y los trabajos de entrenamiento.

## Comprueba que la conexión funciona

- Ejecuta la sincronización real si tienes acceso. Muestra el nombre del dataset recibido, el total de filas leídas y la hora de la última sincronización correcta.
- Haz una búsqueda desde el frontend con dos fichas de prueba de un mismo kit DDR4 redactadas de forma distinta. Elige un par que llegue de forma natural a la rama de inferencia. Verifica que se ejecutó una llamada real, qué etiqueta devolvió y qué hizo la página con esas ofertas. Usa una referencia de solicitud si el proveedor la devuelve. Una respuesta simulada solo valida la prueba local.
- Añade una prueba de regresión para el error encontrado en el dataset: dos fichas anuncian un Ryzen 9 7950X3D con MPN `100-100001277WOF`. Ese código corresponde al Ryzen 9 9950X. El sistema debe devolver `uncertain` y mantener las ofertas separadas hasta aclarar el conflicto.
- Prueba también un error de autenticación y una respuesta inválida con simulaciones locales. Verifica que el comprador pueda seguir usando el comparador.
- Entrega los cambios implementados, las variables necesarias, los comandos exactos para sincronizar y arrancar ArmaPC, y los resultados de las pruebas. Si faltan credenciales o acceso al modelo, indica exactamente qué comprobación en vivo quedó pendiente y cómo repetirla una vez configurado.

## Referencias oficiales

[API de descarga de datasets](https://docs.adaptionlabs.ai/api/resources/datasets/methods/download) · [API de inferencia](https://docs.adaptionlabs.ai/api/resources/responses/methods/create) · [Claves de API](https://adaptionlabs.ai/app/settings?tab=api_keys) · [AMD Ryzen 9 9950X](https://www.amd.com/en/products/processors/desktops/ryzen/9000-series/amd-ryzen-9-9950x.html)
