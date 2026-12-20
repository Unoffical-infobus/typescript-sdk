[![README на русском](https://img.shields.io/badge/README-%D0%BD%D0%B0%20%D1%80%D1%83%D1%81%D1%81%D0%BA%D0%BE%D0%BC-blue)](README.ru.md)

<p align="center"><img src="https://raw.githubusercontent.com/Unoffical-infobus/.github/main/profile/assets/icon.png" alt="Infobus" width="96" height="96"></p>

# infobus-kz

Typed client for the public API of [infobus.kz](https://infobus.kz) — live tracking of public transport in Kazakhstan: routes, stops, arrival predictions and trip planning. Unofficial: the package is not affiliated with KazInterSoft or infobus.kz.

[![CI](https://github.com/Unoffical-infobus/typescript-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/Unoffical-infobus/typescript-sdk/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/infobus-kz)](https://www.npmjs.com/package/infobus-kz)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

The client is a thin wrapper over 18 endpoints: what the server returns is what you get. Caching and retries are opt-in and off by default; fields are never renamed. Types are written from reverse-engineered live responses; every endpoint is covered by tests against recorded fixtures.

## Install

The npm publication is in preparation. Until it lands, install from git:

```bash
npm i github:Unoffical-infobus/typescript-sdk
```

Once the package is published, install is plain `npm i infobus-kz` — nothing else to change in your code: the imports stay `infobus-kz` and `infobus-kz/contracts`.

## Quickstart

```ts
import { InfobusClient } from "infobus-kz";

const client = new InfobusClient({
  // all fields optional: baseUrl https://infobus.kz, timeoutMs 15000, lang "ru"
});

// All cities in one request
const cities = await client.allCities();
console.log(cities.map((c) => `${c.id} — ${c.name}`));

// Semey (cityId 6): routes, live buses, arrival prediction at one stop
const routes = await client.routes(6);
const route = routes.find((r) => r.busreportRouteId === 15);

const buses = await client.busses(6, 15);
for (const bus of buses) {
  console.log(bus.name, `${bus.speed} km/h`, bus.offline ? "offline" : "on route");
}

// Who is approaching stop 472 (seconds until arrival)
const arrivals = await client.prediction(6, 472);
for (const row of arrivals.sort((a, b) => a.prediction - b.prediction)) {
  console.log(row.routeId, Math.ceil(row.prediction / 60), "min");
}
```

The same code runs in Cloudflare Workers and Deno — the client uses the platform `fetch`. The config lets you inject your own transport instead:

```ts
const client = new InfobusClient({
  baseUrl: "https://infobus.kz",
  fetch: (url, init) => fetch(url, init), // any (url, init) => Promise<Response>-like
});
```

## API

Methods mirror the endpoints one to one. `lang` in method signatures defaults to the `lang` from the config; on responses it has no effect (see below).

| Method | HTTP path | Returns | Gotchas |
|---|---|---|---|
| `countries(lang?)` | `GET /api/countries` | `Country[]` | 4 records; `id: 4` ("Organizations") is a service section, not a country |
| `cities(countryId, lang?)` | `GET /api/countries/{countryId}/cities` | `City[]` | Unknown country → `[]`, not 404; order is not guaranteed |
| `allCities(lang?)` | `GET /cities` | `CityDetail[]` | One request instead of the country loop; cache it, it rarely changes |
| `city(cityId, lang?)` | `GET /cities/{cityId}` | `CityDetail` | Unknown city → 404; `message` may contain HTML, render it as markup without scripts |
| `routes(cityId, lang?)` | `GET /cities/{cityId}/routes` | `Route[]` | Heavy: hundreds of KB per city; key for subpaths is `busreportRouteId`, not `id`; `routeNumber` is a string (`"1"`, `"А-Ш"`) |
| `routeStations(cityId, routeId, lang?)` | `GET /cities/{cityId}/routes/{routeId}/stations` | `Station[]` | Both directions in one array, split by `directionForward`; `sequenceNumber` is continuous across the array |
| `stationCatalog(cityId, lang?)` | `GET /cities/{cityId}/stations` | `CityStation[]` | No server-side search — fetch once and filter locally; some entries have `lat: 0, lon: 0` |
| `routesAtStation(cityId, stationId)` | `GET /cities/{cityId}/stations/{stationId}/routesatstation` | `number[] \| null` | `null` for an unknown stop is not the same as `[]`; check `Array.isArray()` |
| `busses(cityId, routeId)` | `GET /cities/{cityId}/routes/{routeId}/busses` | `Bus[]` | The only live endpoint, poll every 10–15 s; `lat: 0, lon: 0` means no GPS fix; empty array is normal |
| `routeAmount(cityId)` | `GET /cities/{cityId}/routeamount` | `number` | Bare number in the body, not an object; unknown city → `0`, not an error |
| `busAmounts(cityId)` | `GET /cities/{cityId}/busamounts` | `Amounts` | `lastSyncAt` is unix **seconds**; use `formatLastSync` |
| `prediction(cityId, stationId)` | `GET /cities/{cityId}/stations/{stationId}/prediction` | `Prediction[]` | `prediction` is **seconds**, `distance` is meters; `speed: -1` means unknown; empty array at night is normal |
| `findPath(cityId, from, to)` | `GET /cities/{cityId}/pathsbwpoints` | `PathOption[]` | Query names are `sourceLat`, `sourceLng`, `targetLat`, `targetLng`; bad coordinates are rejected before the request |
| `sendRouteView(input)` | `POST /statistic/add` | `void` | Fire-and-forget analytics, the server answers `{}` — no need to await or retry |
| `sendStationView(input)` | `POST /statistic/add` | `void` | Same fire-and-forget semantics |
| `messages(lang?)` | `GET /bundle/Messages_{lang}.properties` | `string` | Raw Java properties with `\uXXXX`; only `ru`, `kk`, `en` exist, anything else → 404 |
| `messagesParsed(lang?)` | `GET /bundle/Messages_{lang}.properties` | `Record<string, string>` | The key set belongs to the vendor and changes with their releases; read it via `getMessage` |
| `timetableUrl(params)` | `GET {serviceURL}/timetable/?…` | `string` | Builds the URL only, no network; HTML wrapper of the arrival board, not JSON |
| `closedRoads(cityId)` | `GET /closedroads/cr/api/v1/roads/` | `Paginated<ClosedRoad>` | `@experimental`: the service answers 404 since 2026-10-12 |
| `transportTypes()` | `GET /closedroads/cr/api/v1/transport-types/` | `Paginated<TransportType>` | `@experimental`: same 404 reality |

The route shape is documented in the [API reference](https://github.com/Unoffical-infobus/infobus-kz-unofficial).

## Types and utilities

Domain types (`Route`, `Bus`, `Prediction`, `CityStation`, …) are exported from the package root. For the awkward shapes the server uses, there are helpers:

```ts
import { parseLocation, formatLocation, formatPrediction, parseProperties } from "infobus-kz";

// route.location is "lng lat, lng lat" — longitude first, no LINESTRING prefix
const points = parseLocation("80.26137 50.36656, 80.25751 50.36961");
// [{ lat: 50.36656, lng: 80.26137 }, { lat: 50.36961, lng: 80.25751 }]

// arrival countdown the way the vendor's board shows it
formatPrediction(35); // "35 сек."
formatPrediction(72); // "2 мин."

// .properties bundles: "ArrivalPoint = \u041F\u0443..." → "Пункт"
const messages = parseProperties(await client.messages("ru"));
```

Also exported: `formatLocation`, `formatLastSync`, `formatLastSyncIso`, `getMessage`.

## Errors

The hierarchy is flat — one `instanceof` is enough:

```ts
import { InfobusApiError, InfobusError, InfobusParseError } from "infobus-kz";

try {
  await client.city(999999);
} catch (error) {
  if (error instanceof InfobusApiError) {
    // non-2xx from the server, or the request never made it (status: 0)
    error.status; // 404; 0 means timeout or connection failure
    error.code;   // number from {"code":400,...} if the server sent one
    error.detail; // human-readable reason, e.g. "404 page not found"
    error.url;    // absolute URL of the request
    error.body;   // raw response body, untouched
  } else if (error instanceof InfobusParseError) {
    // body arrived but is not valid JSON
  } else if (error instanceof InfobusError) {
    // network failure, cancellation, anything else
  }
}
```

Timeouts arrive as `InfobusApiError` with `status: 0` and a `detail` like `Request timed out after 15000 ms`. Bodies are never rewritten: errors carry the server response as-is.

## What to know about the API

Everything below is observed behavior of the real service, not our choices:

- **`lang` is accepted and ignored.** Every JSON endpoint takes `?lang=`, but the bodies with different `lang` are byte-identical. Only `/bundle/Messages_{lang}.properties` actually differs. The client always sends a consistent `lang` anyway.
- **`/timetable/` is not JSON.** It is an HTML shell of the arrival board; the browser renders the table by calling `routesatstation` and `prediction` every 10 seconds. Call those endpoints directly instead of parsing the page.
- **`closedroads` answers 404** on every path since 2026-10-12 (rechecked 2026-12-20). `closedRoads()` and `transportTypes()` are kept for contract completeness and marked `@experimental`.
- **`routesAtStation` may return `null`** for an unknown stop or city — not the same as `[]` (the stop exists but no routes serve it).
- **`routeAmount` is a bare number** (`45`), not an object; an unknown city answers `0`, which is not an error.
- **Route stops come in two directions in one array** with a continuous `sequenceNumber`; the same stop appears twice with the same `id` at ring-shaped routes — those are the directions, not duplicates.
- **`stationId` is unique within a city only.** The stable key is `{cityId}/{stationId}`.
- **`routes` responses are hundreds of KB** because each route embeds its full polyline. Fetch once per session and keep in memory; live positions are `busses()`, not `routes()`.
- No authentication anywhere; retries, the response cache and request hooks are opt-in and off by default ([docs/retry.md](docs/retry.md), [docs/cache.md](docs/cache.md), [docs/hooks.md](docs/hooks.md)).

## Optional runtime contracts

The client trusts the server: types describe the shape of a response, they do not enforce it. If you want a call to fail on a broken argument or an unexpected body, wrap the client with `withContracts`. It is a separate entry point backed by the optional peer [`@bejiihiu/design-contracts`](https://github.com/bejiihiu/node-contracts), so the core stays dependency-free:

```bash
npm i @bejiihiu/design-contracts
```

```ts
import { InfobusClient } from "infobus-kz";
import { withContracts } from "infobus-kz/contracts";

const client = withContracts(new InfobusClient(), { mode: "strict" });

client.prediction(-1, 472);  // PreconditionViolationError, no request made
await client.routeAmount(6); // PostconditionViolationError if the body is not a number
```

Modes: `strict` (the default — throws), `warn` and `audit` (report to `onViolation` and continue), `off`/`silent` (predicates are not evaluated at all). `only` and `skip` pick the methods to wrap. The full invariant table, the performance cost and the limits are in [docs/contracts.md](docs/contracts.md).

## Optional response cache

Reference data (`countries`, `cities`, `allCities`, `city`, `routes`, `stationCatalog`, `messages`, `messagesParsed`) can be cached in memory. It is off by default; enabling it moves nothing but those methods:

```ts
const client = new InfobusClient({ cache: { ttlMs: 10 * 60_000, maxEntries: 50 } });

await client.routes(6); // network
await client.routes(6); // cached, no request
client.cacheStats();    // { size: 1 }
client.clearCache();
```

Defaults: 10 minutes TTL, 100 entries, LRU eviction. Live data — `busses`, `prediction`, `routesAtStation`, `busAmounts`, `routeAmount`, `findPath`, `closedRoads`, `transportTypes` — is never cached, even if listed in `methods`: a stale bus position looks like a working tracker that lies. The cache lives on the client instance, keeps values by reference (do not mutate responses) and does not remember failures. Full guide: [docs/cache.md](docs/cache.md).

## Optional retries

GET requests can be retried with exponential backoff and jitter. It is off by default:

```ts
const client = new InfobusClient({ retry: { retries: 2 } });

await client.routes(6); // 503 → one more try, then another
```

Only `get`/`getText` methods retry. A retry happens on `429`, `5xx`, `status: 0` (timeout) and on a dropped connection; never on `400`/`401`/`403`/`404` and never on a body that is not JSON. A server `Retry-After` is honoured, but capped by `maxDelayMs` (5 s by default), and `POST /statistic/add` (`sendRouteView`, `sendStationView`) is not retried at all: it is not idempotent. Defaults: 200 ms base delay, ×2 growth, 5 s cap, `equal` jitter. Retries run inside the cache loader, so only a successful response is cached. Full guide: [docs/retry.md](docs/retry.md).

## Optional request hooks

Three hooks cover the request lifecycle — logging, metrics and tracing without wrapping the client. They are off by default:

```ts
const client = new InfobusClient({
  hooks: {
    onRequest: ({ method, url, attempt }) => log.debug({ method, url, attempt }, "request"),
    onResponse: ({ status, durationMs, cached }) => metrics.timing("infobus", durationMs, { status, cached }),
    onError: ({ url, error }) => log.warn({ err: error, url }, "request failed"),
  },
});
```

`onRequest` fires before every attempt (retries included, `attempt` starts at 1), `onResponse` fires when a response arrives — `2xx` and `404` alike — and `onError` fires when an attempt fails: network, timeout, body read, broken JSON. A cache hit is `onResponse` with `cached: true` and `durationMs: 0`, and no `onRequest`. Hooks are synchronous and never block: whatever they throw (or reject with) is swallowed, so a broken logger cannot break a request. Full guide: [docs/hooks.md](docs/hooks.md).

## Compatibility

- Node.js ≥ 22.18 (global `fetch`), plus any runtime with a fetch-like global or an injected `fetch`.
- ESM and CommonJS builds with TypeScript declarations (`dist/index.js`, `dist/index.cjs`, `.d.ts` / `.d.cts`).
- Zero runtime dependencies. `infobus-kz/contracts` is the one exception and it needs an explicitly installed optional peer.
- `fetch` is injectable via `config.fetch` — for tests, workers and proxies.

## Development

```bash
npm ci
npm test            # unit tests on fixtures, no network
npm run typecheck   # strict tsc --noEmit
npm run lint        # eslint + typescript-eslint
npm run build       # ESM + CJS + .d.ts via tsup
```

Live checks run against the real service and are disabled unless you opt in:

```bash
npm run test:live
```

The script sets `INFOBUS_LIVE=1` via `cross-env`, so the same command works in
bash, cmd and PowerShell. To aim the run at another host, set the base URL
yourself:

```bash
npx cross-env INFOBUS_LIVE=1 INFOBUS_BASE_URL=https://infobus.kz vitest run tests/live.test.ts
```

A standalone smoke run over the built package:

```bash
node scripts/live-smoke.mjs
```

Cutting a release — version and CHANGELOG, tag, provenance, post-publish checks
and rollback — is a separate checklist: [RELEASE.md](RELEASE.md).

## Links

- API documentation (source of truth): [Unoffical-infobus/infobus-kz-unofficial](https://github.com/Unoffical-infobus/infobus-kz-unofficial)
- Organization: [Unoffical-infobus](https://github.com/Unoffical-infobus)
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
- Security policy: [SECURITY.md](SECURITY.md)

## Disclaimer

This is an independent, unofficial project. It is not affiliated with and is not endorsed by KazInterSoft or the infobus.kz administration; the service data and trademarks belong to their owners. Use it in accordance with the service's terms of use.

## License

[MIT](LICENSE)
