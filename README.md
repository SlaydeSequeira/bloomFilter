# bloom-filter-service

A small username-availability microservice backed by a **Bloom filter**. Ask it
"is this username taken?" and it answers **definitely no** or **probably yes**
using a fixed block of bits — no list of names, no database scan. The API
deliberately exposes the filter's internals (probed bit indices, the whole
bitmap, live stats) so the bundled frontend can show visitors *exactly which
places in the filter are taken*.

- **Backend**: Node/TypeScript/Express, deploys to [Render](https://render.com)
  with a single `git push` (Blueprint included).
- **Frontend**: static terminal-style demo in [`docs/`](docs/), served by
  **GitHub Pages**. It pings the backend the instant the page loads so the free
  Render instance starts waking up, and keeps first-time visitors busy with a
  guided tour while it does.

---

## How it works

```
caller ──POST /v1/check { username }──▶  FilterService ──▶ BloomFilter (m bits, k hashes)
                                              │
                                              └──▶ ledger (demo-only ground truth)
        ◀── { maybePresent, indices, bitValues, falsePositive, ... } ──
```

- **BloomFilter** (`src/core/bloomFilter.ts`) — m bits + k probes per value via
  Kirsch–Mitzenmacher double hashing over FNV-1a (`src/core/hashing.ts`).
  Adding a name sets its k bits; checking reads them. One empty bit →
  *definitely absent*. All set → *possibly present*. No false negatives, ever;
  false positives at roughly `(setBits/m)^k`.
- **FilterService** (`src/core/filterService.ts`) — holds the live filter plus
  a **ledger** of names actually added. A real deployment wouldn't keep the
  ledger (it defeats the space savings); it exists so the demo can catch the
  filter in a false positive, live.
- Every mutating/checking response carries the **probed indices** and current
  stats, and `GET /v1/filter` returns the whole bitmap (base64) — that's what
  makes the frontend's bit grid an exact mirror of server state.

## Endpoints

| Method & path         | Purpose                                                              |
|-----------------------|----------------------------------------------------------------------|
| `GET  /v1/filter`     | Full snapshot: `m`, `k`, stats, bitmap (base64) + set-bit indices.   |
| `POST /v1/add`        | Claim a username: `{ username }`. Returns which bits lit up.         |
| `POST /v1/check`      | Availability: `{ username }` (also `GET /v1/check?username=`).       |
| `POST /v1/seed`       | Add `{ count }` random usernames (demo crowding).                    |
| `POST /v1/reset`      | Fresh filter: `{ m, k }` **or** `{ expectedItems, targetFpr }`.      |
| `GET  /v1/items`      | The demo ledger of names actually added.                             |
| `GET  /healthz`       | Health check (used by Render — and by the demo's warm-up ping).      |

### `POST /v1/check` — the interesting one

Request:
```json
{ "username": "slayde" }
```

Response (`200` always):
```json
{
  "username": "slayde",
  "maybePresent": true,
  "indices": [419, 428, 437, 446],
  "bitValues": [true, true, true, true],
  "actuallyAdded": true,
  "falsePositive": false,
  "verdict": "possibly_taken",
  "filter": { "m": 512, "k": 4, "itemCount": 1, "setBitCount": 4,
              "fillRatio": 0.0078, "estimatedFpr": 3.7e-9 }
}
```

- `indices` / `bitValues` — the k probed positions and what was found there
  (this is what the frontend animates).
- `actuallyAdded` / `falsePositive` — ground truth from the demo ledger, so a
  `maybePresent` for a never-added name can be flagged as a **false positive**.

Usernames are trimmed + lowercased before hashing, so `Slayde` and `slayde`
are the same name.

### Sizing a filter from intent

```bash
curl -X POST $HOST/v1/reset -H 'content-type: application/json' \
  -H 'x-api-key: test' -d '{"expectedItems": 100, "targetFpr": 0.01}'
# -> builds the textbook-optimal filter: m=959 bits, k=7
```

## The demo frontend (`docs/`)

A single-page "terminal" served from GitHub Pages:

- **Warm-up trick** — on load it immediately polls `GET /healthz` (Render free
  instances sleep; this starts the cold boot at t=0) and shows a status pill.
  First-time visitors simultaneously get a 5-step guided tour, so by the time
  they've read it the backend is usually up.
- **The bit grid** — renders the real bitmap from `GET /v1/filter`; every lit
  cell is a bit some username set. Hover any cell for its index.
- **CLAIM / CHECK** — add or probe a username and watch its k cells flash:
  amber = probed bit was set, red ring = probed bit was empty.
- **Seed random users** — `POST /v1/seed` crowds the filter and the stats panel
  shows fill % and live estimated false-positive odds.
- **🎯 Hunt a false positive** — fires checks for made-up names until the
  filter wrongly says "taken", then celebrates. The whole point of the demo.

Point it at your backend by editing `BACKEND_URL` at the top of
[`docs/app.js`](docs/app.js) — or override at runtime for local dev:
`docs/index.html?backend=http://localhost:3000`.

## Environment variables

| Var            | Default | Notes                                              |
|----------------|---------|----------------------------------------------------|
| `PORT`         | `3000`  | Render sets this automatically.                    |
| `API_KEY`      | `test`  | What callers must send as `x-api-key`. `""` = open. |
| `BLOOM_BITS`   | `512`   | Filter size m at boot.                             |
| `BLOOM_HASHES` | `4`     | Probes per value k at boot.                        |
| `SEED_ON_BOOT` | `0`     | Random usernames added at startup.                 |

See [`.env.example`](.env.example). State is in-memory by design: the filter is
tiny and the demo resets when a free instance sleeps (`SEED_ON_BOOT` keeps it
from waking up empty).

## Run locally

```bash
npm install
npm run dev          # hot-reload on http://localhost:3000
# or
npm run build && npm start
npm test             # filter + hashing + service unit tests
```

Try it:
```bash
curl -X POST localhost:3000/v1/add   -H 'content-type: application/json' -H 'x-api-key: test' -d '{"username":"slayde"}'
curl -X POST localhost:3000/v1/check -H 'content-type: application/json' -H 'x-api-key: test' -d '{"username":"slayde"}'
curl localhost:3000/v1/filter -H 'x-api-key: test'
```

Then open `docs/index.html?backend=http://localhost:3000` in a browser for the
full demo against your local server.

## Deploy

**Backend → Render:** push to GitHub, then **New + → Blueprint**, pick this
repo. Render reads [`render.yaml`](render.yaml) and provisions the service. No
env setup needed — the API key defaults to `test` everywhere, matching what the
public demo sends (the key ships in frontend code anyway, so a generated secret
would buy nothing here).

**Frontend → GitHub Pages:** repo **Settings → Pages → Deploy from branch**,
folder `/docs`. Update `BACKEND_URL` in `docs/app.js` to your Render URL.

## Project layout

```
src/core/hashing.ts        FNV-1a + double-hashing probe positions
src/core/bloomFilter.ts    the filter: add/check/stats/bitmap + optimal sizing
src/core/filterService.ts  filter + demo ledger (false-positive ground truth)
src/demo/usernames.ts      random username generator for /v1/seed
src/middleware/            api-key auth + CORS (open, for GitHub Pages)
src/routes/filter.ts       /v1/* endpoints
src/app.ts, server.ts      express app + bootstrap
docs/                      GitHub Pages demo (bit grid, tour, warm-up ping)
render.yaml                Render Blueprint (push to deploy)
```
