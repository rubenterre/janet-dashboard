// Adaptador para Netlify Functions: reutiliza la misma lógica que server.js.
import config from "../../config.json" with { type: "json" };
import sample from "../../data/standings.sample.json" with { type: "json" };
import { createSources, publicConfig, SECURITY_HEADERS } from "../../lib/core.js";

// Las instancias "calientes" conservan esta caché en memoria entre peticiones.
export const sources = createSources({ config, env: process.env, loadSample: async () => sample });
export const publicCfg = () => ({ status: 200, body: publicConfig(config) });

/** Convierte {status, body} en Response. La CDN de Netlify guarda las respuestas buenas. */
export function respond({ status, body }, cdnSeconds = 0) {
  const headers = { ...SECURITY_HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  if (status === 200 && cdnSeconds > 0) {
    headers["Netlify-CDN-Cache-Control"] = `public, durable, s-maxage=${cdnSeconds}, stale-while-revalidate=86400`;
  }
  return new Response(JSON.stringify(body), { status, headers });
}
