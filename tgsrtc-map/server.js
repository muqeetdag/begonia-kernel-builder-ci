"use strict";
// Minimal production-like local server. Vercel serves public/ and api/ directly.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const proxy = require("./lib/proxy");
const { ASSETS } = require("./lib/asset-proxy");

const root = path.join(__dirname, "public");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8" };
const port = Number(process.env.PORT) || 3000;

const server = http.createServer((req, res) => {
  let requestUrl;
  let pathname;
  try {
    requestUrl = new URL(req.url, "http://localhost");
    pathname = decodeURIComponent(requestUrl.pathname);
  } catch (error) { res.writeHead(400); return res.end("Bad request"); }
  if (requestUrl.pathname === "/api/asset" || requestUrl.pathname === "/api/asset/") {
    // Local development uses the verified bundled snapshot; Vercel uses the pinned upstream proxy.
    const keys = Array.from(new Set(requestUrl.searchParams.keys()));
    const type = requestUrl.searchParams.get("type");
    const name = requestUrl.searchParams.get("file");
    const group = Object.hasOwn(ASSETS, type) ? ASSETS[type] : null;
    if (keys.length !== 2 || keys.some((key) => key !== "type" && key !== "file") || keys.some((key) => requestUrl.searchParams.getAll(key).length !== 1) || !group || !Object.hasOwn(group, name)) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      return res.end('{"error":"Unsupported asset"}');
    }
    res.writeHead(302, { Location: "/" + group[name].local, "Cache-Control": "no-store" });
    return res.end();
  }
  if (requestUrl.pathname.startsWith("/api/")) return proxy(req, res);
  if (pathname === "/") pathname = "/index.html";
  const file = path.resolve(root, "." + pathname);
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end("Forbidden"); }
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Content-Length": stat.size, "X-Content-Type-Options": "nosniff", "Cache-Control": pathname.startsWith("/data/") ? "public, max-age=86400" : "no-cache" });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
});
server.listen(port, "0.0.0.0", () => console.log(`TGSRTC independent map: http://0.0.0.0:${port}`));
