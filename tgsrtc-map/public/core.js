/* TGSRTC Live Map — pure data helpers shared by the browser app and tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.TGSRTCCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CATEGORIES = {
    city: { label: "City Ordinary", color: "#e11d48" },
    express: { label: "Express", color: "#2563eb" },
    pallevelugu: { label: "Pallevelugu", color: "#16a34a" },
    deluxe: { label: "Deluxe / Metro", color: "#0891b2" },
    super: { label: "Super Luxury", color: "#9333ea" },
    electric: { label: "Electric", color: "#65a30d" },
    other: { label: "Other service", color: "#64748b" }
  };
  const STALE_AFTER_S = 600;
  const WARNING_AFTER_S = 300;

  function cleanText(value) {
    return String(value == null ? "" : value).trim();
  }

  function normaliseRoute(value) {
    return cleanText(value).toUpperCase().replace(/\s+/g, "");
  }

  function normaliseRegistration(value) {
    return cleanText(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function serviceCategory(service, info) {
    const text = cleanText(service).toUpperCase();
    const details = info || {};
    if (details.electric === true || /ELECTRIC|E-METRO|E METRO|GREEN BUS|E-BUS/.test(text)) return "electric";
    if (/PALLE ?VELUGU|PALLEVELUGU/.test(text)) return "pallevelugu";
    if (/SUPER\s*LUXURY|RAJADHANI|LAHARI/.test(text)) return "super";
    if (/DELUXE|METRO|VAJRA|SEMI/.test(text)) return "deluxe";
    if (/EXPRESS/.test(text)) return "express";
    if (/ORDINARY|CITY|BUS/.test(text)) return "city";
    return "other";
  }

  function matchesFilter(bus, filter) {
    const wanted = cleanText(filter || "all").toLowerCase();
    if (!wanted || wanted === "all" || wanted === "live") return true;
    if (wanted === "accessible") return bus.accessible === true;
    if (wanted === "electric") return bus.electric === true || bus.category === "electric";
    return bus.category === wanted;
  }

  function routeMatches(busRoute, wantedRoute) {
    const wanted = normaliseRoute(wantedRoute);
    if (!wanted) return true;
    const actual = normaliseRoute(busRoute);
    if (!actual) return false;
    if (actual === wanted) return true;
    const actualParts = actual.split(/[,;|/]/).map(normaliseRoute).filter(Boolean);
    const wantedParts = wanted.split(/[,;|/]/).map(normaliseRoute).filter(Boolean);
    return actualParts.some((part) => wantedParts.includes(part));
  }

  function looksLikeRoute(value) {
    const route = normaliseRoute(value);
    return /^\d{1,4}[A-Z0-9_]*(?:[\/\-][0-9A-Z_]{1,12})*$/.test(route);
  }

  function displayRoute(info, trip) {
    const shown = cleanText(info.route);
    if (shown) return shown;
    const routeId = cleanText(trip.routeId);
    return looksLikeRoute(routeId) ? routeId : "";
  }

  function normaliseFeed(feed, vehicleInfo, nowSeconds) {
    let entities = feed && Array.isArray(feed.entity) ? feed.entity : [];
    if (feed && feed.compact === "tgsrtc-v1" && Array.isArray(feed.vehicles)) {
      entities = feed.vehicles.filter((row) => Array.isArray(row)).map((row) => ({
        id: cleanText(row[0]),
        vehicle: {
          timestamp: row[6], position: { latitude: row[2], longitude: row[3], bearing: row[4], speed: row[5] },
          vehicle: { id: cleanText(row[0]), label: cleanText(row[1]), licensePlate: cleanText(row[1]) },
          trip: { tripId: cleanText(row[7]), routeId: cleanText(row[8]) },
          stopId: cleanText(row[9]), currentStatus: cleanText(row[10])
        }
      }));
    }
    const infoRoot = vehicleInfo && vehicleInfo.v && typeof vehicleInfo.v === "object" ? vehicleInfo.v : {};
    const headerTime = Number(feed && feed.header && feed.header.timestamp);
    const clientNow = Number(nowSeconds);
    const fallbackNow = Number.isFinite(clientNow) && clientNow > 0 ? clientNow : Math.floor(Date.now() / 1000);
    const feedTime = Number.isFinite(headerTime) && headerTime > 0 ? headerTime : fallbackNow;
    // The caller supplies the best available current time (ideally upstream HTTP Date).
    // Never clamp a stale feed to its own header: that would make old fixes look fresh.
    const referenceNow = fallbackNow;
    const buses = [];

    for (const entity of entities) {
      const vehicle = entity && entity.vehicle;
      const position = vehicle && vehicle.position;
      if (!vehicle || !position) continue;
      const lat = Number(position.latitude);
      const lon = Number(position.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      const identity = vehicle.vehicle || {};
      const id = cleanText(identity.id || entity.id);
      if (!id) continue;
      const info = infoRoot[id] || {};
      const trip = vehicle.trip || {};
      const service = cleanText(info.service || "OTHER");
      const category = serviceCategory(service, info);
      const timestamp = Number(vehicle.timestamp);
      const hasFixTime = vehicle.timestamp !== null && vehicle.timestamp !== undefined && vehicle.timestamp !== "" && Number.isFinite(timestamp) && timestamp > 0;
      const fixTime = hasFixTime ? timestamp : Number.NaN;
      const speedMs = Number(position.speed);
      const hasSpeed = position.speed !== null && position.speed !== undefined && position.speed !== "" && Number.isFinite(speedMs) && speedMs >= 0;
      const rawBearing = Number(position.bearing);
      const hasBearing = position.bearing !== null && position.bearing !== undefined && position.bearing !== "" && Number.isFinite(rawBearing);
      const bearing = hasBearing ? rawBearing : null;
      const fixAge = hasFixTime ? Math.max(0, referenceNow - fixTime) : Number.POSITIVE_INFINITY;

      buses.push({
        id,
        reg: cleanText(identity.label || identity.licensePlate || id),
        lat, lon,
        bearing,
        speedKmh: hasSpeed ? speedMs * 3.6 : null,
        fixTime,
        fixAge,
        stale: fixAge > STALE_AFTER_S,
        route: displayRoute(info, trip),
        tripId: cleanText(trip.tripId || ""),
        stopId: cleanText(vehicle.stopId || ""),
        status: cleanText(vehicle.currentStatus || info.status || ""),
        tripState: cleanText(info.trip || ""),
        service,
        category,
        color: CATEGORIES[category].color,
        accessible: info.low_floor === true,
        electric: info.electric === true || category === "electric",
        ac: info.ac === true,
        depot: cleanText(info.depot || ""),
        operator: cleanText(info.operator || ""),
        nextStop: cleanText(info.next_stop || ""),
        nextStopAt: cleanText(info.next_stop_at || ""),
        nextStopEta: cleanText(info.next_stop_eta || "")
      });
    }
    return { buses, feedTime, referenceNow };
  }

  function busFeature(bus) {
    return {
      type: "Feature",
      id: bus.id,
      geometry: { type: "Point", coordinates: [bus.lon, bus.lat] },
      properties: {
        id: bus.id, reg: bus.reg, route: bus.route, service: bus.service,
        category: bus.category, color: bus.color, bearing: Number.isFinite(bus.bearing) ? Math.round(bus.bearing) : null,
        speedKmh: Number.isFinite(bus.speedKmh) ? Math.round(bus.speedKmh) : null,
        fixAge: Number.isFinite(bus.fixAge) ? Math.round(bus.fixAge) : null,
        stale: bus.stale, accessible: bus.accessible, electric: bus.electric
      }
    };
  }

  function searchStops(stops, query, limit) {
    const needle = cleanText(query).toLowerCase();
    const max = Math.max(1, Math.min(50, Number(limit) || 8));
    if (!needle || !stops || typeof stops !== "object") return [];
    const ranked = [];
    for (const [id, value] of Object.entries(stops)) {
      if (!Array.isArray(value)) continue;
      const name = cleanText(value[0]);
      const lat = Number(value[1]);
      const lon = Number(value[2]);
      if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const haystack = name.toLowerCase();
      const index = haystack.indexOf(needle);
      if (index < 0) continue;
      ranked.push({ id, name, lat, lon, rank: index === 0 ? 0 : 1 });
    }
    ranked.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || a.name.localeCompare(b.name));
    return ranked.slice(0, max).map(({ id, name, lat, lon }) => ({ id, name, lat, lon }));
  }

  function timeMinutes(value) {
    const match = /^(\d{1,3}):(\d{2})/.exec(cleanText(value));
    return match ? Number(match[1]) * 60 + Number(match[2]) : Number.POSITIVE_INFINITY;
  }

  function buildRouteIndex(servicesDocument) {
    const source = servicesDocument && servicesDocument.services && typeof servicesDocument.services === "object"
      ? servicesDocument.services : {};
    const byRoute = new Map();
    const variants = new Map();
    for (const [serviceId, value] of Object.entries(source)) {
      if (!Array.isArray(value) || !Array.isArray(value[6]) || !Array.isArray(value[7])) continue;
      const route = cleanText(value[0]);
      const stopIds = value[6].filter((id) => cleanText(id)).map(cleanText);
      if (!route || stopIds.length < 2 || stopIds.length !== value[7].length) continue;
      const from = cleanText(value[4]);
      const to = cleanText(value[5]);
      const first = cleanText(value[3]);
      const key = [normaliseRoute(route), from, to, stopIds.join(",")].join("|");
      let variant = variants.get(key);
      if (!variant) {
        variant = { id: cleanText(serviceId), key, route, from, to, stopIds,
          times: value[7].map(cleanText), first, last: first, trips: 0 };
        variants.set(key, variant);
        const routeKey = normaliseRoute(route);
        if (!byRoute.has(routeKey)) byRoute.set(routeKey, []);
        byRoute.get(routeKey).push(variant);
      }
      variant.trips += 1;
      if (timeMinutes(first) < timeMinutes(variant.first)) variant.first = first;
      if (timeMinutes(first) > timeMinutes(variant.last)) variant.last = first;
    }
    for (const list of byRoute.values()) {
      list.sort((a, b) => b.trips - a.trips || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
    }
    return { byRoute, variants, routeCount: byRoute.size, variantCount: variants.size };
  }

  function searchRoutes(index, query, limit) {
    const needle = normaliseRoute(query);
    const max = Math.max(1, Math.min(30, Number(limit) || 8));
    if (!needle || !index || !(index.byRoute instanceof Map)) return [];
    const results = [];
    for (const [route, variants] of index.byRoute) {
      if (!route.includes(needle)) continue;
      results.push({ route, variants, rank: route === needle ? 0 : route.startsWith(needle) ? 1 : 2 });
    }
    results.sort((a, b) => a.rank - b.rank || a.route.length - b.route.length || a.route.localeCompare(b.route, undefined, { numeric: true }));
    return results.slice(0, max);
  }

  function coordinateDistanceMeters(a, b) {
    const radius = 6371000;
    const rad = Math.PI / 180;
    const dLat = (Number(b[1]) - Number(a[1])) * rad;
    const dLon = (Number(b[0]) - Number(a[0])) * rad;
    const lat1 = Number(a[1]) * rad;
    const lat2 = Number(b[1]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function decodeSegment(row, stops) {
    if (!Array.isArray(row) || row.length < 4 || !Array.isArray(row[3])) return null;
    const encoded = row[3];
    if (encoded.length < 2 || encoded.length % 2 !== 0 || encoded.some((n) => !Number.isFinite(Number(n)))) return null;
    const from = stops && stops[row[0]];
    const to = stops && stops[row[1]];
    if (!Array.isArray(from) || !Array.isArray(to)) return null;
    let x = Number(encoded[0]);
    let y = Number(encoded[1]);
    const points = [[x / 100000, y / 100000]];
    for (let i = 2; i < encoded.length; i += 2) {
      x += Number(encoded[i]);
      y += Number(encoded[i + 1]);
      points.push([x / 100000, y / 100000]);
    }
    if (points.some(([lon, lat]) => !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)) return null;
    const fromPoint = [Number(from[2]), Number(from[1])];
    const toPoint = [Number(to[2]), Number(to[1])];
    if (!fromPoint.every(Number.isFinite) || !toPoint.every(Number.isFinite)) return null;
    const different = (a, b) => Math.abs(a[0] - b[0]) > 0.000001 || Math.abs(a[1] - b[1]) > 0.000001;
    // OSRM snaps to the road network, so its endpoints need not equal the stop.
    // Preserve those straight access connectors, but measure them instead of hiding them.
    const startGapMeters = coordinateDistanceMeters(points[0], fromPoint);
    const endGapMeters = coordinateDistanceMeters(points[points.length - 1], toPoint);
    if (different(points[0], fromPoint)) points.unshift(fromPoint);
    if (different(points[points.length - 1], toPoint)) points.push(toPoint);
    points.startGapMeters = startGapMeters;
    points.endGapMeters = endGapMeters;
    return points;
  }

  function buildSegmentIndex(segmentsDocument, stops) {
    const rows = segmentsDocument && Array.isArray(segmentsDocument.segs) ? segmentsDocument.segs : [];
    const index = new Map();
    let invalid = 0;
    for (const row of rows) {
      const points = decodeSegment(row, stops);
      if (!points) { invalid += 1; continue; }
      index.set(cleanText(row[0]) + ">" + cleanText(row[1]), points);
    }
    return { index, invalid };
  }

  function variantGeometry(variant, segmentIndex, stops) {
    const coordinates = [];
    let missing = 0;
    let connectorCount = 0;
    let longConnectors = 0;
    let maxConnectorMeters = 0;
    const stopPoints = [];
    const measureConnector = (meters) => {
      if (!Number.isFinite(meters) || meters <= 1) return;
      connectorCount += 1;
      maxConnectorMeters = Math.max(maxConnectorMeters, meters);
      if (meters > 500) longConnectors += 1;
    };
    for (let i = 0; i < variant.stopIds.length; i += 1) {
      const id = variant.stopIds[i];
      const stop = stops[id];
      if (!Array.isArray(stop)) continue;
      const point = [Number(stop[2]), Number(stop[1])];
      if (!point.every(Number.isFinite)) continue;
      stopPoints.push({ id, name: cleanText(stop[0]), coordinates: point, time: variant.times[i] || "" });
      if (i === 0) continue;
      const previousId = variant.stopIds[i - 1];
      const previous = stops[previousId];
      if (!Array.isArray(previous)) continue;
      const previousPoint = [Number(previous[2]), Number(previous[1])];
      let segment = segmentIndex instanceof Map ? segmentIndex.get(previousId + ">" + id) : null;
      if (!segment) {
        segment = [previousPoint, point];
        missing += 1;
        measureConnector(coordinateDistanceMeters(previousPoint, point));
      } else {
        measureConnector(segment.startGapMeters);
        measureConnector(segment.endGapMeters);
      }
      for (const coordinate of segment) {
        const last = coordinates[coordinates.length - 1];
        if (!last || last[0] !== coordinate[0] || last[1] !== coordinate[1]) coordinates.push(coordinate);
      }
    }
    return { coordinates, stopPoints, missing, connectorCount, longConnectors, maxConnectorMeters };
  }

  function localDepartures(servicesDocument, stopId, nowMinutes, limit) {
    const source = servicesDocument && servicesDocument.services ? servicesDocument.services : {};
    const wanted = cleanText(stopId);
    const now = Number.isFinite(Number(nowMinutes)) ? Number(nowMinutes) : 0;
    const max = Math.max(1, Math.min(100, Number(limit) || 20));
    const departures = [];
    for (const value of Object.values(source)) {
      if (!Array.isArray(value) || !Array.isArray(value[6]) || !Array.isArray(value[7])) continue;
      for (let index = 0; index < value[6].length; index += 1) {
        if (cleanText(value[6][index]) !== wanted) continue;
        const rawMinutes = timeMinutes(value[7][index]);
        if (!Number.isFinite(rawMinutes)) continue;
        let minute = rawMinutes;
        while (minute < now) minute += 1440;
        departures.push({ route: cleanText(value[0]), towards: cleanText(value[5]), time: cleanText(value[7][index]),
          minute, inMin: minute - now, origin: cleanText(value[4]) });
      }
    }
    departures.sort((a, b) => a.minute - b.minute || a.route.localeCompare(b.route, undefined, { numeric: true }));
    return departures.slice(0, max);
  }

  function formatAge(seconds) {
    if (!Number.isFinite(Number(seconds))) return "age unknown";
    const value = Math.max(0, Math.round(Number(seconds)));
    if (value < 10) return "just now";
    if (value < 60) return value + "s ago";
    if (value < 3600) return Math.floor(value / 60) + "m ago";
    return Math.floor(value / 3600) + "h ago";
  }

  function formatClock(minutes) {
    const value = ((Math.round(Number(minutes) || 0) % 1440) + 1440) % 1440;
    return String(Math.floor(value / 60)).padStart(2, "0") + ":" + String(value % 60).padStart(2, "0");
  }

  function escapeHtml(value) {
    return cleanText(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function looksLikeBus(value) {
    return /^(?:TS|TG|AP)\d{2}[A-Z0-9]{4,12}$/.test(normaliseRegistration(value));
  }

  return { CATEGORIES, STALE_AFTER_S, WARNING_AFTER_S, cleanText, normaliseRoute,
    normaliseRegistration, serviceCategory, matchesFilter, routeMatches, normaliseFeed,
    busFeature, searchStops, buildRouteIndex, searchRoutes, decodeSegment, buildSegmentIndex,
    variantGeometry, localDepartures, formatAge, formatClock, escapeHtml, looksLikeBus,
    looksLikeRoute, timeMinutes, coordinateDistanceMeters };
});
