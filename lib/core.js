// Lógica compartida por server.js (Docker) y las funciones de Netlify.
// Sin dependencias: solo fetch nativo e Intl.

const OWM_BASE = "https://api.openweathermap.org/data/2.5";
const FD_BASE = "https://api.football-data.org/v4";
const FETCH_TIMEOUT_MS = 8000;
const RETRY_AFTER_FAIL_MS = 60 * 1000; // no machacar la fuente tras un fallo
const ACTIVE_STATUSES = new Set(["SCHEDULED", "TIMED", "IN_PLAY", "PAUSED", "POSTPONED"]);

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${new URL(url).pathname}`);
  return res.json();
}

/**
 * Envuelve un "fetcher" con caché en memoria y fallback al último dato bueno.
 * Devuelve siempre { status, body } para que cada plataforma lo sirva a su manera.
 */
export function cachedSource({ name, ttlMs, fetcher, log = console.error }) {
  let good = null;      // { data, at }
  let lastFailAt = 0;
  let inflight = null;

  const ok = (stale) => ({ status: 200, body: { ...good.data, fetchedAt: good.at, stale } });

  return async function get() {
    const now = Date.now();
    if (good && now - good.at < ttlMs) return ok(false);
    if (good && now - lastFailAt < RETRY_AFTER_FAIL_MS) return ok(true);

    try {
      inflight ??= fetcher().finally(() => { inflight = null; });
      const data = await inflight;
      good = { data, at: Date.now() };
      return ok(false);
    } catch (err) {
      lastFailAt = Date.now();
      log(`[janet] ${new Date().toISOString()} fallo en ${name}: ${err.message}`);
      if (good) return ok(true);
      return { status: 502, body: { error: `${name}_unavailable` } };
    }
  };
}

/* ---------- Utilidades de fecha en la zona horaria configurada ---------- */

function localParts(ms, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (t) => parts.find((p) => p.type === t).value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

const dayIcon = (icon) => icon.replace(/n$/, "d");

/* ---------------------------- Tiempo (OWM) ---------------------------- */

function buildDaily(list, timeZone) {
  const today = localParts(Date.now(), timeZone).date;
  const days = new Map();
  for (const slot of list) {
    const ms = slot.dt * 1000;
    const { date, hour } = localParts(ms, timeZone);
    if (date === today) continue;
    if (!days.has(date)) days.set(date, []);
    days.get(date).push({ slot, hour, ms });
  }
  return [...days.entries()].slice(0, 5).map(([date, slots]) => {
    const ref = slots.reduce((a, b) => (Math.abs(b.hour - 14) < Math.abs(a.hour - 14) ? b : a));
    return {
      date,
      dt: ref.ms,
      max: Math.round(Math.max(...slots.map((s) => s.slot.main.temp_max))),
      min: Math.round(Math.min(...slots.map((s) => s.slot.main.temp_min))),
      icon: dayIcon(ref.slot.weather[0].icon),
      description: ref.slot.weather[0].description,
    };
  });
}

export function normalizeWeather(current, forecast, timeZone) {
  return {
    city: current.name,
    current: {
      temp: Math.round(current.main.temp),
      feelsLike: Math.round(current.main.feels_like),
      humidity: current.main.humidity,
      windKmh: Math.round((current.wind?.speed ?? 0) * 3.6),
      description: current.weather[0].description,
      icon: current.weather[0].icon,
    },
    hourly: forecast.list.slice(0, 8).map((s) => ({
      dt: s.dt * 1000,
      temp: Math.round(s.main.temp),
      icon: s.weather[0].icon,
      pop: Math.round((s.pop ?? 0) * 100),
    })),
    daily: buildDaily(forecast.list, timeZone),
  };
}

function weatherFetcher(config, env) {
  const lat = env.LAT || config.coords.lat;
  const lon = env.LON || config.coords.lon;
  return async () => {
    if (env.DEMO === "1" && !env.OWM_KEY) return demoWeather(config.timezone);
    if (!env.OWM_KEY) throw new Error("falta OWM_KEY");
    const qs = `lat=${lat}&lon=${lon}&units=metric&lang=es&appid=${env.OWM_KEY}`;
    const [current, forecast] = await Promise.all([
      fetchJson(`${OWM_BASE}/weather?${qs}`),
      fetchJson(`${OWM_BASE}/forecast?${qs}`),
    ]);
    return normalizeWeather(current, forecast, config.timezone);
  };
}

/* ------------------------ Fútbol (football-data) ------------------------ */

function seasonLabel(startDate) {
  const y = Number(String(startDate).slice(0, 4));
  return y ? `${y}/${String((y + 1) % 100).padStart(2, "0")}` : "";
}

export function normalizeStandings(raw) {
  const total = raw.standings.find((s) => s.type === "TOTAL") ?? raw.standings[0];
  return {
    season: seasonLabel(raw.season?.startDate),
    matchday: raw.season?.currentMatchday ?? null,
    sample: Boolean(raw._comment),
    table: total.table.map((r) => ({
      position: r.position,
      id: r.team.id,
      name: r.team.shortName || r.team.name,
      tla: r.team.tla,
      played: r.playedGames,
      won: r.won,
      draw: r.draw,
      lost: r.lost,
      gf: r.goalsFor,
      ga: r.goalsAgainst,
      gd: r.goalDifference,
      points: r.points,
    })),
  };
}

function standingsFetcher(config, env, loadSample) {
  return async () => {
    if (!env.FOOTBALL_DATA_KEY) return normalizeStandings(await loadSample());
    const raw = await fetchJson(`${FD_BASE}/competitions/${config.team.competition}/standings`, {
      "X-Auth-Token": env.FOOTBALL_DATA_KEY,
    });
    return normalizeStandings(raw);
  };
}

function normalizeMatch(m, teamId) {
  const side = (t) => ({ id: t.id, name: t.shortName || t.name, tla: t.tla });
  return {
    id: m.id,
    utcDate: m.utcDate,
    status: m.status,
    competition: m.competition?.name ?? "",
    matchday: m.matchday ?? null,
    home: side(m.homeTeam),
    away: side(m.awayTeam),
    isHome: m.homeTeam.id === teamId,
  };
}

export function normalizeCalendar(raw, teamId) {
  const from = Date.now() - 2 * 3600 * 1000; // incluye un partido en juego
  const matches = raw.matches
    .filter((m) => ACTIVE_STATUSES.has(m.status) && Date.parse(m.utcDate) >= from)
    .sort((a, b) => Date.parse(a.utcDate) - Date.parse(b.utcDate))
    .slice(0, 5)
    .map((m) => normalizeMatch(m, teamId));
  return { matches };
}

function calendarFetcher(config, env) {
  return async () => {
    if (!env.FOOTBALL_DATA_KEY) return normalizeCalendar(demoCalendar(config.team.id), config.team.id);
    const raw = await fetchJson(`${FD_BASE}/teams/${config.team.id}/matches`, {
      "X-Auth-Token": env.FOOTBALL_DATA_KEY,
    });
    return normalizeCalendar(raw, config.team.id);
  };
}

/* ------------------------------ Fábrica ------------------------------ */

export function createSources({ config, env, loadSample, log }) {
  const min = (m) => m * 60 * 1000;
  return {
    weather: cachedSource({ name: "weather", ttlMs: min(config.cacheMinutes.weather), fetcher: weatherFetcher(config, env), log }),
    standings: cachedSource({ name: "standings", ttlMs: min(config.cacheMinutes.standings), fetcher: standingsFetcher(config, env, loadSample), log }),
    calendar: cachedSource({ name: "calendar", ttlMs: min(config.cacheMinutes.calendar), fetcher: calendarFetcher(config, env), log }),
  };
}

/** Solo lo que el navegador necesita: nada de claves. */
export function publicConfig(config) {
  const { locale, timezone, city, team, buttons, refreshMinutes, nightMode, modalAutoCloseSeconds, dailyReloadAt } = config;
  return { locale, timezone, city, team, buttons, refreshMinutes, nightMode, modalAutoCloseSeconds, dailyReloadAt };
}

export const SECURITY_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "img-src 'self' https://openweathermap.org data:",
    "frame-src https:",
    "style-src 'self'",
    "script-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/* --------------- Datos de demostración (sin claves de API) --------------- */

function demoCalendar(teamId) {
  const day = 86400000;
  const rivals = [[86, "Real Madrid", "RMA"], [94, "Villarreal", "VIL"], [77, "Athletic", "ATH"], [90, "Betis", "BET"], [298, "Girona", "GIR"]];
  const celta = { id: teamId, shortName: "Celta", tla: "CEL" };
  const matches = rivals.map(([id, shortName, tla], i) => {
    const d = new Date(Date.now() + (2 + i * 7) * day);
    d.setUTCHours(i % 2 ? 19 : 20, 0, 0, 0);
    const rival = { id, shortName, tla };
    const home = i % 2 === 0;
    return {
      id: 900 + i, utcDate: d.toISOString(), status: "TIMED", matchday: 17 + i,
      competition: { name: "Primera Division" },
      homeTeam: home ? celta : rival, awayTeam: home ? rival : celta,
    };
  });
  return { matches };
}

function demoWeather(timeZone) {
  const now = Math.floor(Date.now() / 1000);
  const start = now - (now % 10800) + 10800;
  const icons = ["03d", "10d", "04d", "01d", "02d", "09d", "10n", "01n"];
  const list = Array.from({ length: 40 }, (_, i) => {
    const t = 11 + Math.round(4 * Math.sin(i / 2.5));
    return { dt: start + i * 10800, main: { temp: t, temp_max: t + 1, temp_min: t - 2 }, pop: (i % 5) / 5, weather: [{ icon: icons[i % 8], description: "nubes dispersas" }] };
  });
  const current = { name: "Santiago de Compostela", main: { temp: 12.4, feels_like: 10.8, humidity: 81 }, wind: { speed: 4.2 }, weather: [{ icon: "04d", description: "nubes rotas" }] };
  return normalizeWeather(current, { list }, timeZone);
}
