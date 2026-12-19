/* Original minimal OpenFreeMap style used only if the full hosted style cannot be fetched. */
(function () {
  "use strict";
  window.createTGSRTCFallbackStyle = function (theme) {
    const dark = theme === "dark";
    const c = dark ? {
      background: "#111014", land: "#1b1920", park: "#17251d", water: "#102c3b",
      road: "#4a424d", roadMajor: "#75667a", building: "#2b2630", boundary: "#5b4c5e"
    } : {
      background: "#f8f4f0", land: "#f2eee9", park: "#dce9d8", water: "#c8e0ea",
      road: "#ffffff", roadMajor: "#f3d7b5", building: "#ded7d2", boundary: "#b8a9b2"
    };
    return {
      version: 8,
      name: dark ? "TGSRTC basic dark" : "TGSRTC basic light",
      sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
      layers: [
        { id: "background", type: "background", paint: { "background-color": c.background } },
        { id: "land", type: "fill", source: "openmaptiles", "source-layer": "landuse", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": c.land, "fill-opacity": 0.35 } },
        { id: "parks", type: "fill", source: "openmaptiles", "source-layer": "park", paint: { "fill-color": c.park, "fill-opacity": 0.75 } },
        { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-color": c.water } },
        { id: "waterway", type: "line", source: "openmaptiles", "source-layer": "waterway", paint: { "line-color": c.water, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.5, 14, 2] } },
        { id: "boundary", type: "line", source: "openmaptiles", "source-layer": "boundary", paint: { "line-color": c.boundary, "line-width": 0.6, "line-dasharray": [3, 2] } },
        { id: "road-casing", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 7, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": dark ? "#0c0b0e" : "#d7cec7", "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.6, 12, 2.5, 16, 8], "line-opacity": 0.65 } },
        { id: "roads", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 7, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["case", ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary"]]], c.roadMajor, c.road], "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.4, 12, 1.5, 16, 6] } },
        { id: "buildings", type: "fill", source: "openmaptiles", "source-layer": "building", minzoom: 14, paint: { "fill-color": c.building, "fill-opacity": 0.75 } }
      ]
    };
  };
})();
