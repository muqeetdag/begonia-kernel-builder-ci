"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require(process.env.TGSRTC_TEST_ASSET_PROXY || "../lib/asset-proxy");

function response() {
  return { statusCode: 0, headers: {}, body: "", setHeader(key, value) { this.headers[key.toLowerCase()] = value; }, end(body) { this.body = body || ""; } };
}
function mockFetch(t, implementation) {
  const original = global.fetch;
  global.fetch = implementation;
  t.after(() => { global.fetch = original; });
}

test("data asset proxy uses only the pinned reclaim.city file and preserves JSON bytes", async (t) => {
  let target;
  mockFetch(t, async (url) => { target = String(url); return new Response('{"RgqMpbyP":["Charminar",17.35843,78.47392]}', { headers: { "Content-Type": "application/json" } }); });
  const res = response();
  await handler({ method: "GET", url: "/api/asset?type=data&file=stops.json" }, res);
  assert.equal(target, "https://maps.reclaim.city/tgsrtc/data/stops.json");
  assert.equal(res.statusCode, 200);
  assert.equal(String(res.body), '{"RgqMpbyP":["Charminar",17.35843,78.47392]}');
  assert.equal(res.headers["cache-control"], "public, max-age=300");
  assert.equal(res.headers["access-control-allow-origin"], "*");
});

test("vendor asset proxy pins MapLibre 4.7.1 and returns executable MIME types", async (t) => {
  const targets = [];
  mockFetch(t, async (url) => {
    targets.push(String(url));
    const css = String(url).endsWith(".css");
    return new Response(css ? ".maplibregl-map{}" : "window.maplibregl={}", { headers: { "Content-Type": css ? "text/css" : "text/javascript" } });
  });
  for (const file of ["maplibre-gl.js", "maplibre-gl.css"]) {
    const res = response();
    await handler({ method: "GET", url: "/api/asset?type=vendor&file=" + file }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["cache-control"], "public, max-age=86400, immutable");
  }
  assert.deepEqual(targets, [
    "https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js",
    "https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css"
  ]);
});

test("asset proxy rejects arbitrary URLs, prototype keys and extra parameters without fetching", async (t) => {
  let calls = 0;
  mockFetch(t, async () => { calls += 1; return new Response("{}"); });
  const urls = [
    "/api/asset?type=data&file=../../secret",
    "/api/asset?type=__proto__&file=toString",
    "/api/asset?type=data&file=stops.json&url=https://example.com",
    "/api/asset?type=data&type=vendor&file=stops.json",
    "/api/asset?type=other&file=stops.json",
    "/api/other?type=data&file=stops.json"
  ];
  for (const url of urls) {
    const res = response();
    await handler({ method: "GET", url }, res);
    assert.ok(res.statusCode === 400 || res.statusCode === 404, url);
  }
  assert.equal(calls, 0);
});

test("asset proxy rejects wrong MIME, invalid JSON and oversized responses", async (t) => {
  mockFetch(t, async (url) => {
    const value = String(url);
    if (value.endsWith("maplibre-gl.js")) return new Response("<html>not script</html>", { headers: { "Content-Type": "text/html" } });
    if (value.endsWith("stops.json")) return new Response("not json", { headers: { "Content-Type": "application/json" } });
    return new Response("{}", { headers: { "Content-Type": "application/json", "Content-Length": String(4 * 1024 * 1024 + 1) } });
  });
  for (const url of ["/api/asset?type=vendor&file=maplibre-gl.js", "/api/asset?type=data&file=stops.json", "/api/asset?type=data&file=services.json"]) {
    const res = response();
    await handler({ method: "GET", url }, res);
    assert.equal(res.statusCode, 502, url);
    assert.equal(String(res.body).includes("not script"), false);
  }
});

test("asset HEAD validates with GET and returns no body", async (t) => {
  let method;
  mockFetch(t, async (url, options) => { method = options.method; return new Response('{"ok":true}', { headers: { "Content-Type": "application/json" } }); });
  const res = response();
  await handler({ method: "HEAD", url: "/api/asset?type=data&file=stops.json" }, res);
  assert.equal(method, "GET");
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, "");
  assert.ok(Number(res.headers["content-length"]) > 0);
});
