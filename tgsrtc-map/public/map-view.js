/* MapLibre rendering. Data/state and accessible HTML alternatives live in app.js. */
(function () {
  "use strict";
  const core = window.TGSRTCCore;
  const EMPTY = { type: "FeatureCollection", features: [] };
  const MAX_MARKERS = 1800;

  function empty() { return JSON.parse(JSON.stringify(EMPTY)); }
  function timeoutSignal(ms) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return { signal: controller.signal, done: () => clearTimeout(timer) };
  }
  function roundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function busImage(color) {
    const canvas = document.createElement("canvas");
    canvas.width = 44; canvas.height = 60;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, 44, 60);
    ctx.fillStyle = "rgba(0,0,0,.22)";
    roundedRect(ctx, 8, 7, 30, 50, 9); ctx.fill();
    ctx.fillStyle = color;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    roundedRect(ctx, 6, 3, 30, 50, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#ffffff";
    roundedRect(ctx, 10, 9, 22, 13, 3); ctx.fill();
    ctx.fillStyle = "rgba(20,25,35,.72)";
    roundedRect(ctx, 12, 11, 18, 8, 2); ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(11, 28, 20, 3);
    ctx.fillRect(11, 36, 20, 3);
    ctx.fillStyle = "#252129";
    ctx.fillRect(3, 15, 4, 12); ctx.fillRect(35, 15, 4, 12);
    ctx.fillRect(8, 51, 8, 5); ctx.fillRect(26, 51, 8, 5);
    ctx.fillStyle = "#fff7c2";
    ctx.beginPath(); ctx.moveTo(21, 0); ctx.lineTo(16, 7); ctx.lineTo(26, 7); ctx.closePath(); ctx.fill();
    return ctx.getImageData(0, 0, 44, 60);
  }

  class MapView {
    constructor(callbacks) {
      this.callbacks = callbacks || {};
      this.map = null;
      this.mapReady = false;
      this.buses = [];
      this.stops = {};
      this.predicate = () => true;
      this.selectedBus = null;
      this.route = null;
      this.showStops = true;
      this.lastVisible = [];
      this.theme = "light";
      this.styleHasGlyphs = false;
      this.basicStyle = false;
      this.themeRequest = 0;
      this.font = ["Noto Sans Regular"];
      this.lastErrorAt = 0;
    }

    async loadStyle(theme) {
      const styleName = theme === "dark" ? "dark" : "liberty";
      const timer = timeoutSignal(10000);
      try {
        const response = await fetch("https://tiles.openfreemap.org/styles/" + styleName, { signal: timer.signal });
        if (!response.ok) throw new Error("Style HTTP " + response.status);
        const style = await response.json();
        if (!style || style.version !== 8 || !style.sources) throw new Error("Invalid map style");
        return { style, basic: false };
      } catch (error) {
        return { style: window.createTGSRTCFallbackStyle(theme), basic: true };
      } finally { timer.done(); }
    }

    async init(theme) {
      this.theme = theme;
      const loaded = await this.loadStyle(theme);
      const style = loaded.style;
      this.basicStyle = loaded.basic;
      this.styleHasGlyphs = Boolean(style.glyphs);
      const symbol = (style.layers || []).find((layer) => layer.type === "symbol" && layer.layout && layer.layout["text-font"]);
      if (symbol) this.font = symbol.layout["text-font"];
      this.map = new window.maplibregl.Map({
        container: "map", style,
        center: [78.4867, 17.4435], zoom: 11,
        minZoom: 5, maxZoom: 18,
        attributionControl: false,
        preserveDrawingBuffer: false
      });
      this.map.addControl(new window.maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
      this.map.addControl(new window.maplibregl.ScaleControl({ maxWidth: 90, unit: "metric" }), "bottom-right");
      this.ready = new Promise((resolve, reject) => {
        this.map.once("load", () => {
          try {
            this.setupLayers();
            this.mapReady = true;
            this.update();
            if (this.callbacks.onReady) this.callbacks.onReady({ basic: this.basicStyle });
            resolve();
          } catch (error) { reject(error); }
        });
        this.map.once("error", (event) => {
          if (!this.mapReady) reject(event.error || new Error("Map failed to load"));
        });
      });
      this.map.on("moveend", () => this.update());
      this.map.on("click", (event) => this.handleClick(event));
      this.map.on("error", (event) => {
        const now = Date.now();
        if (now - this.lastErrorAt < 5000) return;
        this.lastErrorAt = now;
        if (this.callbacks.onError) this.callbacks.onError(event.error || new Error("Map tile error"), this.mapReady);
      });
      return this.ready;
    }

    setupLayers() {
      const map = this.map;
      const sources = {
        "tgsrtc-route": empty(), "tgsrtc-stops": empty(), "tgsrtc-route-stops": empty(),
        "tgsrtc-buses": empty(), "tgsrtc-selected": empty()
      };
      for (const [id, data] of Object.entries(sources)) {
        if (!map.getSource(id)) map.addSource(id, { type: "geojson", data });
      }
      for (const [category, details] of Object.entries(core.CATEGORIES)) {
        const id = "tgsrtc-bus-" + category;
        if (!map.hasImage(id)) map.addImage(id, busImage(details.color), { pixelRatio: 1 });
      }
      const line = (id, paint, before) => {
        if (map.getLayer(id)) return;
        map.addLayer({ id, type: "line", source: "tgsrtc-route", layout: { "line-cap": "round", "line-join": "round" }, paint }, before);
      };
      line("tgsrtc-route-casing", { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.9 });
      line("tgsrtc-route-line", { "line-color": "#be123c", "line-width": 4.5, "line-opacity": 0.95 });
      if (!map.getLayer("tgsrtc-stop-circles")) map.addLayer({
        id: "tgsrtc-stop-circles", type: "circle", source: "tgsrtc-stops", minzoom: 12.5,
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 12.5, 2.5, 16, 5], "circle-color": "#ffffff", "circle-stroke-color": "#9f1239", "circle-stroke-width": 1.5, "circle-opacity": 0.9 }
      });
      if (!map.getLayer("tgsrtc-route-stop-circles")) map.addLayer({
        id: "tgsrtc-route-stop-circles", type: "circle", source: "tgsrtc-route-stops",
        paint: { "circle-radius": 5, "circle-color": "#ffffff", "circle-stroke-color": "#9f1239", "circle-stroke-width": 2 }
      });
      if (this.styleHasGlyphs && !map.getLayer("tgsrtc-stop-labels")) map.addLayer({
        id: "tgsrtc-stop-labels", type: "symbol", source: "tgsrtc-stops", minzoom: 14,
        layout: { "text-field": ["get", "name"], "text-font": this.font, "text-size": 11, "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true },
        paint: { "text-color": "#3f3138", "text-halo-color": "#ffffff", "text-halo-width": 1.5 }
      });
      if (!map.getLayer("tgsrtc-bus-halo")) map.addLayer({
        id: "tgsrtc-bus-halo", type: "circle", source: "tgsrtc-buses",
        paint: { "circle-color": ["get", "color"], "circle-radius": 13, "circle-opacity": 0.12, "circle-blur": 0.4 }
      });
      if (!map.getLayer("tgsrtc-bus-icons")) map.addLayer({
        id: "tgsrtc-bus-icons", type: "symbol", source: "tgsrtc-buses",
        layout: {
          "icon-image": ["concat", "tgsrtc-bus-", ["get", "category"]],
          "icon-rotate": ["coalesce", ["get", "bearing"], 0], "icon-rotation-alignment": "map",
          "icon-size": ["interpolate", ["linear"], ["zoom"], 7, 0.35, 11, 0.58, 14, 0.82, 17, 1],
          "icon-allow-overlap": true, "icon-ignore-placement": true
        },
        paint: { "icon-opacity": ["case", ["get", "stale"], 0.42, 1] }
      });
      if (!map.getLayer("tgsrtc-selected-bus")) map.addLayer({
        id: "tgsrtc-selected-bus", type: "circle", source: "tgsrtc-selected",
        paint: { "circle-radius": 20, "circle-color": "#be123c", "circle-opacity": 0.18, "circle-stroke-color": "#be123c", "circle-stroke-width": 2 }
      });
      this.updateStops();
      this.updateRoute();
    }

    async setTheme(theme) {
      this.theme = theme;
      if (!this.map) return;
      const request = ++this.themeRequest;
      this.mapReady = false;
      const loaded = await this.loadStyle(theme);
      if (request !== this.themeRequest || this.theme !== theme) return;
      const style = loaded.style;
      this.basicStyle = loaded.basic;
      this.styleHasGlyphs = Boolean(style.glyphs);
      const symbol = (style.layers || []).find((layer) => layer.type === "symbol" && layer.layout && layer.layout["text-font"]);
      if (symbol) this.font = symbol.layout["text-font"];
      this.map.once("style.load", () => {
        this.setupLayers();
        this.mapReady = true;
        this.update();
        if (this.callbacks.onReady) this.callbacks.onReady({ basic: this.basicStyle });
      });
      this.map.setStyle(style, { diff: false });
    }

    setBuses(buses) { this.buses = Array.isArray(buses) ? buses : []; this.update(); }
    setFilter(predicate) { this.predicate = typeof predicate === "function" ? predicate : () => true; this.update(); }
    setSelectedBus(bus) { this.selectedBus = bus || null; this.updateSelected(); }
    setStops(stops) { this.stops = stops || {}; this.updateStops(); }
    setShowStops(show) {
      this.showStops = Boolean(show);
      if (!this.map) return;
      for (const id of ["tgsrtc-stop-circles", "tgsrtc-stop-labels"]) {
        if (this.map.getLayer(id)) this.map.setLayoutProperty(id, "visibility", this.showStops ? "visible" : "none");
      }
    }
    setRoute(route) { this.route = route || null; this.updateRoute(); }

    updateStops() {
      if (!this.map || !this.map.getSource("tgsrtc-stops")) return;
      const features = Object.entries(this.stops).map(([id, value]) => ({
        type: "Feature", id,
        geometry: { type: "Point", coordinates: [Number(value[2]), Number(value[1])] },
        properties: { id, name: core.cleanText(value[0]), lat: Number(value[1]), lon: Number(value[2]) }
      })).filter((feature) => feature.geometry.coordinates.every(Number.isFinite));
      this.map.getSource("tgsrtc-stops").setData({ type: "FeatureCollection", features });
      this.setShowStops(this.showStops);
    }

    updateRoute() {
      if (!this.map || !this.map.getSource("tgsrtc-route")) return;
      const routeSource = this.map.getSource("tgsrtc-route");
      const stopSource = this.map.getSource("tgsrtc-route-stops");
      if (!this.route || !this.route.coordinates || this.route.coordinates.length < 2) {
        routeSource.setData(empty()); stopSource.setData(empty()); return;
      }
      routeSource.setData({ type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "LineString", coordinates: this.route.coordinates }, properties: {} }] });
      stopSource.setData({ type: "FeatureCollection", features: (this.route.stopPoints || []).map((stop) => ({
        type: "Feature", id: stop.id, geometry: { type: "Point", coordinates: stop.coordinates },
        properties: { id: stop.id, name: stop.name, lat: stop.coordinates[1], lon: stop.coordinates[0], time: stop.time || "" }
      })) });
    }

    updateSelected() {
      if (!this.map || !this.map.getSource("tgsrtc-selected")) return;
      const features = this.selectedBus ? [core.busFeature(this.selectedBus)] : [];
      this.map.getSource("tgsrtc-selected").setData({ type: "FeatureCollection", features });
    }

    update() {
      if (!this.mapReady || !this.map || !this.map.getSource("tgsrtc-buses")) return;
      const bounds = this.map.getBounds();
      const center = this.map.getCenter();
      const filtered = this.buses.filter((bus) => {
        try { return this.predicate(bus) && bounds.contains([bus.lon, bus.lat]); }
        catch (error) { return false; }
      });
      filtered.sort((a, b) => {
        const ad = Math.pow(a.lat - center.lat, 2) + Math.pow(a.lon - center.lng, 2);
        const bd = Math.pow(b.lat - center.lat, 2) + Math.pow(b.lon - center.lng, 2);
        return ad - bd || a.fixAge - b.fixAge;
      });
      this.lastVisible = filtered;
      const shown = filtered.slice(0, MAX_MARKERS);
      this.map.getSource("tgsrtc-buses").setData({ type: "FeatureCollection", features: shown.map(core.busFeature) });
      this.updateSelected();
      if (this.callbacks.onMove) this.callbacks.onMove(filtered, filtered.length > MAX_MARKERS);
    }

    handleClick(event) {
      const layers = ["tgsrtc-bus-icons", "tgsrtc-route-stop-circles", "tgsrtc-stop-circles"].filter((id) => this.map.getLayer(id));
      const features = this.map.queryRenderedFeatures(event.point, { layers });
      if (!features.length) return;
      const feature = features[0];
      const p = feature.properties || {};
      if (feature.layer.id === "tgsrtc-bus-icons" && this.callbacks.onBus) this.callbacks.onBus(core.cleanText(p.id));
      if (feature.layer.id !== "tgsrtc-bus-icons" && this.callbacks.onStop) this.callbacks.onStop({ id: core.cleanText(p.id), name: core.cleanText(p.name), lat: Number(p.lat), lon: Number(p.lon) });
    }

    focus(lon, lat, zoom) {
      if (!this.map) return;
      this.map.easeTo({ center: [Number(lon), Number(lat)], zoom: Math.max(this.map.getZoom(), Number(zoom) || 14), duration: 650 });
    }
    fitRoute(coordinates) {
      if (!this.map || !Array.isArray(coordinates) || coordinates.length < 2) return;
      const bounds = new window.maplibregl.LngLatBounds(coordinates[0], coordinates[0]);
      for (const coordinate of coordinates) bounds.extend(coordinate);
      this.map.fitBounds(bounds, { padding: { top: 145, bottom: 75, left: 45, right: 45 }, maxZoom: 14, duration: 700 });
    }
    showTelangana() {
      if (!this.map) return;
      this.map.fitBounds([[76.4, 15.4], [80.6, 19.7]], { padding: { top: 140, bottom: 70, left: 35, right: 35 }, duration: 700 });
    }
    getCenter() {
      if (!this.map) return { lat: 17.4435, lng: 78.4867 };
      const center = this.map.getCenter();
      return { lat: center.lat, lng: center.lng };
    }
  }
  window.TGSRTCMapView = MapView;
})();
