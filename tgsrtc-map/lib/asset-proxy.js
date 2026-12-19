"use strict";

const DATA_ROOT = "https://maps.reclaim.city/tgsrtc/data/";
const VENDOR_ROOT = "https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/";
const ASSETS = {
  data: {
    "stops.json": { upstream: DATA_ROOT + "stops.json", local: "data/stops.json", kind: "json", type: "application/json; charset=utf-8", max: 1024 * 1024 },
    "services.json": { upstream: DATA_ROOT + "services.json", local: "data/services.json", kind: "json", type: "application/json; charset=utf-8", max: 4 * 1024 * 1024 },
    "segs.json": { upstream: DATA_ROOT + "segs.json", local: "data/segs.json", kind: "json", type: "application/json; charset=utf-8", max: 2 * 1024 * 1024 }
  },
  vendor: {
    "maplibre-gl.js": { upstream: VENDOR_ROOT + "maplibre-gl.js", local: "vendor/maplibre/maplibre-gl.js", kind: "js", type: "text/javascript; charset=utf-8", max: 1024 * 1024 },
    "maplibre-gl.css": { upstream: VENDOR_ROOT + "maplibre-gl.css", local: "vendor/maplibre/maplibre-gl.css", kind: "css", type: "text/css; charset=utf-8", max: 128 * 1024 }
  }
};

function json(res, status, message) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify({ error: message }));
}
function validMime(kind, value) {
  if (kind === "json") return /^application\/json\b/i.test(value);
  if (kind === "css") return /^text\/css\b/i.test(value);
  return /^(?:text|application)\/(?:javascript|x-javascript|ecmascript)\b/i.test(value);
}

async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return json(res, 405, "Method not allowed");
  }
  let url;
  try { url = new URL(req.url, "https://same-origin.invalid"); }
  catch (error) { return json(res, 400, "Invalid request URL"); }
  if (url.pathname !== "/api/asset" && url.pathname !== "/api/asset/") return json(res, 404, "Not found");
  const keys = Array.from(new Set(url.searchParams.keys()));
  if (keys.length !== 2 || keys.some((key) => key !== "type" && key !== "file") || keys.some((key) => url.searchParams.getAll(key).length !== 1)) {
    return json(res, 400, "Expected exactly one type and one file");
  }
  const type = url.searchParams.get("type");
  const group = Object.hasOwn(ASSETS, type) ? ASSETS[type] : null;
  const file = url.searchParams.get("file");
  if (!group || !Object.hasOwn(group, file)) return json(res, 400, "Unsupported asset");
  const asset = group[file];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const upstream = await fetch(asset.upstream, {
      method: "GET", signal: controller.signal, redirect: "error", cache: "no-store",
      headers: { Accept: asset.kind === "json" ? "application/json" : "*/*", "User-Agent": "TGSRTC-Independent-Map/1.0" }
    });
    const contentType = upstream.headers.get("content-type") || "";
    if (!upstream.ok || !validMime(asset.kind, contentType)) {
      if (upstream.body) await upstream.body.cancel().catch(() => {});
      return json(res, 502, "The pinned upstream asset is unavailable");
    }
    const declared = Number(upstream.headers.get("content-length") || 0);
    if (declared > asset.max) { if (upstream.body) await upstream.body.cancel().catch(() => {}); return json(res, 502, "Upstream asset is too large"); }
    const body = Buffer.from(await upstream.arrayBuffer());
    if (!body.length || body.length > asset.max) return json(res, 502, "Upstream asset has an invalid size");
    if (asset.kind === "json") {
      try {
        const value = JSON.parse(body.toString("utf8"));
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid data document");
      } catch (error) { return json(res, 502, "Upstream asset is invalid JSON"); }
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", asset.type);
    res.setHeader("Content-Length", String(body.length));
    res.setHeader("Cache-Control", asset.kind === "json" ? "public, max-age=300" : "public, max-age=86400, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.method === "HEAD") return res.end();
    res.end(body);
  } catch (error) {
    return json(res, 502, "The pinned upstream asset could not be fetched");
  } finally { clearTimeout(timer); }
}

module.exports = handler;
module.exports.default = handler;
module.exports.ASSETS = ASSETS;
