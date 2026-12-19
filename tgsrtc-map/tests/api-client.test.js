"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadClient(fetchImpl, filename = "api-client.js") {
  const context = {
    window: {}, fetch: fetchImpl, Response, AbortController, URL, URLSearchParams,
    setTimeout, clearTimeout, console
  };
  vm.runInNewContext(fs.readFileSync(path.isAbsolute(filename) ? filename : path.join(__dirname, "../public", filename), "utf8"), context);
  return context.window.TGSRTCApi;
}

test("same-origin live response exposes upstream server time without enumeration", async () => {
  const urls = [];
  const client = loadClient(async (url) => {
    urls.push(String(url));
    return new Response('{"compact":"tgsrtc-v1","header":{"timestamp":"1000"},"vehicles":[]}', {
      status: 200, headers: { "Content-Type": "application/json", "X-Data-Server-Time": "1001" }
    });
  });
  const data = await client.live("positions");
  assert.deepEqual(urls, ["api/live?feed=positions"]);
  assert.equal(data.__serverTime, 1001);
  assert.equal(Object.keys(data).includes("__serverTime"), false);
});

test("documented direct CORS endpoint is only a fallback", async () => {
  const urls = [];
  const client = loadClient(async (url) => {
    urls.push(String(url));
    if (urls.length === 1) return new Response('{"error":"down"}', { status: 503, headers: { "Content-Type": "application/json" } });
    return new Response('{"header":{"timestamp":"1000"},"entity":[]}', {
      status: 200, headers: { "Content-Type": "application/json", Date: "Thu, 01 Jan 1970 00:16:40 GMT" }
    });
  });
  const data = await client.live("positions");
  assert.deepEqual(urls, ["api/live?feed=positions", "https://maps.reclaim.city/tgsrtc/rt/vehicle_positions.json"]);
  assert.equal(data.__serverTime, 1000);
});

test("open-data files use the asset allowlist before their direct public URL", async () => {
  const urls = [];
  const client = loadClient(async (url) => {
    urls.push(String(url));
    if (urls.length === 1) return new Response('{"error":"down"}', { status: 503, headers: { "Content-Type": "application/json" } });
    return new Response('{"RgqMpbyP":["Charminar",17.35843,78.47392]}', { status: 200, headers: { "Content-Type": "application/json" } });
  });
  const data = await client.local("data/stops.json");
  assert.equal(data.RgqMpbyP[0], "Charminar");
  assert.deepEqual(urls, ["api/asset?type=data&file=stops.json", "https://maps.reclaim.city/tgsrtc/data/stops.json"]);
});

test("minified deployment client preserves the same-origin asset behavior", async () => {
  const filename = process.env.TGSRTC_TEST_CLIENT || "api-client.js";
  const urls = [];
  const client = loadClient(async (url) => {
    urls.push(String(url));
    return new Response('{"RgqMpbyP":["Charminar",17.35843,78.47392]}', { headers: { "Content-Type": "application/json" } });
  }, filename);
  const data = await client.local("data/stops.json");
  assert.equal(data.RgqMpbyP[1], 17.35843);
  assert.deepEqual(urls, ["api/asset?type=data&file=stops.json"]);
});
