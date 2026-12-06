# ArmaPC y AdaptionLabs

El backend consulta a AdaptionLabs cuando necesita decidir si dos tiendas venden exactamente la misma variante y las reglas locales no bastan. El dataset `pc_hardware_matching_es` se descarga por API, nunca subiendo un JSONL a mano.

## Variables

Todas se leen solo en el servidor. La clave nunca llega al navegador, a los registros ni a las respuestas HTTP.

| Variable | Uso |
| --- | --- |
| `ADAPTION_API_KEY` | Clave privada de la cuenta, en [Claves de API](https://adaptionlabs.ai/app/settings?tab=api_keys). Sin ella, ArmaPC funciona solo con reglas locales. |
| `ADAPTION_DATASET_ID` | ID del dataset `pc_hardware_matching_es`. Si falta, la sincronización lo busca por nombre exacto en todas las páginas del listado. |
| `ADAPTION_MODEL` | Modelo o stack disponible para tu clave: un `id` de `GET /api/v1/models` o `stack/<slug>` de `GET /api/v1/stacks`. El ID del dataset identifica ejemplos, no un modelo. |
| `ADAPTION_TIMEOUT_MS` | Tiempo máximo por llamada. Por defecto, 8000. |
| `ADAPTION_MAX_CALLS_PER_SEARCH` | Llamadas de inferencia máximas por búsqueda. Por defecto, 3. |
| `ADAPTION_MAX_OUTPUT_TOKENS` | Tokens máximos de la respuesta. Por defecto, 1200. Los modelos que razonan gastan unos 250 antes de escribir el JSON. |

`npm run adaption:models` lista los modelos y stacks que tu clave puede usar.

### Qué modelo elegir

Medido el 4 de diciembre de 2026 con la petición real del matcher: instrucciones, cuatro ejemplos del dataset y el par de 16 GB.

| Modelo | Tiempo | Resultado |
| --- | --- | --- |
| `gemma-4-31b-it` | 0,9 s | `same` |
| `glm-5.3-flash` | 5,6 s | `same` |
| `deepseek-v4-flash` | 7,2 s | `uncertain` (más conservador: la ficha B no trae MPN) |
| `glm-5.2` | 10,6 s | `same`; supera el tiempo de espera por defecto de 8 s |
| `qwen3.5-397b`, `qwen3.8-27b` | — | Agotan el límite de tokens razonando y no llegan a responder |

El comprador espera a esta llamada en cada búsqueda que no esté en caché. Un modelo lento solo funciona si subes `ADAPTION_TIMEOUT_MS`.

**En desarrollo**, copia `.env.example` a `.env` y rellena esas líneas. `.env` está excluido del repositorio.

**En el despliegue**, crea las mismas variables como secretos del entorno del servidor, no en el build del frontend. Nunca uses prefijos `VITE_` para ellas.

## Sincronizar el dataset

```powershell
npm run adaption:sync
```

El comando hace todo lo siguiente:

1. Resuelve el ID del dataset. Si hay varios datasets con el mismo nombre, lista sus IDs y se detiene para que elijas uno en `ADAPTION_DATASET_ID`.
2. Lee los metadatos con `GET /api/v1/datasets/{id}` y descarga `GET /api/v1/datasets/{id}/download?fileFormat=jsonl`.
3. Lee `enhanced_prompt` y `enhanced_completion` (datasets inventados) o las columnas configuradas, valida cada línea y audita cada par:
   - **Corregida:** la etiqueta contradice una ficha oficial del fabricante. La fila conserva la etiqueta original y guarda el motivo y la fuente.
   - **Pendiente:** no hay etiqueta reconocible, o un `same` no tiene un MPN que lo respalde.
   - **Evaluación:** una de cada cinco filas, elegida de forma determinista. Nunca se envía como ejemplo.
4. Guarda la copia en `data/adaption/<id>/`. Solo reemplaza la anterior si todo lo anterior salió bien. Repetirlo da el mismo `rows.jsonl`, sin filas duplicadas.
5. Comprueba que `ADAPTION_MODEL` existe y está activo.

El resumen muestra:

- el nombre del dataset y las filas leídas;
- las filas guardadas, las corregidas, las pendientes y las de evaluación;
- el resultado de la verificación del modelo;
- la hora de la última sincronización correcta.

## Cómo se decide si dos ofertas son el mismo producto

1. **Reglas locales.** Fabricante, MPN y atributos de la variante. Una diferencia verificable, como DDR4 frente a DDR5 o 2 × 16 GB frente a 1 × 32 GB, separa las ofertas sin consultar a nadie. Un MPN que pertenece a otro modelo deja el par en `uncertain`: es el caso del Ryzen 9 7950X3D con el MPN del Ryzen 9 9950X.
2. **Pares plausibles sin resolver.** Misma categoría y modelo, sin contradicciones. Van a `POST /api/v1/responses` con:
   - las dos fichas, sin precios;
   - hasta cuatro ejemplos revisados de esa categoría;
   - `temperature: 0` y `store: false`.

   La respuesta debe ser JSON con `label` y `reason`, y se valida antes de usarla.
3. **Agrupación.** Solo con `same`. Cada tienda conserva su precio, enlace, stock y envío.
4. **Caché.** En memoria, igual para el par en cualquier orden. Cambia si cambian las fichas, el modelo o los ejemplos. La comparación de carritos usa solo la caché, para mantener los mismos IDs de producto.
5. **Fallos.** Sin credenciales, con un 429 (pausa de 60 s), un tiempo agotado o una respuesta inválida, el par queda en `uncertain` y la búsqueda sigue con reglas locales.

Cada búsqueda devuelve `matchingDecisions`, con el origen de cada decisión: `rules`, `cache`, `remote` o `fallback`. Cuando lo hay, incluye el `requestId` de AdaptionLabs. El servidor registra una línea por decisión, por ejemplo `[adaption] remote same demo-ram16-b ~ demo-ram16-c request=resp_…`. En la web, la tarjeta indica cuándo AdaptionLabs confirmó la agrupación y muestra la referencia.

## Probarlo desde la página

1. Arranca el backend (`npm run dev`) y la web en modo live (`cd web; $env:VITE_API_MODE='live'; npm run dev`).
2. Busca «16 GB de RAM» en Machala. El catálogo demo tiene el mismo kit DDR4 de 2 × 8 GB redactado de dos formas; la ficha de la tienda C no trae MPN, latencia ni color. Las reglas no pueden confirmarlo y el par llega a la inferencia.
3. Con credenciales válidas, la tarjeta muestra una sola pieza con dos ofertas y el aviso de AdaptionLabs. Sin credenciales, aparecen dos tarjetas separadas.

Capturas: `docs/capturas/adaptionlabs/`. La de «simulación local» usa un servidor falso en `localhost` y solo valida el flujo local.
