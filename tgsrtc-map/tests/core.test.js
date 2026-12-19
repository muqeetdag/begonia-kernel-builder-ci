const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const core = require(process.env.TGSRTC_TEST_CORE || "../public/core.js");

const stops = {
  a: ["Alpha", 17.36552, 78.58889],
  b: ["Beta", 17.36652, 78.58266],
  c: ["Charminar", 17.35843, 78.47392],
  d: ["Charminar North", 17.36, 78.47]
};

test("stop search ranks exact prefixes and escapes no data", () => {
  const results = core.searchStops(stops, "char", 8);
  assert.deepEqual(results.map((stop) => stop.id), ["c", "d"]);
  assert.equal(core.searchStops(stops, "", 8).length, 0);
  assert.equal(core.searchStops(stops, "missing", 8).length, 0);
});

test("route matching is exact per displayed route, not a substring", () => {
  assert.equal(core.routeMatches("219", "219"), true);
  assert.equal(core.routeMatches("219A", "219"), false);
  assert.equal(core.routeMatches("113M/217", "217"), true);
  assert.equal(core.routeMatches("217", "113M/217"), true);
  assert.equal(core.routeMatches("2170", "217"), false);
  assert.equal(core.routeMatches("", "217"), false);
  assert.equal(core.looksLikeRoute("90U/B"), true);
  assert.equal(core.looksLikeRoute("Charminar"), false);
  assert.equal(core.looksLikeBus("TS 09 Z 1001"), true);
  assert.equal(core.looksLikeBus("AP29Z2151"), true);
  assert.equal(core.looksLikeBus("219"), false);
});

test("service categories and accessibility filters are conservative", () => {
  assert.equal(core.serviceCategory("SEMI DELUXE", {}), "deluxe");
  assert.equal(core.serviceCategory("PALLEVELUGU", {}), "pallevelugu");
  assert.equal(core.serviceCategory("OTHER", { electric: true }), "electric");
  assert.equal(core.serviceCategory("UNKNOWN", {}), "other");
  assert.equal(core.matchesFilter({ category: "other", accessible: false }, "accessible"), false);
  assert.equal(core.matchesFilter({ category: "other", accessible: true }, "accessible"), true);
});

test("GTFS-RT parser uses metadata by vehicle id and computes real fix age", () => {
  const feed = { header: { timestamp: "1000" }, entity: [
    { id: "1", vehicle: { timestamp: "950", position: { latitude: 17.1, longitude: 78.2, bearing: 90, speed: 10 }, vehicle: { id: "1", label: "TS08Z0001" } } },
    { id: "2", vehicle: { timestamp: "100", position: { latitude: 18.1, longitude: 79.2 }, vehicle: { id: "2", licensePlate: "TG09Z0002" }, trip: { routeId: "219", tripId: "trip-2" } } },
    { id: "bad", vehicle: { position: { latitude: 200, longitude: 78 }, vehicle: { id: "bad" } } }
  ] };
  const info = { v: { "1": { service: "DELUXE", route: "100M", low_floor: true, ac: true }, "2": { service: "EXPRESS", electric: true } } };
  const result = core.normaliseFeed(feed, info, 1000);
  assert.equal(result.buses.length, 2);
  assert.equal(result.buses[0].route, "100M");
  assert.equal(result.buses[0].category, "deluxe");
  assert.equal(result.buses[0].accessible, true);
  assert.equal(result.buses[0].fixAge, 50);
  assert.equal(result.buses[0].speedKmh, 36);
  assert.equal(result.buses[1].route, "219");
  assert.equal(result.buses[1].electric, true);
  assert.equal(result.buses[1].stale, true);
  assert.equal(core.busFeature(result.buses[0]).geometry.coordinates[0], 78.2);
});

test("a stale feed is never clamped to its own header time", () => {
  const feed = { header: { timestamp: 1000 }, entity: [{ id: "1", vehicle: { timestamp: 990,
    position: { latitude: 17, longitude: 78 }, vehicle: { id: "1", label: "TS1" } } }] };
  const result = core.normaliseFeed(feed, { v: {} }, 2000);
  assert.equal(result.buses[0].fixAge, 1010);
  assert.equal(result.buses[0].stale, true);
});

test("segment decoder reads absolute coordinates followed by delta pairs", () => {
  const row = ["a", "b", 14, [7858897, 1736575, 75, -19, -631, 96], 1];
  const points = core.decodeSegment(row, stops);
  assert.deepEqual(points[0], [78.58889, 17.36552]); // actual stop connector
  assert.deepEqual(points[1], [78.58897, 17.36575]); // encoded road start
  assert.deepEqual(points[points.length - 1], [78.58266, 17.36652]);
  assert.equal(core.decodeSegment(["a", "b", 14, [1, 2, 3], 1], stops), null);
});

test("real pinned segment sample preserves its destination stop connector", () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, "../public/data/segs.json"), "utf8"));
  const realStops = JSON.parse(fs.readFileSync(path.join(__dirname, "../public/data/stops.json"), "utf8"));
  const row = data.segs[0];
  const points = core.decodeSegment(row, realStops);
  const destination = realStops[row[1]];
  assert.deepEqual(points[points.length - 1], [destination[2], destination[1]]);
  assert.ok(points.length >= 3);
});

test("route index combines identical trips and geometry marks missing segments", () => {
  const document = { services: {
    one: ["219", 0, "", "06:00", "Alpha", "Beta", ["a", "b"], ["06:00", "06:10"], []],
    two: ["219", 0, "", "07:00", "Alpha", "Beta", ["a", "b"], ["07:00", "07:10"], []],
    three: ["220", 0, "", "08:00", "Beta", "Charminar", ["b", "c"], ["08:00", "08:20"], []]
  } };
  const index = core.buildRouteIndex(document);
  assert.equal(index.routeCount, 2);
  assert.equal(index.variantCount, 2);
  assert.equal(index.byRoute.get("219")[0].trips, 2);
  assert.equal(index.byRoute.get("219")[0].first, "06:00");
  assert.equal(index.byRoute.get("219")[0].last, "07:00");
  assert.equal(core.searchRoutes(index, "21")[0].route, "219");
  const geometry = core.variantGeometry(index.byRoute.get("219")[0], new Map(), stops);
  assert.equal(geometry.missing, 1);
  assert.equal(geometry.coordinates.length, 2);
  assert.equal(geometry.stopPoints.length, 2);
});

test("offline departures are timetable values and roll into tomorrow", () => {
  const document = { services: { one: ["219", 0, "", "06:00", "Alpha", "Beta", ["a", "b"], ["06:00", "06:10"], []] } };
  const result = core.localDepartures(document, "b", 23 * 60, 5);
  assert.equal(result.length, 1);
  assert.equal(result[0].time, "06:10");
  assert.equal(result[0].inMin, 430);
  assert.equal(core.formatClock(result[0].minute), "06:10");
});

test("HTML escaping and age formatting are safe", () => {
  assert.equal(core.escapeHtml('<img src=x onerror="alert(1)">'), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  assert.equal(core.formatAge(5), "just now");
  assert.equal(core.formatAge(65), "1m ago");
});
