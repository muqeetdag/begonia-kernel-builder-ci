"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require(process.env.TGSRTC_TEST_PROXY || "../lib/proxy");

function mockResponse() {
  return {
    statusCode: 0, headers: {}, body: "", ended: false,
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    end(body) { this.body = body || ""; this.ended = true; }
  };
}
function mockFetch(t, implementation) {
  const original = global.fetch;
  global.fetch = implementation;
  t.after(() => { global.fetch = original; });
}
function jsonResponse(value, status = 200, contentType = "application/json") {
  return new Response(typeof value === "string" ? value : JSON.stringify(value), { status, headers: { "Content-Type": contentType } });
}

test("transit proxy pins the host, endpoint, system and allowed query", async (t) => {
  let requested;
  mockFetch(t, async (url, options) => { requested = { url: String(url), options }; return jsonResponse({ ok: true }); });
  const res = mockResponse();
  await handler({ method: "GET", url: "/api/transit?endpoint=buses&route=219&limit=2&system=other" }, res);
  const target = new URL(requested.url);
  assert.equal(target.origin, "https://api.reclaim.city");
  assert.equal(target.pathname, "/transit/v1/buses");
  assert.equal(target.searchParams.get("system"), "tgsrtc");
  assert.equal(target.searchParams.get("route"), "219");
  assert.equal(target.searchParams.get("limit"), "2");
  assert.equal(target.searchParams.has("endpoint"), false);
  assert.equal(requested.options.redirect, "error");
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { ok: true });
});

test("proxy rejects arbitrary endpoints, feeds, parameters and methods without fetching", async (t) => {
  let calls = 0;
  mockFetch(t, async () => { calls += 1; return jsonResponse({}); });
  const urls = [
    "/api/transit?endpoint=../../admin",
    "/api/transit?endpoint=buses&url=https://example.com",
    "/api/transit?endpoint=buses&route=1&route=2",
    "/api/live?feed=positions&url=https://example.com",
    "/api/live?feed=unknown",
    "/api/other"
  ];
  for (const url of urls) {
    const res = mockResponse();
    await handler({ method: "GET", url }, res);
    assert.ok(res.statusCode === 400 || res.statusCode === 404, url);
  }
  const methodRes = mockResponse();
  await handler({ method: "POST", url: "/api/live?feed=positions" }, methodRes);
  assert.equal(methodRes.statusCode, 405);
  assert.equal(calls, 0);
});

test("live proxy maps only documented feed names to pinned files", async (t) => {
  const targets = [];
  mockFetch(t, async (url) => {
    targets.push(String(url));
    if (String(url).includes("vehicles_info")) return jsonResponse({ v: {} });
    if (String(url).includes("status")) return jsonResponse({ status: "ok" });
    return jsonResponse({ header: {}, entity: [] });
  });
  for (const feed of ["positions", "info", "status"]) {
    const res = mockResponse();
    await handler({ method: "GET", url: "/api/live?feed=" + feed }, res);
    assert.equal(res.statusCode, 200);
  }
  assert.deepEqual(targets, [
    "https://maps.reclaim.city/tgsrtc/rt/vehicle_positions.json",
    "https://maps.reclaim.city/tgsrtc/rt/vehicles_info.json",
    "https://maps.reclaim.city/tgsrtc/rt/status.json"
  ]);
});

test("proxy does not pass through upstream errors, HTML or invalid JSON", async (t) => {
  mockFetch(t, async (url) => String(url).includes("vehicle_positions")
    ? jsonResponse("<html>secret upstream detail</html>", 200, "text/html")
    : jsonResponse("not json", 200, "application/json"));
  const htmlRes = mockResponse();
  await handler({ method: "GET", url: "/api/live?feed=positions" }, htmlRes);
  assert.equal(htmlRes.statusCode, 502);
  assert.equal(htmlRes.body.includes("secret upstream"), false);
  const jsonRes = mockResponse();
  await handler({ method: "GET", url: "/api/transit?endpoint=stops&q=Koti" }, jsonRes);
  assert.equal(jsonRes.statusCode, 502);
  assert.equal(jsonRes.body.includes("not json"), false);
});

test("proxy enforces response size limits and supports HEAD", async (t) => {
  mockFetch(t, async () => new Response("{}", { status: 200, headers: { "Content-Type": "application/json", "Content-Length": String(40 * 1024 * 1024) } }));
  const large = mockResponse();
  await handler({ method: "GET", url: "/api/live?feed=positions" }, large);
  assert.equal(large.statusCode, 502);
  const head = mockResponse();
  await handler({ method: "HEAD", url: "/api/live?feed=positions" }, head);
  assert.equal(head.statusCode, 502); // size is rejected before the HEAD success path
});

test("proxy compacts live positions and metadata below the function response limit", async (t) => {
  mockFetch(t, async (url) => String(url).includes("vehicle_positions") ? jsonResponse({
    header: { timestamp: "1000" }, entity: [{ id: "1", vehicle: {
      timestamp: "950", position: { latitude: 17.1, longitude: 78.2, bearing: 90, speed: 5 },
      vehicle: { id: "1", label: "TS09Z1001" }, trip: { tripId: "trip", routeId: "219" }
    } }]
  }) : jsonResponse({ t: 1000, network: "tgsrtc", about: "omit this long description", v: {
    "1": { service: "DELUXE", low_floor: true, unknown_private_field: "omit" }
  } }));
  const positions = mockResponse();
  await handler({ method: "GET", url: "/api/live?feed=positions" }, positions);
  const compact = JSON.parse(positions.body);
  assert.equal(compact.compact, "tgsrtc-v1");
  assert.deepEqual(compact.vehicles[0].slice(0, 7), ["1", "TS09Z1001", 17.1, 78.2, 90, 5, 950]);
  const info = mockResponse();
  await handler({ method: "GET", url: "/api/live?feed=info" }, info);
  const metadata = JSON.parse(info.body);
  assert.equal(metadata.v["1"].service, "DELUXE");
  assert.equal(metadata.v["1"].low_floor, true);
  assert.equal("unknown_private_field" in metadata.v["1"], false);
  assert.equal("about" in metadata, false);
});

test("HEAD uses a validated GET representation and returns no body", async (t) => {
  let method;
  mockFetch(t, async (url, options) => { method = options.method; return jsonResponse({ header: { timestamp: "1000" }, entity: [] }); });
  const res = mockResponse();
  await handler({ method: "HEAD", url: "/api/live?feed=positions" }, res);
  assert.equal(method, "GET");
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, "");
  assert.ok(Number(res.headers["content-length"]) > 0);
});

test("proxy exposes upstream HTTP Date for device-independent freshness", async (t) => {
  mockFetch(t, async () => new Response('{"header":{"timestamp":"900"},"entity":[]}', {
    status: 200,
    headers: { "Content-Type": "application/json", Date: "Thu, 01 Jan 1970 00:16:40 GMT" }
  }));
  const res = mockResponse();
  await handler({ method: "GET", url: "/api/live?feed=positions" }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["x-data-server-time"], "1000");
  assert.equal(res.headers["access-control-expose-headers"], "X-Data-Server-Time");
});
