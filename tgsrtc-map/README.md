# TGSRTC Live Bus Map — independent interface

A separate, unofficial map interface by **MUQEET AHMED**. Support/feedback: Telegram **[@drkmuqeet](https://t.me/drkmuqeet)**.

This project is not operated by TGSRTC, the Telangana government, or reclaim.city. Live positions come from public reclaim.city GTFS-Realtime data; stop/route search, road-shape data and timetables use reclaim.city's public open-data web files. Local development uses the bundled snapshot; Vercel uses the allowlisted asset proxy for the same pinned upstream paths. Journey planning uses the public weekday timetable, **not live predictions**. Every bus displays its GPS-fix age and stale feeds are labelled.

## Run locally

Node.js 20 or newer; no runtime package dependencies.

```sh
npm start
# open http://localhost:3000
npm test
```

`server.js` is only a small production-like local server. Its `/api/asset` route redirects to the bundled data/MapLibre files, so local development does not need third-party access. On Vercel, `public/` is the static output directory and `api/*.js` are serverless functions. Set **Output Directory** to `public` when importing through the dashboard (the included `vercel.json` also sets it).

## Public data and proxy

- `public/data/`: compact stops, services and segment files copied without modification from [`reclaimchennai/tgsrtc`](https://github.com/reclaimchennai/tgsrtc), commit `a53ab2ae775c094b9c2c15b09449a652a0cad64c`.
- Data licence: [ODbL 1.0](public/data/ODbL-1.0.txt), with individual contents under DbCL 1.0 as described by upstream.
- Required data credit: **reclaim.city — github.com/reclaimchennai/tgsrtc**.
- `api/asset.js`: exact allowlist for `maps.reclaim.city/tgsrtc/data/{stops,services,segs}.json` and jsDelivr's pinned `maplibre-gl@4.7.1` JS/CSS. It validates MIME type, JSON and response size; the HTML also pins both MapLibre files with SRI hashes. Large source files therefore do not need to be inlined into the deployment.
- `api/transit.js`: allowlisted read-only proxy for `api.reclaim.city/transit/v1/{stops,departures,buses,route,plan,alerts}`, always with `system=tgsrtc`.
- `api/live.js`: allowlisted read-only proxy for the three documented JSON GTFS-RT/status files under `maps.reclaim.city/tgsrtc/rt/`. Positions and metadata are validated and compacted to stay below Vercel's non-streamed response limit; upstream HTTP `Date` is exposed as the freshness reference so a stale last-good feed is never made to look current by a device-clock clamp.
- The browser tries the same-origin proxy first, then the documented public CORS endpoints. It never accepts an arbitrary proxy URL.

No API key, account, analytics, advertising, cookies or location server is used. Browser geolocation is only used after a tap to centre the map; coordinates are not sent to this website's server.

## Attribution

The in-app **Data & attribution** panel contains the complete credits: OpenStreetMap contributors, Survey of India/DataMeet, OpenFreeMap, OpenMapTiles, MapLibre, Open Data Telangana TGSRTC GTFS, public TGSRTC Bus Tracking collected by reclaim.city, OSRM-routed OpenStreetMap roads, and the original service's contributor acknowledgements. MapLibre's licence is bundled in `public/vendor/maplibre/LICENSE.txt`.

## Verification scope

`npm test` covers data parsing, search/filter behavior, freshness calculations, segment decoding, open-data timetable departures, proxy allowlists and escaping. It is not proof that every route shape or live upstream response is correct. Missing route road segments are explicitly shown as straight stop connectors, and connectors over 500 m are flagged in the route card. Check the live interface and upstream freshness before relying on a journey.
