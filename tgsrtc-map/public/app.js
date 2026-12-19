(function () {
  "use strict";
  const core = window.TGSRTCCore;
  const api = window.TGSRTCApi;
  const $ = (id) => document.getElementById(id);
  const esc = core.escapeHtml;
  const STORE_KEY = "tgsrtc-independent-settings-v1";

  function readSettings() {
    try {
      const value = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
      return {
        theme: ["light", "dark", "system"].includes(value.theme) ? value.theme : "system",
        refresh: [0, 15, 30, 60].includes(Number(value.refresh)) ? Number(value.refresh) : 30,
        showStops: value.showStops !== false
      };
    } catch (error) { return { theme: "system", refresh: 30, showStops: true }; }
  }
  function saveSettings() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.settings)); } catch (error) { /* private mode */ }
  }

  const state = {
    settings: readSettings(),
    stops: {}, services: null, routeIndex: null, segmentIndex: null, networkPromise: null,
    buses: [], vehicleInfo: null, metadataAt: 0, feedTime: 0, clockOffset: 0,
    lastSuccess: 0, lastError: null, liveLoading: false, liveTimer: null, ageTimer: null,
    filter: "all", routeFilter: "", visibleBuses: [], markerCapped: false,
    selectedBus: null, selectedStop: null, selectedRoute: null,
    stopRequest: 0, routeRequest: 0, journeyRequest: 0,
    mapView: null, mapAttempted: false,
    searchResults: [], searchActive: -1, searchTimer: null, searchSequence: 0,
    toastTimer: null, noticeTimer: null, restored: false
  };

  function resolvedTheme() {
    if (state.settings.theme !== "system") return state.settings.theme;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function nowSeconds() { return Date.now() / 1000 + state.clockOffset; }
  function istMinutes() {
    const ist = new Date((nowSeconds() + 330 * 60) * 1000);
    return ist.getUTCHours() * 60 + ist.getUTCMinutes();
  }
  function distanceMeters(aLat, aLon, bLat, bLon) {
    const radius = 6371000;
    const rad = Math.PI / 180;
    const dLat = (bLat - aLat) * rad;
    const dLon = (bLon - aLon) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * radius * Math.asin(Math.sqrt(a));
  }
  function formatDistance(meters) {
    if (!Number.isFinite(meters)) return "";
    return meters < 1000 ? Math.round(meters) + " m" : (meters / 1000).toFixed(1) + " km";
  }
  function showToast(message) {
    clearTimeout(state.toastTimer);
    $("toast").textContent = message;
    $("toast").hidden = false;
    state.toastTimer = setTimeout(() => { $("toast").hidden = true; }, 3600);
  }
  function showMapNotice(message, sticky) {
    clearTimeout(state.noticeTimer);
    $("map-notice").textContent = message;
    $("map-notice").hidden = !message;
    if (message && !sticky) state.noticeTimer = setTimeout(() => { $("map-notice").hidden = true; }, 6000);
  }
  function setTab(tab) {
    const journey = tab === "journey";
    $("live-panel").hidden = journey;
    $("journey-panel").hidden = !journey;
    $("live-tab").setAttribute("aria-selected", String(!journey));
    $("journey-tab").setAttribute("aria-selected", String(journey));
  }

  const INFO = {
    about: () => ({
      title: "About this independent map",
      html: `<div class="independent-banner"><strong>Independent · Unofficial</strong><br>This website is not operated by TGSRTC, the Telangana government, or reclaim.city. It does not sell tickets and does not provide official service guarantees.</div>
        <h3>What you can do</h3><ul><li>Search stops, route numbers and bus registrations.</li><li>See real GPS fixes, service categories and last-fix age.</li><li>Inspect route variants, stop timetables and geometry cautions.</li><li>Plan with the public weekday timetable and check live arrivals separately.</li></ul>
        <h3>Read with care</h3><p>A vehicle marker is only as current as its GPS fix. A bus at a terminus can go about 10 minutes without a new fix. Older markers are dimmed and labelled as last known positions. Feed failures never get replaced with invented positions.</p><p>Journey and open-data departure times are <strong>timetable times</strong>, not live predictions. Sundays, holidays, diversions and cancellations may differ. Verify with official TGSRTC channels before travel.</p>
        <h3>Interface credit</h3><p>Designed and built by <strong>MUQEET AHMED</strong>. Support: <a href="https://t.me/drkmuqeet" target="_blank" rel="noopener noreferrer">@drkmuqeet</a>.</p>`
    }),
    support: () => ({
      title: "Support & feedback",
      html: `<h3>Telegram</h3><p>For feedback about this independent website, contact <strong>MUQEET AHMED</strong>:</p><a class="support-link" href="https://t.me/drkmuqeet" target="_blank" rel="noopener noreferrer">@drkmuqeet ↗</a><h3>Bus service help</h3><p>This is not a TGSRTC helpdesk. For refunds, lost property, complaints or official service updates, please use official TGSRTC channels. Do not send personal or payment information through this map.</p>`
    }),
    attribution: () => ({
      title: "Data & attribution",
      html: `<h3>Map</h3><ul><li>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>.</li><li>Tiles and styles: <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>; <a href="https://openmaptiles.org" target="_blank" rel="noopener noreferrer">OpenMapTiles</a>.</li><li>Rendering: <a href="https://maplibre.org" target="_blank" rel="noopener noreferrer">MapLibre GL JS 4.7.1</a> (3-Clause BSD; pinned asset proxy; licence included).</li><li>The original service also credits <strong>Survey of India / DataMeet</strong> for map data.</li></ul>
        <h3>Routes, stops and live data</h3><p><strong>reclaim.city — <a href="https://github.com/reclaimchennai/tgsrtc" target="_blank" rel="noopener noreferrer">github.com/reclaimchennai/tgsrtc</a></strong>, ODbL 1.0 / DbCL 1.0. Public web data loads from <code>maps.reclaim.city/tgsrtc/data/</code>. The development/test snapshot is pinned to commit <code>a53ab2ae775c094b9c2c15b09449a652a0cad64c</code>; upstream documents carry their own version IDs. The licence and source notice are included.</p><ul><li>City routes, stops, timetables and shapes: <strong>Open Data Telangana</strong>, TGSRTC GTFS, under its own terms.</li><li>District services and observed times: public <strong>TGSRTC Bus Tracking</strong>, collected by reclaim.city.</li><li>Road segments: <strong>OpenStreetMap</strong>, routed with OSRM.</li><li>Live positions and arrivals: reclaim.city GTFS-Realtime and public transit API.</li></ul>
        <h3>Original service credits</h3><p>The reference service also acknowledges fixes and contributions from <strong>@CityOrdinary</strong>, <strong>@SripadUllas</strong> and <strong>Hyd Transit</strong>, and <strong>Hyderabad Urban Observatory</strong> occupancy estimates. This independent interface does not display occupancy estimates.</p>
        <h3>Independent interface</h3><p>Interface code and original bus icons: <strong>MUQEET AHMED</strong>. No original website source code, logos or screenshot assets are bundled. This notice does not imply endorsement by any data provider or TGSRTC.</p>`
    })
  };
  function openInfo(kind) {
    const info = INFO[kind] || INFO.about;
    const content = info();
    if ($("settings-dialog").open) $("settings-dialog").close();
    $("info-title").textContent = content.title;
    $("info-content").innerHTML = content.html;
    if (!$("info-dialog").open) $("info-dialog").showModal();
  }

  function applyTheme() {
    const theme = resolvedTheme();
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#1c191c" : "#9f1239";
    const radio = document.querySelector(`input[name="theme"][value="${state.settings.theme}"]`);
    if (radio) radio.checked = true;
    if (state.mapView && state.mapView.map && state.mapView.theme !== theme) state.mapView.setTheme(theme).catch(() => showMapNotice("Theme changed, but the map style could not be refreshed."));
  }
  function syncSettings() {
    $("refresh-setting").value = String(state.settings.refresh);
    $("stops-setting").checked = state.settings.showStops;
    const radio = document.querySelector(`input[name="theme"][value="${state.settings.theme}"]`);
    if (radio) radio.checked = true;
  }

  function setFeedStatus(kind, text, retry) {
    const element = $("feed-status");
    element.className = "feed-status" + (kind ? " " + kind : "");
    $("feed-status-text").textContent = text;
    $("feed-retry").hidden = !retry;
  }
  function freshnessText() {
    if (!state.lastSuccess) return "Live feed unavailable · search and timetables still work";
    const feedAge = Math.max(0, nowSeconds() - state.feedTime);
    const prefix = feedAge > 120 ? "Feed delayed " + core.formatAge(feedAge) : "Live · " + state.buses.length + " GPS fixes";
    return prefix + " · checked " + core.formatAge((Date.now() - state.lastSuccess) / 1000);
  }
  function updateFreshness() {
    if (state.liveLoading) return;
    if (state.lastError) setFeedStatus("offline", state.lastSuccess ? "Update failed · showing last successful feed" : freshnessText(), true);
    else if (state.lastSuccess) setFeedStatus(nowSeconds() - state.feedTime > 120 ? "stale" : "", freshnessText(), false);
  }
  function scheduleLive() {
    clearTimeout(state.liveTimer);
    if (!state.settings.refresh || document.hidden) return;
    state.liveTimer = setTimeout(() => refreshLive(), state.settings.refresh * 1000);
  }

  async function refreshLive() {
    if (state.liveLoading) return;
    clearTimeout(state.liveTimer);
    state.liveLoading = true;
    state.lastError = null;
    $("refresh-button").classList.add("loading");
    $("refresh-button").disabled = true;
    setFeedStatus("loading", state.lastSuccess ? "Refreshing live buses…" : "Connecting to live feed…", false);
    const needInfo = !state.vehicleInfo || Date.now() - state.metadataAt > 300000;
    try {
      const infoPromise = needInfo ? api.live("info").catch(() => null) : Promise.resolve(null);
      const [feed, info] = await Promise.all([api.live("positions"), infoPromise]);
      const validFeed = feed && (Array.isArray(feed.entity) || (feed.compact === "tgsrtc-v1" && Array.isArray(feed.vehicles)));
      if (!validFeed) throw new Error("Invalid vehicle feed");
      if (info && info.v && typeof info.v === "object") {
        state.vehicleInfo = info;
        state.metadataAt = Date.now();
      }
      const referenceNow = Number.isFinite(feed.__serverTime) ? feed.__serverTime : Date.now() / 1000;
      const result = core.normaliseFeed(feed, state.vehicleInfo, referenceNow);
      state.clockOffset = result.referenceNow - Date.now() / 1000;
      state.buses = result.buses;
      state.feedTime = result.feedTime;
      state.lastSuccess = Date.now();
      if (state.selectedBus) {
        const selectedReg = core.normaliseRegistration(state.selectedBus.reg);
        const current = state.buses.find((bus) => bus.id === state.selectedBus.id || core.normaliseRegistration(bus.reg) === selectedReg);
        state.selectedBus = current || Object.assign({}, state.selectedBus, { stale: true, feedMissing: true });
      }
      state.mapView.setBuses(state.buses);
      state.mapView.setSelectedBus(state.selectedBus);
      state.mapView.update();
      setFeedStatus(nowSeconds() - state.feedTime > 120 ? "stale" : "", freshnessText(), false);
      if (needInfo && !state.vehicleInfo) showMapNotice("Bus positions loaded; service categories are not available right now.");
      renderSelectedCard();
      renderBusList();
    } catch (error) {
      state.lastError = error;
      setFeedStatus("offline", state.lastSuccess ? "Update failed · showing last successful feed" : freshnessText(), true);
      renderBusList();
    } finally {
      state.liveLoading = false;
      $("refresh-button").classList.remove("loading");
      $("refresh-button").disabled = false;
      scheduleLive();
    }
  }

  function ageVisibleBuses() {
    if (!state.buses.length || state.liveLoading) return;
    const now = nowSeconds();
    for (const bus of state.buses) {
      const age = now - bus.fixTime;
      bus.fixAge = Number.isFinite(age) ? Math.max(0, age) : Number.POSITIVE_INFINITY;
      bus.stale = !Number.isFinite(bus.fixAge) || bus.fixAge > core.STALE_AFTER_S;
    }
    if (state.selectedBus && state.buses.some((bus) => bus.id === state.selectedBus.id)) {
      state.selectedBus = state.buses.find((bus) => bus.id === state.selectedBus.id);
    }
    state.mapView.setBuses(state.buses);
    state.mapView.setSelectedBus(state.selectedBus);
    state.mapView.update();
    updateFreshness();
    renderBusList();
    if (state.selectedBus || state.selectedStop) renderSelectedCard();
  }

  function currentPredicate(bus) {
    return core.matchesFilter(bus, state.filter) && core.routeMatches(bus.route, state.routeFilter);
  }
  function applyFilter() {
    state.mapView.setFilter(currentPredicate);
    state.mapView.update();
    $("live-filter").classList.toggle("active", state.filter === "all" && !state.routeFilter);
    $("live-filter").setAttribute("aria-pressed", String(state.filter === "all" && !state.routeFilter));
    $("filter-count").textContent = state.filter === "all" ? "" : "1";
    document.querySelectorAll('input[name="bus-filter"]').forEach((input) => { input.checked = input.value === state.filter; });
    renderBusList();
  }
  function renderFilterOptions() {
    const options = [{ value: "all", label: "All services", color: "#be123c" }].concat(
      Object.entries(core.CATEGORIES).map(([value, details]) => ({ value, label: details.label, color: details.color })),
      [{ value: "accessible", label: "Accessible ramp", color: "#0891b2" }]
    );
    $("filter-options").innerHTML = options.map((option) => `<label class="filter-option"><input type="radio" name="bus-filter" value="${esc(option.value)}" ${state.filter === option.value ? "checked" : ""}><span><i class="category-dot" style="--category:${esc(option.color)}"></i>${esc(option.label)}</span></label>`).join("");
  }

  function renderLiveCount() {
    const count = state.visibleBuses.length;
    $("live-count").textContent = state.markerCapped ? "1800+" : String(count);
    $("live-count").title = state.markerCapped ? "More than 1800 buses in view; zoom in to reduce clutter" : "Buses in current map view";
  }
  function busRow(bus, center) {
    const distance = distanceMeters(center.lat, center.lng, bus.lat, bus.lon);
    const speed = Number.isFinite(bus.speedKmh) ? Math.round(bus.speedKmh) + " km/h" : "Speed —";
    const features = [bus.accessible ? "RAMP" : "", bus.electric ? "EV" : "", bus.ac ? "AC" : ""].filter(Boolean).join(" · ");
    return `<button class="bus-row ${bus.stale ? "is-stale" : ""} ${state.selectedBus && state.selectedBus.id === bus.id ? "selected" : ""}" data-bus-id="${esc(bus.id)}" aria-label="Bus ${esc(bus.reg)}, route ${esc(bus.route || "unknown")}, fix ${esc(core.formatAge(bus.fixAge))}">
      <span class="route-badge ${bus.route ? "" : "unknown"}">${esc(bus.route || "—")}</span>
      <span class="bus-main"><strong>${esc(bus.reg)}${features ? `<span class="bus-features">${esc(features)}</span>` : ""}</strong><small>${esc(bus.service !== "OTHER" ? bus.service : core.CATEGORIES[bus.category].label)} · ${esc(formatDistance(distance))} from map centre</small></span>
      <span class="bus-meta"><strong>${esc(speed)}</strong><small class="fix-age ${bus.stale ? "stale" : ""}">${bus.stale ? "Last fix " : ""}${esc(core.formatAge(bus.fixAge))}</small></span>
    </button>`;
  }
  function renderBusList() {
    renderLiveCount();
    const mapAvailable = state.mapView.mapReady;
    let buses = mapAvailable ? state.visibleBuses.slice() : state.buses.filter(currentPredicate);
    const center = state.mapView.getCenter();
    buses.sort((a, b) => distanceMeters(center.lat, center.lng, a.lat, a.lon) - distanceMeters(center.lat, center.lng, b.lat, b.lon) || a.fixAge - b.fixAge);
    $("panel-title").textContent = state.routeFilter ? "Route " + state.routeFilter + " buses" : "Buses in map view";
    $("panel-subtitle").textContent = mapAvailable ? `${buses.length} matching in view · ${state.buses.length} in latest feed` : "Accessible list · map is unavailable";
    $("list-caption").textContent = state.lastError && !state.lastSuccess ? "LIVE FEED UNAVAILABLE" : "LIVE GPS FIXES · OLDEST FIX LABELLED";
    if (!buses.length) {
      let title = "No buses match this view";
      let copy = "Move or zoom the map, or clear the filters.";
      if (state.lastError && !state.lastSuccess) { title = "Live feed unavailable"; copy = "Check your connection and retry. Stop search and timetable planning can still work."; }
      else if (!state.liveLoading && !state.buses.length && state.lastSuccess) { title = "No GPS positions in this feed"; copy = "The feed responded but contained no valid vehicle positions."; }
      $("bus-list").innerHTML = `<div class="empty-state"><strong>${esc(title)}</strong>${esc(copy)}${state.lastError ? '<br><button class="small-button" data-action="retry-live">Retry live feed</button>' : ""}</div>`;
      return;
    }
    const capped = buses.length > 80;
    $("bus-list").innerHTML = buses.slice(0, 80).map((bus) => busRow(bus, center)).join("") + (capped ? `<div class="empty-state">Showing the nearest 80 of ${buses.length} matching buses. Zoom in or search a registration.</div>` : "") + (state.markerCapped ? '<div class="empty-state">Map markers are capped at 1,800 for performance. Zoom in to see more detail.</div>' : "");
  }

  function detailItem(label, value) {
    return `<div class="detail-item"><small>${esc(label)}</small><strong>${esc(value || "—")}</strong></div>`;
  }
  function cardActions(type) {
    return `<div class="card-actions">${type === "bus" ? '<button class="small-button" data-action="center-bus">Centre on map</button>' : ""}${type === "stop" ? '<button class="small-button" data-action="refresh-stop">Refresh arrivals</button>' : ""}<button class="small-button" data-action="copy-link">Copy view link</button><button class="small-button" data-action="close-${type}">Close</button></div>`;
  }
  function renderBusCard(bus) {
    const flags = [bus.accessible ? "Wheelchair ramp reported" : "", bus.electric ? "Electric" : "", bus.ac ? "Air conditioned" : ""].filter(Boolean).join(" · ");
    return `<div class="card-topline"><div><h3>${esc(bus.reg)}</h3><p>Vehicle ID ${esc(bus.id)}</p></div><button class="card-close" data-action="close-bus" aria-label="Close bus details">×</button></div>
      <div class="card-route-line" style="margin-top:12px"><span class="route-badge ${bus.route ? "" : "unknown"}">${esc(bus.route || "—")}</span><div><strong>${esc(bus.service !== "OTHER" ? bus.service : core.CATEGORIES[bus.category].label)}</strong><small>${esc(bus.status || bus.tripState || "Live GPS position")}</small></div></div>
      ${bus.feedMissing ? '<div class="notice-box error">This bus is absent from the latest feed. The marker below is its last known position, not a current location.</div>' : bus.stale ? `<div class="notice-box"><strong>Last known position.</strong> GPS fix age: ${esc(Number.isFinite(bus.fixAge) ? core.formatAge(bus.fixAge) : "unknown")}; it may be at a terminus or the feed may be delayed.</div>` : `<div class="notice-box live">GPS fix received ${esc(core.formatAge(bus.fixAge))}. Position is reported by the public feed, not estimated by this website.</div>`}
      <div class="detail-grid">${detailItem("Speed", Number.isFinite(bus.speedKmh) ? Math.round(bus.speedKmh) + " km/h" : "Not reported")}${detailItem("Bearing", Number.isFinite(bus.bearing) ? Math.round(bus.bearing) + "°" : "Not reported")}${detailItem("Depot", bus.depot)}${detailItem("Operator", bus.operator)}${detailItem("Next stop", bus.nextStop)}${detailItem("Operator ETA", bus.nextStopEta || bus.nextStopAt)}</div>
      ${flags ? `<p class="source-note">${esc(flags)}. Accessibility and facilities are source-reported; confirm before boarding.</p>` : ""}
      ${cardActions("bus")}`;
  }

  function arrivalRow(item, live) {
    const route = core.cleanText(item.route);
    const towards = core.cleanText(item.towards);
    const at = core.cleanText(item.at);
    const inMin = Number(item.in_min);
    const hasInMin = item.in_min !== null && item.in_min !== "" && Number.isFinite(inMin);
    const hasRide = item.ride_to_last_stop_min !== null && item.ride_to_last_stop_min !== undefined && item.ride_to_last_stop_min !== "" && Number.isFinite(Number(item.ride_to_last_stop_min));
    const primary = live && hasInMin ? (inMin <= 0 ? "Due" : inMin + " min") : at;
    let secondary = live ? at : (hasRide ? Number(item.ride_to_last_stop_min) + " min ride" : "Timetable");
    if (live && Number.isFinite(Number(item.delay_min)) && Number(item.delay_min) !== 0) secondary += " · " + Math.abs(Number(item.delay_min)) + " min " + (Number(item.delay_min) > 0 ? "late" : "early");
    const bus = live && item.bus ? " · " + core.cleanText(item.bus) : "";
    return `<div class="arrival-row"><span class="route-badge ${route ? "" : "unknown"}">${esc(route || "—")}</span><div class="arrival-copy"><strong>${esc(towards || "Destination not reported")}</strong><small>${esc((live ? "Live bus" : "Scheduled") + bus)}</small></div><div class="arrival-time"><strong>${esc(primary)}</strong><small>${esc(secondary)}</small></div></div>`;
  }
  function renderStopCard(stop) {
    let body = `<div class="card-topline"><div><h3>${esc(stop.name)}</h3><p>Bus stop · ${Number(stop.lat).toFixed(5)}, ${Number(stop.lon).toFixed(5)}</p></div><button class="card-close" data-action="close-stop" aria-label="Close stop details">×</button></div>`;
    if (stop.loading && !stop.data) body += '<div class="empty-state"><span class="spinner"></span><br>Checking live arrivals and timetable…</div>';
    if (stop.error) body += `<div class="notice-box error">Live departures could not be loaded. ${stop.local ? "Showing the open-data timetable below; these are not live predictions." : "You can retry or use journey planning."}</div>`;
    if (stop.data) {
      const data = stop.data;
      const liveBuses = data.live && Array.isArray(data.live.buses) ? data.live.buses : [];
      const timetable = data.timetable && Array.isArray(data.timetable.departures) ? data.timetable.departures : [];
      body += `<div class="arrival-section"><h4><span class="live-dot"></span>Live arrivals</h4>${liveBuses.length ? liveBuses.slice(0, 12).map((item) => arrivalRow(item, true)).join("") : '<p class="source-note">No live buses reported for this stop in the selected window.</p>'}</div>`;
      body += `<div class="arrival-section"><h4>Timetable · not live predictions</h4>${timetable.length ? timetable.slice(0, 12).map((item) => arrivalRow(item, false)).join("") : '<p class="source-note">No individual timetable departures returned in this window.</p>'}</div>`;
      if (data.time && data.time.day_note) body += `<div class="notice-box">${esc(data.time.day_note)}</div>`;
      if (data.source) body += `<p class="source-note">Source: ${esc(data.source)}</p>`;
    } else if (stop.local) {
      body += `<div class="arrival-section"><h4>Open-data timetable · not live</h4>${stop.local.length ? stop.local.map((item) => arrivalRow({ route: item.route, towards: item.towards, at: item.time, ride_to_last_stop_min: null }, false)).join("") : '<p class="source-note">No open-data departures found for this stop.</p>'}</div>`;
    } else if (stop.loading && stop.error) body += '<p class="source-note">Loading open-data timetable…</p>';
    body += cardActions("stop");
    return body;
  }

  function renderRouteCard(selected) {
    const variants = state.routeIndex.byRoute.get(selected.routeKey) || [];
    const variant = selected.variant;
    const geometry = selected.geometry;
    const options = variants.map((item, index) => `<option value="${index}" ${index === selected.variantIndex ? "selected" : ""}>${esc(item.from)} → ${esc(item.to)} · ${item.trips} trips</option>`).join("");
    const geometryNote = `${geometry.missing} missing segment${geometry.missing === 1 ? "" : "s"}; ${geometry.connectorCount} measured stop connector${geometry.connectorCount === 1 ? "" : "s"}. Open-data OSRM/OpenStreetMap geometry with straight access connectors—not a live diversion path.`;
    const geometryWarning = geometry.longConnectors ? `${geometry.longConnectors} connector${geometry.longConnectors === 1 ? "" : "s"} exceed 500 m (longest ${formatDistance(geometry.maxConnectorMeters)}). Treat this shape cautiously and verify locally.` : "";
    return `<div class="card-topline"><div><h3>Route ${esc(variant.route)}</h3><p>${variants.length} direction/variant${variants.length === 1 ? "" : "s"} · timetable data</p></div><button class="card-close" data-action="close-route" aria-label="Close route details">×</button></div>
      <label class="sr-only" for="route-direction">Route direction</label><select class="direction-select" id="route-direction">${options}</select>
      <div class="detail-grid">${detailItem("From", variant.from)}${detailItem("Towards", variant.to)}${detailItem("First / last", variant.first + " / " + variant.last)}${detailItem("Stops", String(geometry.stopPoints.length))}</div>
      <div class="notice-box ${geometry.longConnectors ? "error" : ""}">${esc(geometryNote)}${geometryWarning ? "<br><strong>" + esc(geometryWarning) + "</strong>" : ""}<br>Times are timetable values; live buses are filtered to this route where the source reports a route number.</div>${cardActions("route")}`;
  }

  function renderSelectedCard() {
    const card = $("selected-card");
    let html = "";
    if (state.selectedStop) html = renderStopCard(state.selectedStop);
    else if (state.selectedBus) html = renderBusCard(state.selectedBus);
    else if (state.selectedRoute && state.routeIndex) html = renderRouteCard(state.selectedRoute);
    card.hidden = !html;
    card.innerHTML = html;
  }

  function updateUrl() {
    const url = new URL(window.location.href);
    url.search = "";
    if (state.selectedBus) url.searchParams.set("bus", state.selectedBus.reg);
    else if (state.selectedStop) url.searchParams.set("stop", state.selectedStop.id);
    else if (state.selectedRoute) {
      url.searchParams.set("route", state.selectedRoute.routeKey);
      if (state.selectedRoute.variantIndex > 0) url.searchParams.set("variant", String(state.selectedRoute.variantIndex));
    }
    history.replaceState(null, "", url.pathname + (url.search ? "?" + url.search : "") + url.hash);
  }

  function selectBus(bus, centre) {
    if (!bus) return;
    if (state.routeFilter && !core.routeMatches(bus.route, state.routeFilter)) {
      state.selectedRoute = null;
      state.routeFilter = "";
      state.mapView.setRoute(null);
      state.mapView.setFilter(currentPredicate);
    }
    state.selectedBus = bus;
    state.selectedStop = null;
    state.stopRequest += 1;
    state.mapView.setSelectedBus(bus);
    if (centre !== false) state.mapView.focus(bus.lon, bus.lat, 15);
    setTab("live");
    renderSelectedCard();
    renderBusList();
    updateUrl();
  }
  function selectBusById(id) {
    const bus = state.buses.find((item) => item.id === id) || (state.selectedBus && state.selectedBus.id === id ? state.selectedBus : null);
    if (bus) selectBus(bus);
    else showToast("That bus is not in the latest feed. Refresh and try again.");
  }
  function apiBus(item) {
    const rawFixAge = Number(item.fix_age_s);
    const hasFixAge = item.fix_age_s !== null && item.fix_age_s !== undefined && item.fix_age_s !== "" && Number.isFinite(rawFixAge);
    const fixAge = hasFixAge ? Math.max(0, rawFixAge) : Number.POSITIVE_INFINITY;
    const rawSpeed = Number(item.speed_kmh);
    const hasSpeed = item.speed_kmh !== null && item.speed_kmh !== undefined && item.speed_kmh !== "" && Number.isFinite(rawSpeed);
    const category = core.serviceCategory(item.service || "", {});
    return { id: core.cleanText(item.id || item.bus), reg: core.cleanText(item.bus), lat: Number(item.lat), lon: Number(item.lon),
      bearing: item.bearing !== null && item.bearing !== undefined && item.bearing !== "" && Number.isFinite(Number(item.bearing)) ? Number(item.bearing) : null,
      speedKmh: hasSpeed && rawSpeed >= 0 ? rawSpeed : null,
      fixTime: hasFixAge ? nowSeconds() - fixAge : Number.NEGATIVE_INFINITY, fixAge, stale: !hasFixAge || fixAge > core.STALE_AFTER_S,
      route: core.cleanText(item.route), tripId: core.cleanText(item.trip_id), stopId: "", status: core.cleanText(item.status), tripState: "",
      service: core.cleanText(item.service || "OTHER"), category, color: core.CATEGORIES[category].color,
      accessible: false, electric: category === "electric", ac: false, depot: "", operator: "", nextStop: "", nextStopAt: "", nextStopEta: "", feedMissing: false };
  }

  async function selectStop(stop) {
    if (!stop || !stop.id) return;
    state.selectedStop = Object.assign({}, stop, { loading: true, data: null, error: null, local: null });
    state.selectedBus = null;
    state.mapView.setSelectedBus(null);
    state.mapView.focus(stop.lon, stop.lat, 15);
    setTab("live");
    renderSelectedCard();
    updateUrl();
    await loadDepartures();
  }
  async function loadDepartures() {
    const stop = state.selectedStop;
    if (!stop) return;
    const request = ++state.stopRequest;
    stop.loading = true; stop.error = null;
    renderSelectedCard();
    try {
      const data = await api.transit("departures", { stop: stop.id, window_min: 60, limit: 12 });
      if (request !== state.stopRequest || state.selectedStop !== stop) return;
      stop.data = data; stop.loading = false;
    } catch (error) {
      if (request !== state.stopRequest || state.selectedStop !== stop) return;
      stop.error = error;
      try {
        await ensureNetwork();
        if (request !== state.stopRequest || state.selectedStop !== stop) return;
        stop.local = core.localDepartures(state.services, stop.id, istMinutes(), 20);
      } catch (networkError) { stop.local = null; }
      stop.loading = false;
    }
    renderSelectedCard();
  }

  async function ensureNetwork() {
    if (state.routeIndex && state.segmentIndex) return;
    if (state.networkPromise) return state.networkPromise;
    state.networkPromise = (async () => {
      const [services, segments] = await Promise.all([api.local("data/services.json"), api.local("data/segs.json")]);
      state.services = services;
      state.routeIndex = core.buildRouteIndex(services);
      state.segmentIndex = core.buildSegmentIndex(segments, state.stops).index;
      return state.routeIndex;
    })().catch((error) => { state.networkPromise = null; throw error; });
    return state.networkPromise;
  }

  async function selectRoute(routeKey, variantIndex) {
    const request = ++state.routeRequest;
    try {
      await ensureNetwork();
      if (request !== state.routeRequest) return;
      const variants = state.routeIndex.byRoute.get(core.normaliseRoute(routeKey));
      if (!variants || !variants.length) throw new Error("Route not found");
      const index = Math.max(0, Math.min(variants.length - 1, Number(variantIndex) || 0));
      const variant = variants[index];
      const geometry = core.variantGeometry(variant, state.segmentIndex, state.stops);
      state.selectedRoute = { routeKey: core.normaliseRoute(routeKey), variantIndex: index, variant, geometry };
      state.routeFilter = state.selectedRoute.routeKey;
      state.selectedBus = null; state.selectedStop = null;
      state.stopRequest += 1;
      state.mapView.setSelectedBus(null);
      state.mapView.setRoute(geometry);
      state.mapView.fitRoute(geometry.coordinates);
      applyFilter();
      setTab("live");
      renderSelectedCard();
      updateUrl();
      hideSearch();
    } catch (error) { showToast("Route data could not be loaded. Check your connection and retry."); }
  }
  function clearRoute() {
    state.routeRequest += 1;
    state.selectedRoute = null;
    state.routeFilter = "";
    state.mapView.setRoute(null);
    applyFilter();
    renderSelectedCard();
    updateUrl();
  }

  function hideSearch() {
    $("search-results").hidden = true;
    $("search-input").setAttribute("aria-expanded", "false");
    $("search-input").removeAttribute("aria-activedescendant");
    state.searchActive = -1;
  }
  function renderSearchResults(results, message) {
    state.searchResults = results;
    state.searchActive = -1;
    const box = $("search-results");
    if (message) { box.innerHTML = `<div class="search-empty">${esc(message)}</div>`; state.searchResults = []; }
    else if (!results.length) box.innerHTML = '<div class="search-empty">No matching stop, route or bus found.</div>';
    else {
      let previousType = "";
      box.innerHTML = results.map((result, index) => {
        const heading = result.type !== previousType ? `<div class="search-group-label">${esc({ stop: "STOPS", route: "ROUTES", bus: "LIVE BUSES" }[result.type] || "RESULTS")}</div>` : "";
        previousType = result.type;
        const icon = result.type === "stop" ? "●" : result.type === "route" ? esc(result.route) : "BUS";
        return `${heading}<button type="button" class="search-result" id="search-option-${index}" role="option" aria-selected="false" data-search-index="${index}"><span class="result-icon">${icon}</span><span class="result-copy"><strong>${esc(result.title)}</strong><small>${esc(result.subtitle)}</small></span></button>`;
      }).join("");
    }
    box.hidden = false;
    $("search-input").setAttribute("aria-expanded", "true");
  }
  async function updateSearch() {
    const query = $("search-input").value.trim();
    $("search-clear").hidden = !query;
    const sequence = ++state.searchSequence;
    if (query.length < 2) { hideSearch(); return; }
    const results = [];
    for (const stop of core.searchStops(state.stops, query, 6)) results.push({ type: "stop", id: stop.id, title: stop.name, subtitle: "Stop · live arrivals & timetable", stop });
    if (/^(?:TS|TG|AP)/i.test(query)) {
      const needle = core.normaliseRegistration(query);
      for (const bus of state.buses.filter((item) => core.normaliseRegistration(item.reg).includes(needle)).slice(0, 5)) results.push({ type: "bus", id: bus.id, title: bus.reg, subtitle: `Route ${bus.route || "—"} · ${bus.service}`, bus });
    }
    if (/^\d/.test(query)) {
      try {
        await ensureNetwork();
        if (sequence !== state.searchSequence) return;
        for (const match of core.searchRoutes(state.routeIndex, query, 6)) {
          const variant = match.variants[0];
          results.push({ type: "route", id: match.route, route: match.route, title: "Route " + match.route, subtitle: `${variant.from} → ${variant.to} · ${match.variants.length} variants` });
        }
      } catch (error) { /* stop results remain usable */ }
    }
    if (sequence !== state.searchSequence) return;
    results.sort((a, b) => ({ stop: 0, route: 1, bus: 2 }[a.type] - { stop: 0, route: 1, bus: 2 }[b.type]));
    renderSearchResults(results);
  }
  function setActiveSearch(index) {
    const buttons = Array.from(document.querySelectorAll(".search-result"));
    if (!buttons.length) return;
    state.searchActive = (index + buttons.length) % buttons.length;
    buttons.forEach((button, i) => {
      const active = i === state.searchActive;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
      if (active) { $("search-input").setAttribute("aria-activedescendant", button.id); button.scrollIntoView({ block: "nearest" }); }
    });
  }
  function chooseSearchResult(index) {
    const result = state.searchResults[index];
    if (!result) return;
    $("search-input").value = result.title.replace(/^Route /, "");
    hideSearch();
    if (result.type === "stop") selectStop(result.stop);
    else if (result.type === "bus") selectBus(result.bus);
    else selectRoute(result.route, 0);
  }

  async function performSearch() {
    const query = $("search-input").value.trim();
    if (!query) { $("search-input").focus(); return; }
    if (state.searchActive >= 0) { chooseSearchResult(state.searchActive); return; }
    hideSearch();
    if (core.looksLikeBus(query)) {
      const needle = core.normaliseRegistration(query);
      let bus = state.buses.find((item) => core.normaliseRegistration(item.reg) === needle);
      if (!bus) {
        showToast("Looking up " + query.toUpperCase() + "…");
        try {
          const data = await api.transit("buses", { bus: query, limit: 1 });
          if (data.buses && data.buses[0]) bus = apiBus(data.buses[0]);
        } catch (error) { showToast("Bus lookup failed. Check the registration and connection."); return; }
      }
      if (bus) {
        if (!state.buses.some((item) => item.id === bus.id)) state.buses.push(bus);
        state.mapView.setBuses(state.buses);
        selectBus(bus);
      } else showToast("No live GPS fix found for that bus.");
      return;
    }
    if (core.looksLikeRoute(query)) {
      try {
        await ensureNetwork();
        const key = core.normaliseRoute(query);
        const match = state.routeIndex.byRoute.has(key) ? { route: key } : core.searchRoutes(state.routeIndex, query, 1)[0];
        if (match) selectRoute(match.route, 0);
        else showToast("Route not found in the available open data.");
      } catch (error) { showToast("Route data is unavailable right now."); }
      return;
    }
    let stop = core.searchStops(state.stops, query, 1)[0];
    if (!stop) {
      try {
        const data = await api.transit("stops", { q: query, limit: 5 });
        const places = Array.isArray(data.places) ? data.places : (data.stops || data.results || []);
        const place = places.find((item) => Array.isArray(item.stop_ids) && item.stop_ids.length) || places[0];
        if (place) {
          const id = Array.isArray(place.stop_ids) ? core.cleanText(place.stop_ids[0]) : core.cleanText(place.id);
          if (id) {
            const local = state.stops[id];
            stop = local ? { id, name: local[0], lat: local[1], lon: local[2] } : { id, name: core.cleanText(place.name), lat: Number(place.lat), lon: Number(place.lon) };
          } else if (Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lon))) {
            // Landmarks can have no stop ID. Use a nearby real stop, never fake departures for the landmark.
            let nearest = null;
            let nearestDistance = Number.POSITIVE_INFINITY;
            for (const [stopId, value] of Object.entries(state.stops)) {
              if (!Array.isArray(value)) continue;
              const meters = distanceMeters(Number(place.lat), Number(place.lon), Number(value[1]), Number(value[2]));
              if (meters < nearestDistance) { nearestDistance = meters; nearest = { id: stopId, name: value[0], lat: value[1], lon: value[2] }; }
            }
            if (nearest && nearestDistance <= 1000) {
              stop = nearest;
              showToast("No stop ID for that landmark; showing the nearest stop within 1 km: " + nearest.name);
            }
          }
        }
      } catch (error) { /* shown below */ }
    }
    if (stop && Number.isFinite(Number(stop.lat)) && Number.isFinite(Number(stop.lon))) selectStop(stop);
    else showToast("No matching stop found. Try a route number or bus registration.");
  }

  function renderJourney(data) {
    const options = Array.isArray(data.options) ? data.options : [];
    let html = `<div class="journey-option best"><div class="journey-option-header"><div><h3>${esc(data.from && data.from.name)} → ${esc(data.to && data.to.name)}</h3><p>Leave after ${esc(data.time && data.time.leave_after)} IST · ${options.length} option${options.length === 1 ? "" : "s"}</p></div></div></div>`;
    if (!options.length) html += '<div class="empty-state"><strong>No timetable journey found</strong>Try a nearby stop or a different destination.</div>';
    html += options.map((option, optionIndex) => {
      const legs = Array.isArray(option.legs) ? option.legs : [];
      return `<article class="journey-option ${optionIndex === 0 ? "best" : ""}"><div class="journey-option-header"><div><h3>${esc(option.label || "Option " + (optionIndex + 1))}</h3><p>${esc(option.leave)} – ${esc(option.arrive)} IST</p></div><span class="journey-duration">${esc(option.total_min)} min</span></div>
        <div class="journey-stats"><span>Walk ${esc(option.walk_min)} min</span><span>Wait ${esc(option.wait_min)} min</span><span>Ride ${esc(option.ride_min)} min</span><span>${esc(option.changes)} changes</span></div>
        ${legs.map((leg) => leg.bus ? `<div class="journey-leg bus"><strong>Bus ${esc(leg.bus)} · towards ${esc(leg.towards)}</strong><small>Board ${esc(leg.board)} at ${esc(leg.board_at)} · alight ${esc(leg.alight)} at ${esc(leg.arrive_at)} · ${esc(leg.stops)} stops</small>${state.stops[leg.board_stop_id] ? `<br><button class="small-button" data-journey-stop="${esc(leg.board_stop_id)}" style="margin-top:6px">Check live at ${esc(leg.board)}</button>` : ""}</div>` : `<div class="journey-leg"><strong>Walk ${esc(leg.walk_min)} min</strong><small>${esc(leg.walk_m)} m · ${esc(leg.role || "walking link")}</small></div>`).join("")}</article>`;
    }).join("");
    if (data.how) html += `<p class="source-note">${esc(data.how)}</p>`;
    $("journey-results").innerHTML = html;
  }
  async function planJourney() {
    const from = $("journey-from").value.trim();
    const to = $("journey-to").value.trim();
    if (!from || !to) return;
    if (from.toLowerCase() === to.toLowerCase()) { showToast("Origin and destination are the same."); return; }
    const request = ++state.journeyRequest;
    $("journey-results").innerHTML = '<div class="empty-state"><span class="spinner"></span><br>Planning with the weekday timetable…</div>';
    try {
      const data = await api.transit("plan", { from, to, max: 3 });
      if (request === state.journeyRequest) renderJourney(data);
    } catch (error) {
      if (request === state.journeyRequest) $("journey-results").innerHTML = '<div class="empty-state"><strong>Journey planner unavailable</strong>Check your connection and try again. No timetable result has been invented.</div>';
    }
  }

  async function loadStops() {
    try {
      const stops = await api.local("data/stops.json");
      if (!stops || typeof stops !== "object" || Array.isArray(stops)) throw new Error("Invalid stop data");
      state.stops = stops;
      state.mapView.setStops(stops);
    } catch (error) { showMapNotice("Open-data stop search could not load. Live buses and API search can still work.", true); }
  }
  async function restoreView() {
    if (state.restored) return;
    state.restored = true;
    const params = new URLSearchParams(location.search);
    if (params.get("route")) selectRoute(params.get("route"), Number(params.get("variant")) || 0);
    else if (params.get("stop")) {
      const id = params.get("stop");
      const value = state.stops[id];
      if (value) selectStop({ id, name: value[0], lat: value[1], lon: value[2] });
    } else if (params.get("bus")) {
      $("search-input").value = params.get("bus");
      await performSearch();
    }
  }

  function bindEvents() {
    $("settings-button").addEventListener("click", () => { syncSettings(); $("settings-dialog").showModal(); });
    $("attribution-button").addEventListener("click", () => openInfo("attribution"));
    $("info-close").addEventListener("click", () => $("info-dialog").close());
    document.querySelectorAll("[data-info]").forEach((button) => button.addEventListener("click", () => openInfo(button.dataset.info)));
    for (const id of ["settings-dialog", "info-dialog"]) $(id).addEventListener("click", (event) => { if (event.target === $(id)) $(id).close(); });
    document.querySelectorAll('input[name="theme"]').forEach((radio) => radio.addEventListener("change", () => { state.settings.theme = radio.value; saveSettings(); applyTheme(); }));
    $("refresh-setting").addEventListener("change", () => { state.settings.refresh = Number($("refresh-setting").value); saveSettings(); scheduleLive(); updateFreshness(); });
    $("stops-setting").addEventListener("change", () => { state.settings.showStops = $("stops-setting").checked; saveSettings(); state.mapView.setShowStops(state.settings.showStops); });
    document.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => setTab(button.dataset.tab)));
    $("refresh-button").addEventListener("click", refreshLive);
    $("feed-retry").addEventListener("click", refreshLive);
    $("filters-button").addEventListener("click", () => {
      const open = $("filter-popover").hidden;
      $("filter-popover").hidden = !open;
      $("filters-button").setAttribute("aria-expanded", String(open));
    });
    $("filters-close").addEventListener("click", () => { $("filter-popover").hidden = true; $("filters-button").setAttribute("aria-expanded", "false"); });
    $("filter-options").addEventListener("change", (event) => { if (event.target.name === "bus-filter") { state.filter = event.target.value; applyFilter(); } });
    $("live-filter").addEventListener("click", () => {
      state.filter = "all";
      if (state.routeFilter) clearRoute(); else applyFilter();
      showToast("Showing all service categories.");
    });
    $("telangana-button").addEventListener("click", () => state.mapView.showTelangana());
    $("locate-button").addEventListener("click", () => {
      if (!navigator.geolocation) { showToast("Location is not supported by this browser."); return; }
      showToast("Requesting your location…");
      navigator.geolocation.getCurrentPosition((position) => {
        state.mapView.focus(position.coords.longitude, position.coords.latitude, 14);
        showToast("Centred on your approximate location. Location is not stored.");
      }, (error) => showToast(error.code === 1 ? "Location permission was denied. You can still pan the map." : "Could not determine your location."), { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
    });

    $("search-input").addEventListener("input", () => { clearTimeout(state.searchTimer); state.searchTimer = setTimeout(updateSearch, 220); });
    $("search-input").addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown") { event.preventDefault(); setActiveSearch(state.searchActive + 1); }
      else if (event.key === "ArrowUp") { event.preventDefault(); setActiveSearch(state.searchActive - 1); }
      else if (event.key === "Escape") hideSearch();
    });
    $("search-form").addEventListener("submit", (event) => { event.preventDefault(); clearTimeout(state.searchTimer); performSearch(); });
    $("search-results").addEventListener("click", (event) => { const button = event.target.closest("[data-search-index]"); if (button) chooseSearchResult(Number(button.dataset.searchIndex)); });
    $("search-clear").addEventListener("click", () => { $("search-input").value = ""; $("search-clear").hidden = true; hideSearch(); $("search-input").focus(); });
    document.addEventListener("click", (event) => { if (!event.target.closest(".search-panel")) hideSearch(); if (!event.target.closest("#filter-popover") && !event.target.closest("#filters-button")) { $("filter-popover").hidden = true; $("filters-button").setAttribute("aria-expanded", "false"); } });

    $("bus-list").addEventListener("click", (event) => {
      const retry = event.target.closest('[data-action="retry-live"]');
      if (retry) { refreshLive(); return; }
      const row = event.target.closest("[data-bus-id]");
      if (row) selectBusById(row.dataset.busId);
    });
    $("selected-card").addEventListener("click", (event) => {
      const button = event.target.closest("[data-action]");
      if (!button) return;
      const action = button.dataset.action;
      if (action === "close-stop") { state.stopRequest += 1; state.selectedStop = null; renderSelectedCard(); updateUrl(); }
      else if (action === "close-bus") { state.selectedBus = null; state.mapView.setSelectedBus(null); renderSelectedCard(); renderBusList(); updateUrl(); }
      else if (action === "close-route") clearRoute();
      else if (action === "center-bus" && state.selectedBus) state.mapView.focus(state.selectedBus.lon, state.selectedBus.lat, 16);
      else if (action === "refresh-stop") loadDepartures();
      else if (action === "copy-link") {
        updateUrl();
        if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(() => showToast("View link copied.")).catch(() => showToast("Copy failed; you can copy the address bar URL."));
        else showToast("Copy the address bar URL to share this view.");
      }
    });
    $("selected-card").addEventListener("change", (event) => { if (event.target.id === "route-direction" && state.selectedRoute) selectRoute(state.selectedRoute.routeKey, Number(event.target.value)); });

    $("journey-form").addEventListener("submit", (event) => { event.preventDefault(); planJourney(); });
    $("journey-swap").addEventListener("click", () => { const from = $("journey-from").value; $("journey-from").value = $("journey-to").value; $("journey-to").value = from; });
    $("journey-results").addEventListener("click", (event) => {
      const button = event.target.closest("[data-journey-stop]");
      if (!button) return;
      const id = button.dataset.journeyStop;
      const value = state.stops[id];
      if (value) { setTab("live"); selectStop({ id, name: value[0], lat: value[1], lon: value[2] }); }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) clearTimeout(state.liveTimer);
      else if (state.settings.refresh && Date.now() - state.lastSuccess >= state.settings.refresh * 1000) refreshLive(); else scheduleLive();
    });
    if (window.matchMedia) {
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      const change = () => { if (state.settings.theme === "system") applyTheme(); };
      if (media.addEventListener) media.addEventListener("change", change); else if (media.addListener) media.addListener(change);
    }
  }

  async function init() {
    bindEvents();
    renderFilterOptions();
    syncSettings();
    applyTheme();
    state.mapView = new window.TGSRTCMapView({
      onReady: ({ basic }) => {
        $("map-loading").classList.add("done");
        if (basic) showMapNotice("Full map style unavailable; showing the basic OpenFreeMap style.");
        if (state.selectedRoute) state.mapView.fitRoute(state.selectedRoute.geometry.coordinates);
        else if (state.selectedStop) state.mapView.focus(state.selectedStop.lon, state.selectedStop.lat, 15);
        else if (state.selectedBus) state.mapView.focus(state.selectedBus.lon, state.selectedBus.lat, 15);
        renderBusList();
      },
      onError: (error, ready) => showMapNotice(ready ? "Some map tiles could not load. Bus data is still available." : "The interactive map could not start. Search and the live bus list still work.", !ready),
      onMove: (visible, capped) => { state.visibleBuses = visible; state.markerCapped = capped; renderBusList(); },
      onBus: selectBusById,
      onStop: selectStop
    });
    state.mapAttempted = true;
    if (!window.maplibregl) {
      $("map-loading").classList.add("done");
      showMapNotice("The interactive map library could not load. Search and the live bus list still work.", true);
    } else {
      state.mapView.init(resolvedTheme()).catch(() => {
        $("map-loading").classList.add("done");
        showMapNotice("The interactive map could not start. Search and the live bus list still work.", true);
        renderBusList();
      });
    }
    const stopsReady = loadStops();
    refreshLive();
    state.ageTimer = setInterval(ageVisibleBuses, 30000);
    await stopsReady;
    await restoreView();
  }

  init().catch((error) => {
    console.error(error);
    $("map-loading").classList.add("done");
    setFeedStatus("offline", "The interface could not fully start. Reload to try again.", true);
  });
})();
