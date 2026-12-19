/* Small same-origin-first client. Direct public endpoints are a CORS-enabled fallback. */
(function () {
  "use strict";
  const LIVE_FILES = { positions: "vehicle_positions.json", info: "vehicles_info.json", status: "status.json" };
  const TRANSIT_ENDPOINTS = new Set(["stops", "departures", "buses", "route", "plan", "alerts"]);

  async function fetchJson(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || 15000);
    try {
      const response = await fetch(url, { signal: controller.signal, cache: "no-store", headers: { Accept: "application/json" } });
      let data = null;
      try { data = await response.json(); } catch (error) { /* handled below */ }
      if (!response.ok) {
        const message = data && data.error ? data.error : "HTTP " + response.status;
        throw new Error(message);
      }
      if (!data || typeof data !== "object") throw new Error("Invalid JSON response");
      const serverHeader = response.headers.get("x-data-server-time");
      const dateHeader = Date.parse(response.headers.get("date") || "");
      const serverTime = serverHeader !== null && Number.isFinite(Number(serverHeader)) && Number(serverHeader) > 0
        ? Number(serverHeader) : Number.isFinite(dateHeader) ? Math.floor(dateHeader / 1000) : null;
      if (serverTime !== null) Object.defineProperty(data, "__serverTime", { value: serverTime, enumerable: false });
      return data;
    } finally { clearTimeout(timer); }
  }

  async function firstAvailable(localUrl, directUrl, timeoutMs) {
    let localError;
    try { return await fetchJson(localUrl, timeoutMs); }
    catch (error) { localError = error; }
    try { return await fetchJson(directUrl, timeoutMs); }
    catch (error) {
      const combined = new Error("The public data service is unavailable. Check your connection and try again.");
      combined.cause = error;
      combined.localError = localError;
      throw combined;
    }
  }

  function live(feed) {
    const file = LIVE_FILES[feed];
    if (!file) return Promise.reject(new Error("Unknown live feed"));
    return firstAvailable("api/live?feed=" + encodeURIComponent(feed),
      "https://maps.reclaim.city/tgsrtc/rt/" + file, feed === "positions" ? 20000 : 15000);
  }

  function transit(endpoint, params) {
    if (!TRANSIT_ENDPOINTS.has(endpoint)) return Promise.reject(new Error("Unknown transit endpoint"));
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
    }
    const localQuery = new URLSearchParams(query);
    localQuery.set("endpoint", endpoint);
    const directQuery = new URLSearchParams(query);
    directQuery.set("system", "tgsrtc");
    return firstAvailable("api/transit?" + localQuery.toString(),
      "https://api.reclaim.city/transit/v1/" + endpoint + "?" + directQuery.toString(), 18000);
  }

  function local(path) {
    if (!/^[a-zA-Z0-9_./-]+$/.test(path) || path.includes("..")) return Promise.reject(new Error("Invalid local data path"));
    const match = /^data\/(stops\.json|services\.json|segs\.json)$/.exec(path);
    if (match) {
      const file = match[1];
      return firstAvailable("api/asset?type=data&file=" + encodeURIComponent(file),
        "https://maps.reclaim.city/tgsrtc/data/" + file, 18000);
    }
    return fetchJson(path, 15000);
  }

  window.TGSRTCApi = { live, transit, local, fetchJson };
})();
