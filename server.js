// Servidor de Janet: API con caché + archivos estáticos, en el mismo origen.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, normalize, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createSources, publicConfig, SECURITY_HEADERS } from "./lib/core.js";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(ROOT, "public");
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || "0.0.0.0";

const config = JSON.parse(await readFile(join(ROOT, "config.json"), "utf8"));
const sources = createSources({
  config,
  env: process.env,
  loadSample: async () => JSON.parse(await readFile(join(ROOT, "data", "standings.sample.json"), "utf8")),
});

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

function send(res, status, body, type, extra = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": type, ...extra });
  res.end(body);
}

function sendJson(res, { status, body }) {
  send(res, status, JSON.stringify(body), MIME[".json"], { "Cache-Control": "no-store" });
}

const routes = {
  "/weather": () => sources.weather(),
  "/laliga/standings": () => sources.standings(),
  "/calendar": () => sources.calendar(),
  "/config": async () => ({ status: 200, body: publicConfig(config) }),
  "/health": async () => ({ status: 200, body: { ok: true } }),
};

async function serveStatic(pathname, res) {
  const rel = pathname === "/" ? "index.html" : pathname.slice(1);
  const file = normalize(join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, "Forbidden", "text/plain");
  try {
    const data = await readFile(file);
    const cache = rel === "index.html" || rel === "sw.js" ? "no-cache" : "public, max-age=300";
    send(res, 200, data, MIME[extname(file)] || "application/octet-stream", { "Cache-Control": cache });
  } catch {
    send(res, 404, "Not found", "text/plain; charset=utf-8");
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return send(res, 405, "Method not allowed", "text/plain", { Allow: "GET, HEAD" });
  }
  const { pathname } = new URL(req.url, "http://localhost");
  const route = routes[pathname];
  try {
    if (route) return sendJson(res, await route());
    return await serveStatic(pathname, res);
  } catch (err) {
    console.error(`[janet] error interno en ${pathname}: ${err.message}`);
    sendJson(res, { status: 500, body: { error: "internal_error" } });
  }
});

server.listen(PORT, HOST, () => console.log(`[janet] escuchando en http://${HOST}:${PORT}`));

for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => server.close(() => process.exit(0)));
