# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

ArmaPC compares PC components sold in Ecuador (USD). Two apps share this folder:

- **Backend** (repository root: `src/`, `tests/`, `scripts/`): Express 5 + TypeScript API originally written by Codex. On 2026-12-04 the user authorized Claude Code to modify it for the AdaptionLabs integration (`docs/brief-adaptionlabs.md`). Keep the existing contract stable (fields are additive only) and keep recording contract mismatches in `docs/api-discrepancias.md`.
- **Frontend** (`web/`): React 19 + TypeScript + Vite UI in Spanish, consuming that API.

The repository is public on GitHub; `.env`, `data/adaption/` and `docs/video/` are git-ignored and must never be committed.

## Commands

Backend (run from the repository root, Node ≥ 22):

```powershell
npm ci; Copy-Item .env.example .env   # first time
npm run dev          # API on http://127.0.0.1:3001, MODE=demo by default (fixtures, no network)
npm test             # node:test via tsx; single file: npx tsx --test tests/backend.test.ts
npm run typecheck; npm run build
npm run demo         # spins temporary servers, regenerates examples/*.json
```

`MODE=live` in `.env` reads the full public catalogs of four stores (`src/adapters/stores.ts`): Compugamer, Computron and Tecnobytes (WooCommerce Store API) and Novicompu (VTEX). Design: `docs/superpowers/specs/2026-12-05-multitienda-live-design.md`.

- Every product is classified as `ram`, `gpu` or `cpu` from its title only (`src/adapters/titles.ts`). The table in `tests/titles.test.ts` holds real titles and known false positives. Add a row before changing a rule.
- Demo and live never mix. A store that fails is left out and `warnings` says so. Its last good download is kept for up to 30 minutes, and a store that takes more than 120 s counts as failed. A 502 happens only if every store fails.
- An expired catalog is served while a background refresh runs. The server preloads the catalog at startup in live mode, and the first load takes about a minute.
- Offers from different stores join when manufacturer and MPN match and no known attribute conflicts (`matchProducts`). MPNs are recognized only for the brand families in `titleMpn` (Kingston, Adata, Corsair, Crucial, Asus GPUs); a store SKU is never an MPN. CPUs join by manufacturer + model (`cpuModel`) unless `attributes.cooler` conflicts (box vs tray). A query that names a CPU model or GPU chipset (`intent.model`) returns only that model.
- `npm run smoke:live` (network) writes `examples/live-check.json` with offers per store.

AdaptionLabs (`src/adaption/`, setup in `docs/adaptionlabs.md`):

```powershell
npm run adaption:sync                         # needs ADAPTION_API_KEY; writes data/adaption/<dataset_id>/ (git-ignored)
npx tsx --test tests/adaption.test.ts         # matcher, sync and audit tests (no network; fake fetch)
```

- `matching.ts` decides with rules first: known attribute conflicts, then MPN-vs-model contradictions from `adaption/references.ts`. Only plausible `uncertain` pairs (`isCandidatePair`) inside the current search's results reach `RemoteMatcher` (`POST /api/v1/responses`).
- `compare` uses `matcher.cacheOnly()`, so it rebuilds the same groups and product ids the search returned. Never let compare call the API.
- Every failure (no key, 429, timeout, invalid JSON) becomes an `uncertain` "fallback" decision, so offers stay separate and the search keeps working. The key must never appear in errors, logs or responses (tests check this).
- The demo catalog's `demo-ram16-b` and `demo-ram16-c` pair (search «16 GB de RAM») is the one that naturally reaches inference.

Frontend (run from `web/`):

```powershell
npm ci
npm run dev          # http://localhost:5173; mock mode unless VITE_API_MODE=live
npm test             # vitest run (jsdom + Testing Library)
npx vitest run src/lib/compare.test.ts -t "summarizeComparison"   # single test
npm run build        # tsc -b && vite build
npm run capture      # needs the backend running in demo mode; rewrites src/api/fixtures/*.json
```

- To use the real API: start the backend, then `$env:VITE_API_MODE='live'; npm run dev`. Vite proxies `/api` to `127.0.0.1:3001` (override with `ARMAPC_BACKEND_URL`). The backend has no CORS by design, so a non-empty `VITE_API_BASE_URL` pointing to another origin needs CORS or a server-side proxy.
- Vite 8 refuses to start a second dev server for the same project. Stop the other one first.
- If vitest reports "failed to find the current suite" from Git Bash, run it from PowerShell or cd using a lowercase `c:/` path.

## API contract

The source of truth is `docs/FRONTEND.md`, plus real responses in `examples/`. Key rules the UI depends on:

- **Search:** `POST /api/search {query, city, ownedParts}` returns `{mode: 'demo'|'live', products, warnings}`. Each product has `compatibility` (`compatible|incompatible|unknown`, scoped to what was checked), `reason`, `compatibilityDetails.pending` and `offers`.
- **Offer shipping:** `offer.shippingUsd` is a quote for that offer alone and must never be summed for a cart. `null` means unknown; `0` means confirmed free.
- **Compare:** `POST /api/compare {productIds, city}` takes at most 5 ids, with no duplicates. `options` holds only fully confirmed combinations sorted by total. Combinations with unknown shipping, stock or price go to `pendingOptions`, with `totalUsd: null`.
- **Errors:** `{error: {code, message}}`. A 404 `PRODUCT_NOT_FOUND` means the catalog changed.
- **Demo catalog:** stores A, B and C, all fictitious (`simulated: true`, `example.com` URLs). Shipping exists only for Machala: A $12, B $10, C unknown. Every other city gets `null`.

## Frontend architecture (`web/src`)

- **`api/client.ts`** is the only module that reads `import.meta.env` (`VITE_API_MODE=mock|live`, `VITE_API_BASE_URL`). `createApiClient` has a single transport and a single `classify()` that turns failures into a typed `ApiClientError`.
  - In mock mode the transport is `createMockFetch` (`api/mock.ts`). It replays fixtures captured from the real backend and returns real `Response` objects, so mock and live share timeouts, error mapping and validation.
  - Fixtures are lazy-imported and never reach live bundles.
  - Mock scenario selection mirrors the demo backend: any city other than Machala uses the Quito captures. Mock never claims compatibility without a declared board.
- **`api/guards.ts`** validates every response at runtime. Attributes with a wrong type become `null`. A `mode: 'demo'` response marks every offer `simulated: true`, so the «Precio simulado» label travels with offers into the build.
  - Simulated labelling must come from response data, never from config.
- **`lib/`** holds pure logic, each module with its own tests:
  - `format.ts`: es-EC currency, Ecuador-time dates, kit format «2 × 16 GB» with NBSP.
  - `offers.ts`: shipping and stock labels, `safeStoreUrl` (http/https only, never for simulated offers), store display names, the price ladder, savings and the product photo.
  - `results.ts`: sorting (price, store count, API order) and the «Solo con stock» filter.
  - `build.ts`: the build reducer. Owned parts never enter `productIds` or the subtotal. `checkedWith` records which owned parts each item's compatibility was computed against.
  - `compare.ts`: option views and the one-store vs multi-store explanation. Money math is done in cents.
- **`state/useArmaPC.ts`** wires everything together:
  - Searches abort their predecessor, so out-of-order responses are dropped.
  - Compare uses the city of the last *successful* search.
  - A comparison is shown only while its key (city + product ids + offer ids) matches the current build.
- **Components:** `App` is the root, with `client` injectable for tests. `BuildPanel` owns an always-mounted `role="status"` live region for the compare summary.
- **Styles:** `styles/tokens.css` has three layers: primitive → semantic → component. Components use only semantic and component tokens. Direction notes are in `docs/frontend-direccion-visual.md`.

## UI rules that tests enforce

- Badges always show visible text: «Compatible», «Incompatible», «Sin verificar», «Envío gratis», «Envío por confirmar», «Agotado», «Precio simulado».
- Unknown shipping is never shown as free.
- A total appears only when every component is a number. Otherwise show the subtotal plus what is pending.
- The kit format is shown on the result card.
- Never render a buy link for simulated offers.

## Related documents

- `docs/superpowers/plans/2026-12-04-armapc-web.md`: frontend implementation plan.
- `docs/brief-adaptionlabs.md`: the brief for the AdaptionLabs integration. It is implemented and needs `ADAPTION_API_KEY` to call the real API (see `docs/adaptionlabs.md`).
- `docs/capturas/adaptionlabs/`: the «16 GB de RAM» search without credentials, against a local simulator and against the real API (taken before the 2026-12-05 redesign).
- `docs/devpost/thumbnail.png`: current look of the app (hero plus a result card).
- `docs/video/` (git-ignored): the Devpost demo video and its narration.
