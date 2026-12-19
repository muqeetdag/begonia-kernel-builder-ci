"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const core = require(process.env.TGSRTC_TEST_CORE || "../public/core.js");

const stops = JSON.parse(fs.readFileSync(path.join(__dirname, "../public/data/stops.json"), "utf8"));
const segments = JSON.parse(fs.readFileSync(path.join(__dirname, "../public/data/segs.json"), "utf8"));

function rawEndpoints(row) {
  const encoded = row[3];
  let x = Number(encoded[0]);
  let y = Number(encoded[1]);
  const start = [x / 100000, y / 100000];
  for (let i = 2; i < encoded.length; i += 2) { x += Number(encoded[i]); y += Number(encoded[i + 1]); }
  return { start, end: [x / 100000, y / 100000] };
}

test("raw cumulative-delta endpoints independently match most referenced stops", () => {
  // This deliberately does not call decodeSegment: adding stop connectors must not make the test pass.
  const distances = [];
  for (const row of segments.segs) {
    const from = stops[row[0]];
    const to = stops[row[1]];
    const points = rawEndpoints(row);
    distances.push(core.coordinateDistanceMeters(points.start, [from[2], from[1]]));
    distances.push(core.coordinateDistanceMeters(points.end, [to[2], to[1]]));
  }
  distances.sort((a, b) => a - b);
  const percentile = (p) => distances[Math.floor((distances.length - 1) * p)];
  assert.equal(distances.length, segments.segs.length * 2);
  assert.ok(percentile(0.95) < 250, `p95 was ${percentile(0.95)} m`);
  assert.ok(percentile(0.99) < 500, `p99 was ${percentile(0.99)} m`);
  assert.ok(distances[distances.length - 1] > 500, "pinned data should retain known outliers for warning tests");
});

test("geometry reports long access connectors instead of hiding them", () => {
  const localStops = { a: ["A", 17, 78], b: ["B", 17.01, 78] };
  const row = ["a", "b", 1, [7800000, 1700000]];
  const points = core.decodeSegment(row, localStops);
  assert.ok(points.endGapMeters > 1000);
  const variant = { stopIds: ["a", "b"], times: ["06:00", "06:10"] };
  const geometry = core.variantGeometry(variant, new Map([["a>b", points]]), localStops);
  assert.equal(geometry.longConnectors, 1);
  assert.equal(geometry.connectorCount, 1);
  assert.ok(geometry.maxConnectorMeters > 1000);
});

test("offline departures retain repeated visits to the same stop", () => {
  const document = { services: { loop: ["10", 0, "", "06:00", "A", "B", ["a", "b", "a"], ["06:00", "06:10", "06:20"]] } };
  const result = core.localDepartures(document, "a", 5 * 60, 10);
  assert.deepEqual(result.map((item) => item.time), ["06:00", "06:20"]);
});

test("unknown fix age and missing speed are not presented as fresh zero values", () => {
  assert.equal(core.formatAge(Number.POSITIVE_INFINITY), "age unknown");
  const feed = { header: { timestamp: 1000 }, entity: [{ id: "1", vehicle: { position: { latitude: 17, longitude: 78 }, vehicle: { id: "1", label: "TS1" } } }] };
  const result = core.normaliseFeed(feed, { v: {} }, 1000);
  assert.equal(result.buses[0].speedKmh, null);
  assert.equal(core.busFeature(result.buses[0]).properties.speedKmh, null);
});

test("compact proxy feeds preserve unknown timestamps, speed and bearing", () => {
  const feed = { compact: "tgsrtc-v1", header: { timestamp: "1000" }, vehicles: [
    ["1", "TS09Z1001", 17.1, 78.2, null, null, null, "", "219", "", ""],
    ["2", "TS09Z1002", 17.2, 78.3, 90, 5, 950, "", "219", "", ""]
  ] };
  const result = core.normaliseFeed(feed, { v: {} }, 1000);
  assert.equal(result.buses[0].fixAge, Number.POSITIVE_INFINITY);
  assert.equal(result.buses[0].stale, true);
  assert.equal(result.buses[0].speedKmh, null);
  assert.equal(result.buses[0].bearing, null);
  assert.equal(result.buses[1].fixAge, 50);
  assert.equal(result.buses[1].speedKmh, 18);
  assert.equal(result.buses[1].route, "219");
});
