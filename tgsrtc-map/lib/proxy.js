"use strict";

const TRANSIT_HOST = "api.reclaim.city";
const TRANSIT_PREFIX = "/transit/v1/";
const LIVE_HOST = "maps.reclaim.city";
const LIVE_PREFIX = "/tgsrtc/rt/";
const ENDPOINTS = new Set(["stops", "departures", "buses", "route", "plan", "alerts"]);
const LIVE_FEEDS = new Set(["positions", "info", "status"]);
const LIVE_FILES = { positions: "vehicle_positions.json", info: "vehicles_info.json", status: "status.json" };
const PARAMETERS = new Set([
  "system", "q", "stop", "bus", "route", "lat", "lon", "radius_m", "limit",
  "window_min", "from", "to", "max", "leave_after", "limit_stops", "endpoint", "feed"
]);
const INFO_KEYS = ["ac", "electric", "low_floor", "service", "operator", "depot", "status", "route", "working", "next_stop", "next_stop_eta", "next_stop_at", "trip"];
const RESPONSE_LIMIT = 4 * 1024 * 1024;

function text(value, max = 120) {
  return typeof value === "string" || typeof value === "number" ? String(value).slice(0, max) : "";
}
function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function compactPositions(document) {
  if (!document || !Array.isArray(document.entity)) throw new Error("Invalid positions schema");
  const vehicles = [];
  for (const entity of document.entity) {
    const vehicle = entity && entity.vehicle;
    const position = vehicle && vehicle.position;
    const identity = vehicle && vehicle.vehicle;
    if (!vehicle || !position || !identity) continue;
    const lat = numberOrNull(position.latitude);
    const lon = numberOrNull(position.longitude);
    const id = text(identity.id || entity.id);
    if (!id || lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const trip = vehicle.trip || {};
    const speed = numberOrNull(position.speed);
    vehicles.push([
      id, text(identity.label || identity.licensePlate || id, 80), lat, lon,
      numberOrNull(position.bearing), speed !== null && speed >= 0 ? speed : null,
      numberOrNull(vehicle.timestamp), text(trip.tripId), text(trip.routeId, 100),
      text(vehicle.stopId, 100), text(vehicle.currentStatus, 50)
    ]);
  }
  return { compact: "tgsrtc-v1", header: { timestamp: text(document.header && document.header.timestamp, 30) }, vehicles };
}
function compactInfo(document) {
  if (!document || !document.v || typeof document.v !== "object" || Array.isArray(document.v)) throw new Error("Invalid info schema");
  const values = Object.create(null);
  for (const [id, source] of Object.entries(document.v)) {
    if (!source || typeof source !== "object" || Array.isArray(source)) continue;
    const cleanId = text(id, 120);
    if (!cleanId) continue;
    const clean = {};
    for (const key of INFO_KEYS) {
      const value = source[key];
      if (typeof value === "boolean") clean[key] = value;
      else if (typeof value === "string" || typeof value === "number") clean[key] = text(value, 160);
    }
    values[cleanId] = clean;
  }
  return { t: numberOrNull(document.t), network: text(document.network, 40), v: values };
}

function json(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(value));
}

function upstreamError(res, status, error) {
  // Do not reflect arbitrary upstream HTML or internal request details.
  const message = status === 504 ? "The upstream request timed out" : "The public data service is unavailable";
  json(res, 502, { error: message, upstream_status: status || null });
}

async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return json(res, 405, { error: "Method not allowed" });
  }
  let url;
  try { url = new URL(req.url, "https://same-origin.invalid"); }
  catch (error) { return json(res, 400, { error: "Invalid request URL" }); }

  const isTransit = url.pathname === "/api/transit" || url.pathname === "/api/transit/";
  const isLive = url.pathname === "/api/live" || url.pathname === "/api/live/";
  if (!isTransit && !isLive) return json(res, 404, { error: "Not found" });

  let target;
  if (isTransit) {
    const endpoint = url.searchParams.get("endpoint") || "";
    if (!ENDPOINTS.has(endpoint)) return json(res, 400, { error: "Unsupported transit endpoint" });
    const query = new URLSearchParams();
    query.set("system", "tgsrtc");
    for (const key of new Set(url.searchParams.keys())) {
      // Reject repeated values, including endpoint/system, to avoid parser ambiguity.
      if (url.searchParams.getAll(key).length !== 1) return json(res, 400, { error: "Repeated parameters are not allowed" });
    }
    for (const [key, value] of url.searchParams.entries()) {
      if (key === "endpoint" || key === "system") continue;
      if (!PARAMETERS.has(key)) return json(res, 400, { error: "Unsupported query parameter" });
      query.append(key, value);
    }
    target = new URL("https://" + TRANSIT_HOST + TRANSIT_PREFIX + endpoint + "?" + query.toString());
  } else {
    const feed = url.searchParams.get("feed") || "";
    if (!LIVE_FEEDS.has(feed) || url.searchParams.getAll("feed").length !== 1 || Array.from(url.searchParams.keys()).some((key) => key !== "feed")) {
      return json(res, 400, { error: "Unsupported live feed" });
    }
    target = new URL("https://" + LIVE_HOST + LIVE_PREFIX + LIVE_FILES[feed]);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const upstream = await fetch(target, {
      // HEAD is answered from the same validated representation without forwarding HEAD upstream.
      method: "GET",
      signal: controller.signal,
      redirect: "error",
      cache: "no-store",
      headers: { Accept: "application/json", "User-Agent": "TGSRTC-Independent-Map/1.0" }
    });
    const contentType = upstream.headers.get("content-type") || "";
    const upstreamDate = Date.parse(upstream.headers.get("date") || "");
    const serverTime = Number.isFinite(upstreamDate) ? Math.floor(upstreamDate / 1000) : null;
    if (!upstream.ok || !/^application\/json\b/i.test(contentType)) {
      // Cancel the body so a large/error upstream page is not downloaded.
      if (upstream.body) await upstream.body.cancel().catch(() => {});
      return upstreamError(res, upstream.status);
    }
    const length = Number(upstream.headers.get("content-length") || 0);
    const limits = { positions: 35 * 1024 * 1024, info: 12 * 1024 * 1024, status: 1024 * 1024, transit: 8 * 1024 * 1024 };
    const limit = isLive ? limits[url.searchParams.get("feed")] : limits.transit;
    if (length > limit) { if (upstream.body) await upstream.body.cancel().catch(() => {}); return json(res, 502, { error: "Upstream response is too large" }); }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.length > limit) return json(res, 502, { error: "Upstream response is too large" });
    let parsed;
    try { parsed = JSON.parse(buffer.toString("utf8")); }
    catch (error) { return json(res, 502, { error: "Upstream returned invalid JSON" }); }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json(res, 502, { error: "Upstream returned an invalid document" });
    let output = parsed;
    if (isLive && url.searchParams.get("feed") === "positions") output = compactPositions(parsed);
    if (isLive && url.searchParams.get("feed") === "info") output = compactInfo(parsed);
    const serialized = JSON.stringify(output);
    // Vercel's non-streamed function response limit is 4.5 MB; stay below it after compaction.
    if (Buffer.byteLength(serialized) > RESPONSE_LIMIT) return json(res, 502, { error: "Processed response is too large" });
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Length", String(Buffer.byteLength(serialized)));
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    // This read-only proxy intentionally has no credentials or user-specific data.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Expose-Headers", "X-Data-Server-Time");
    if (serverTime !== null) res.setHeader("X-Data-Server-Time", String(serverTime));
    if (req.method === "HEAD") return res.end();
    res.end(serialized);
  } catch (error) {
    return upstreamError(res, error.name === "AbortError" ? 504 : 0, error);
  } finally { clearTimeout(timer); }
}

module.exports = handler;
module.exports.default = handler;
module.exports._private = { ENDPOINTS, LIVE_FEEDS, PARAMETERS };
