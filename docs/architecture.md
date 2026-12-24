# How the map works

A Cloudflare Worker serves a React and MapLibre application under `/coverage`. The interface, terrain tiles, precomputed paths and audio are static assets. Interactive radio calculations run on the viewer’s device. Moving the map or the date slider never starts a server-side propagation calculation.

## Terrain and signal strength

The Canadian grid combines the NRCan multi-resolution terrain and surface models. The core uses the 30 m product. Surrounding windows are downsampled. Copernicus GLO-90 fills parts of the US border. ESA WorldCover provides fractions of wooded, developed and water areas. The model uses a grid of roughly 50 m at its finest radio level near the Strait, with coarser overviews up to about 400 m. Display zoom can exceed radio resolution.

`src/model/radio.c` traces a skyline from each fixed site. It applies [free-space loss](https://www.itu.int/rec/R-REC-P.525/en), an effective Earth radius of 4/3 the mean radius, and a [single knife-edge diffraction estimate](https://www.itu.int/rec/R-REC-P.526/en). The calculation accounts for the length travelled through tree cover. It uses a saturating loss approximation based on the 949 MHz mixed forest example in [ITU-R P.833-10](https://www.itu.int/rec/R-REC-P.833-10-202109-I/en). In developed cells it compares the direct path with a rooftop-to-street path using [ITU-R P.2108-1](https://www.itu.int/rec/R-REC-P.2108-1-202109-I/en). Water uses the same power scale.

These choices are estimates. They omit individual walls and roof edges, detailed antenna patterns, sea reflections, weather and local interference. A small move within the same terrain cell may leave the prediction unchanged. The on-demand profile samples a great-circle path every 25 m over the same underlying grid. A clear line on that profile does not imply an interference-free radio link.

Precomputed pages hold non-empty runs of signal strength tagged with an origin cell. A browser worker merges the strongest paths for the selected date. It computes a new patch in WebAssembly for new locations and non-standard heights and reuses that patch within the viewport. Colour range and opacity do not alter path calculations. If a path pack fails to load, the worker can recalculate the paths on the device at a coarser resolution.

## Ground points and potential neighbors

A tap reads the signal from every active path already loaded for that pixel. It shows the strongest link and lists all handheld estimates at or above the low endpoint, strongest first. The indoor reception tip appears on land for Weak or Marginal readings. A local measurement can change the colour but cannot identify a transmitter.

A repeater uses a separate two-ended calculation. It follows the same great-circle terrain trace as the profile and uses both antenna heights, 22 dBm EIRP and a 2 dB fixed-receiver allowance. The model compares the dominant diffraction edge with a roof-level path including terminal loss, and measures canopy penetration along the diffracted ray. Distances below 55 m are too short to resolve as separate sites. The upper limit is 120 km.

The compressed triangular table in `src/model/links.bin` holds one byte per pair of public endpoints. Position or height changes miss that cache. A browser worker checks those paths only when the list opens. It uses the 50 m grid for individual additions and a roughly 100 m grid for more than 12 uncached paths at once. The on-demand profile keeps the finer grid. The list is a prediction and does not use observer packets.

## Populated areas

The optional gap layer loads a compressed index (about 19 kB) of 537 neighbourhoods. The build samples the [WorldPop 2024 Canada grid](https://hub.worldpop.org/geodata/summary?id=72814) on dry land near developed cells from ESA WorldCover. It looks around BC place names first, then fills in busy areas of larger towns. Each area has at least eight distinct sample positions in a 400 m radius. Minimum estimated populations are 65 at named centres and 300 for additional areas. The index stores positions and names, with no household information.

The prediction worker reads the signal field for the selected date, including any active local previews. A measurement blend changes the displayed colours. It cannot change the predicted dBm, link lists or gap counts. It counts the samples below the lower endpoint plus 10 dB. A strict majority triggers a marker. Samples have equal weight. A percentage describes sampled cells, never the fraction of residents without service. Areas clipped by a tile boundary are skipped until the full set is available. Screen-space spacing keeps the rings away from repeater dots and each other. The index covers part of Canada, so absence of a ring outside it has no meaning.

## Directory and storage

Every 15 minutes the scheduled Worker calls the regional directory’s SQLite-backed Durable Object over [internal RPC](https://developers.cloudflare.com/workers/runtime-apis/context/#exports). It serializes requests for that directory and records the scheduled time after the timeline and daily archive have succeeded. A duplicate or older trigger can then return without fetching data, even after the object has left memory. The object has no inbound public route, socket, alarm or background timer between checks.

The collector asks [Ridgeline](https://ridgeline.meshbc.ca/api/nodes) for the directory. It accepts repeater records with plausible coordinates and times and excludes car-marked sites from the estimate. A failed or suspiciously incomplete poll leaves the last usable history in place. A failed update stays eligible for retry.

| Store | Contents | Timing |
| --- | --- | --- |
| Durable Object | Last completed directory trigger and community backup checkpoint | Updated after successful writes |
| KV | Location intervals and last sightings | Changes on refresh, routine timestamps about hourly, closed intervals retained for a year |
| KV | Raw directory recovery copies | 14 days, 42 on Mondays and 400 on the first of a month |
| KV | Public report snapshots | 14 days for daily and changed copies, 42 weekly and 400 monthly |
| D1 | Append-only community revision journal | Every publish, undo and restore, plus a baseline and deletion records |
| D1 | Public antenna heights and refined pins | One current report per station |
| D1 | Active public repeaters with effective heights and positions | One row per Pacific day, updated for a new checkpoint, correction or expiry |
| D1 | Salted rate-limit keys and undo proofs | Hourly window, cleared on a subsequent scheduled refresh |
| Browser | Preferences, private previews and the last publisher’s temporary undo key | Local storage when available |
| Browser | Imported measurement summaries | Current tab only |

The [recovery guide](recovery.md) describes the operator-only preview, selective rollback and snapshot restore.

The daily archive keeps the most recent effective snapshot for each day, independently of the rolling display. It omits private trials, imported observations, access details, packet contents, observer identities and rate-limit records. The browser refreshes the directory about every five minutes while visible. Corrections from a successful submission appear immediately for the publisher.

[Buffered reads](https://developers.cloudflare.com/workers/runtime-apis/streams/readablestreambyobreader/) reduce JavaScript calls for the directory while retaining the byte limit. The same index validates the directory and checks it against existing locations. An unchanged poll skips sorting and writing the timeline. New sightings that prevent a seven-day expiry are saved at the next poll. Cleanup, correction lookup and the last capture time share one database batch. An unchanged day record skips serialization and the upsert.

## Live

Live is a remembered overlay. Only the current day with history playback stopped can connect. Scrubbing into the past, hiding the tab or switching off Live closes the connection. Returning to Today resumes it when selected. Live draws activity on its own canvas. The underlying map uses a single opacity preference and the same road, coastline and repeater styles in both states. Older saved settings keep the regular heatmap opacity and discard the separate Live value.

Ridgeline already receives and decodes radio traffic. Each visible Live view opens a same-origin WebSocket to the Worker. The Worker opens one upstream connection to `wss://ridgeline.meshbc.ca/api/live`. No MQTT credentials are sent to browsers. A one-minute backfill is silent. The Worker groups repeated observer reports, strips payloads and sender details, and sends compact activity frames. It does not write live traffic to the database.

The browser resolves unambiguous public repeater prefixes, preserves gaps and schedules only adjacent reported flood hops. New branches can extend the same wave. Lines expire after 1.78 seconds. The canvas reprojects with the map’s render event. Sound belongs to a visible transmitting relay. Neither observers nor time-of-flight can be inferred from the animation.

## Resource use

The schedule runs 96 times per day. Each trigger sends one internal request. Directory parsing and the archive update have the [Durable Object CPU budget](https://developers.cloudflare.com/durable-objects/platform/limits/). The [Worker CPU budget](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) applies to dispatching the call. The map and Live connections run independently.

At one second of active time per check, a 128 MB object would use about 12 GB-s per day. This is an example, and the actual time includes waiting for upstream data and storage. Compare measured usage against Cloudflare’s [Durable Objects allowances](https://developers.cloudflare.com/durable-objects/platform/pricing/). The collector clears the network timeout when the request ends and can sleep after a refresh.

On a stable network, expect roughly 24 timeline writes and one directory recovery copy per day. Community recovery adds one daily KV write, one weekly and one monthly. A check that detects changes since its previous snapshot saves one extra copy. Each public edit also adds a journal row and an index entry. A change on every poll would require 96 timeline writes, one recovery copy and up to 96 daily-row upserts. Publication, retries, traffic, optional measurements and other Workers in the account add usage. Static assets carry most of the bytes. Check current [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [KV](https://developers.cloudflare.com/kv/platform/limits/) and [D1](https://developers.cloudflare.com/d1/platform/pricing/) quotas before expanding. For a large simultaneous audience, consider sharing the upstream subscription across viewers.

## Deployment

The checked-in configuration describes the public URL and local development defaults. The Cloudflare CLI creates the SQLite-backed `DirectoryRefresh` class from `worker.exports` on first deployment. The Worker uses `ctx.exports` to call it. No separate object identifier or service credential is needed. Deployment identifiers, secrets, field observations and local Worker state are ignored.

1. Set up a KV namespace, a D1 database and a Turnstile widget restricted to the production hostname. The map uses `mesh.cowichan.org`. For a fork, update the Cloudflare route, allowed origins, widget hostname, site verification, WebSocket policy and release assertions together.
2. Apply the SQL files in `migrations/` once in numerical order. The third adds a 100 m column while retaining pre-existing reports and undo proofs. For an existing installation, deploy the trigger-aware Worker before applying 0005. The migration adds one journal entry per current station and three triggers. Apply the file together so each trigger body and its internal semicolons stay intact.
3. Create an untracked `private/cloudflare.json` with string properties `accountId`, `kvId`, `heightDb` and `sitekey`. Keep the Turnstile secret in the Worker secret binding `TURNSTILE_SECRET`. The development widget only accepts local test keys. Production verifies hostname, action and the intended change at the server.
4. Run `npm run build`, `npm test`, `npm run test:worker` and `npm run check:release`. The release check validates the intended route, trigger, bindings, CSP-related paths, pack manifest, public file list and per-asset size. Run `npm run deploy` with a Cloudflare CLI session authorized for that Worker. Verify the public page and the next scheduled snapshot.

Both release commands create a fresh, private temporary directory. They copy the Worker bundle, deployment configuration, compiled browser entry and generated client chunks from the build. Static files come directly from `public/`. A desktop sync service can change an older build folder during an upload. Staging keeps the files stable during that window. The publish command sends the exact directory it checked to `cf deploy --prebuilt`. The temporary directory is removed on completion or error. The local private folder, source recordings and project Git history are never copied into it.

The regional measurements adapter is disabled in the standard release. With permission to share a regional feed, configure a Worker secret named `MESHMAPPER_KEY`, set `ENABLE_MESHMAPPER=1` for the build and review the corresponding release assertion. It caches the upstream response for six hours. Imports work independently.

## Optional rebuilds

Use Python 3.11, the pinned packages and Node from the project root. The public checkout includes the generated files. Rebuilding the source grids requires several GB of scratch space and access to the source datasets.

```sh
mkdir -p .work
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r scripts/requirements.txt
python scripts/download_terrain.py
python scripts/download_terrain.py --surface
python scripts/download_cover.py
python scripts/build_terrain.py --force
python scripts/build_cover.py
python scripts/pack_obstacles.py
python scripts/places.py
curl --fail --location --output .work/can-pop-2024.tif https://data.worldpop.org/GIS/Population/Global_2015_2030/R2025A/2024/CAN/v1/100m/constrained/can_pop_2024_CN_100m_R2025A_v1.tif
python scripts/build-gaps.py
npm run model
curl --fail --output .work/nodes.json https://ridgeline.meshbc.ca/api/nodes
node --experimental-strip-types scripts/build-paths.mjs .work/nodes.json
curl --fail --output .work/directory.json https://mesh.cowichan.org/coverage/api/repeaters
node --experimental-strip-types scripts/build-links.mjs .work/directory.json
python scripts/prepare_effects.py
```

Keep only the matching path pack under `public/paths/` in a new release. Version a changed terrain or obstacle set with its client paths to avoid stale immutable assets. The diagnostic scripts `probe.mjs`, `profiles.py` and `assess.mjs` use a normalized snapshot from `/coverage/api/repeaters` as their first argument. Named site checks depend on the directory at the time of capture.
