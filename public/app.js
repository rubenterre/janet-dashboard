"use strict";
// Janet · dashboard de pared. Sin dependencias.

const DEFAULTS = {
  locale: "es-ES",
  timezone: "Europe/Madrid",
  team: { id: 558, badge: "Celta", competitionLabel: "LALIGA EA SPORTS" },
  buttons: [{ label: "Próximo partido", type: "nextMatch" }],
  refreshMinutes: { weather: 15, standings: 5, calendar: 15 },
  nightMode: { enabled: true, start: "23:00", end: "07:00", dimOpacity: 0.55 },
  modalAutoCloseSeconds: 120,
  dailyReloadAt: "04:00",
};
const FETCH_TIMEOUT_MS = 10000;
const ICON_URL = (code) => `https://openweathermap.org/img/wn/${encodeURIComponent(code)}@2x.png`;
const SOURCE_LABELS = { weather: "tiempo", standings: "clasificación", calendar: "calendario" };

const state = { config: DEFAULTS, errors: new Set(), lastOk: null, calendar: null, modalTimer: null };
const $ = (id) => document.getElementById(id);

/* ---------------- Utilidades ---------------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function setText(id, value) {
  const node = $(id);
  const text = String(value);
  if (node && node.textContent !== text) node.textContent = text;
}

function fmt(options, date = new Date()) {
  return new Intl.DateTimeFormat(state.config.locale, { timeZone: state.config.timezone, ...options }).format(date);
}

const hhmm = (date = new Date()) => fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, date);
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const signed = (n) => (n > 0 ? `+${n}` : String(n));

function minutesOfDay(hm) {
  const [h, m] = String(hm).split(":").map(Number);
  return h * 60 + (m || 0);
}

function nowMinutesLocal() {
  return minutesOfDay(hhmm());
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/* Último dato bueno en localStorage: sobrevive a recargas sin conexión. */
const store = {
  save(key, data) {
    try { localStorage.setItem(`janet:${key}`, JSON.stringify(data)); } catch { /* cuota llena: se ignora */ }
  },
  load(key) {
    try { return JSON.parse(localStorage.getItem(`janet:${key}`)); } catch { return null; }
  },
};

/* ---------------- Reloj ---------------- */

function renderClock() {
  const now = new Date();
  setText("clock-hm", hhmm(now));
  setText("clock-s", fmt({ second: "2-digit" }, now).padStart(2, "0"));
  setText("clock-date", capitalize(fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" }, now)));
}

function startClock() {
  const tick = () => {
    renderClock();
    setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
  };
  tick();
}

/* ---------------- Tiempo ---------------- */

function weatherIcon(code, alt) {
  const img = el("img");
  img.src = ICON_URL(code);
  img.alt = alt || "";
  img.width = 100;
  img.height = 100;
  img.decoding = "async";
  return img;
}

function renderCurrentWeather(w) {
  const icon = $("now-icon");
  const src = ICON_URL(w.current.icon);
  if (icon.getAttribute("src") !== src) icon.src = src;
  icon.alt = w.current.description;
  icon.hidden = false;
  setText("weather-city", state.config.city || w.city);
  setText("now-temp", w.current.temp);
  setText("now-desc", w.current.description);
  setText("now-feels", `${w.current.feelsLike}°`);
  setText("now-hum", `${w.current.humidity}%`);
  setText("now-wind", `${w.current.windKmh} km/h`);
}

function renderHourly(hours) {
  const items = hours.slice(0, 8).map((h) => {
    const li = el("li", "slot");
    li.append(el("span", "when", hhmm(new Date(h.dt))), weatherIcon(h.icon), el("span", "t", `${h.temp}°`));
    return li;
  });
  $("hourly").replaceChildren(...items);
}

function renderDaily(days) {
  const items = days.slice(0, 5).map((d) => {
    const li = el("li", "slot");
    const name = fmt({ weekday: "short" }, new Date(d.dt)).replace(".", "");
    li.append(el("span", "when", name), weatherIcon(d.icon, d.description), el("span", "max", `${d.max}°`), el("span", "min", `${d.min}°`));
    return li;
  });
  $("daily").replaceChildren(...items);
}

function renderWeather(w) {
  renderCurrentWeather(w);
  renderHourly(w.hourly || []);
  renderDaily(w.daily || []);
  setText("weather-updated", `Act. ${hhmm(new Date(w.fetchedAt || Date.now()))}`);
}

/* ---------------- Clasificación ---------------- */

function zoneClass(pos, total) {
  if (pos <= 4) return "ucl";
  if (pos <= 6) return "uel";
  if (pos > total - 3) return "down";
  return "";
}

function teamCell(row, isTeam) {
  const cell = el("span", "team");
  if (isTeam) cell.append(el("span", "badge", state.config.team.badge || row.name));
  else cell.textContent = row.name;
  return cell;
}

function standingsRow(row, total) {
  const isTeam = row.id === state.config.team.id;
  const tr = el("div", "tr row");
  tr.setAttribute("role", "row");
  if (row.position <= 4) tr.classList.add("top4");
  if (isTeam) tr.classList.add("is-team");
  tr.append(
    el("span", "pos", row.position),
    el("span", `zone ${zoneClass(row.position, total)}`),
    teamCell(row, isTeam),
    el("span", "", row.played),
    el("span", "muted", row.won),
    el("span", "muted", row.draw),
    el("span", "muted", row.lost),
    el("span", "muted opt", row.gf),
    el("span", "muted opt", row.ga),
    el("span", "", signed(row.gd)),
    el("span", "pts", row.points),
  );
  return tr;
}

function renderStandings(s) {
  const rows = s.table.map((r) => standingsRow(r, s.table.length));
  $("standings-body").replaceChildren(...rows);
  const label = state.config.team.competitionLabel || "LALIGA EA SPORTS";
  setText("season-text", `Temporada ${s.season} · ${label}${s.sample ? " · DEMO" : ""}`);
  setText("standings-updated", `Actualizado ${hhmm(new Date(s.fetchedAt || Date.now()))}${s.matchday ? ` · Jornada ${s.matchday}` : ""}`);
}

/* ---------------- Próximo partido ---------------- */

function matchTitle(m) {
  return `${m.home.name} – ${m.away.name}`;
}

function matchWhen(m) {
  const d = new Date(m.utcDate);
  return `${fmt({ weekday: "short", day: "numeric", month: "short" }, d).replace(/\./g, "")} · ${hhmm(d)}`;
}

function renderMatchButton(btn) {
  const next = state.calendar?.matches?.[0];
  const text = el("span");
  text.append(el("span", "label", "Próximo partido"));
  text.append(el("span", "vs", next ? matchTitle(next) : "Sin partidos programados"));
  btn.replaceChildren(text);
  if (next) btn.append(el("span", "when", matchWhen(next)));
}

function renderCalendar(c) {
  state.calendar = c;
  document.querySelectorAll("[data-type='nextMatch']").forEach(renderMatchButton);
}

function matchesList() {
  const list = el("ol", "matches");
  const matches = state.calendar?.matches || [];
  if (!matches.length) list.append(el("li", "match", "No hay partidos programados."));
  for (const m of matches) {
    const li = el("li", "match");
    const teams = el("span", "m-teams");
    const home = el("span", m.isHome ? "us" : "", m.home.name);
    const away = el("span", m.isHome ? "" : "us", m.away.name);
    teams.append(home, document.createTextNode(" – "), away);
    const comp = `${m.competition}${m.matchday ? ` · J${m.matchday}` : ""}`;
    li.append(el("span", "m-date", matchWhen(m)), teams, el("span", "m-comp", comp));
    list.append(li);
  }
  return list;
}

/* ---------------- Botones y modal ---------------- */

function isSafeUrl(url) {
  try { return new URL(url).protocol === "https:"; } catch { return false; }
}

function openModal(title, content) {
  setText("modal-title", title);
  $("modal-body").replaceChildren(content);
  $("modal").hidden = false;
  clearTimeout(state.modalTimer);
  const secs = Number(state.config.modalAutoCloseSeconds) || 0;
  if (secs > 0) state.modalTimer = setTimeout(closeModal, secs * 1000);
}

function closeModal() {
  clearTimeout(state.modalTimer);
  $("modal").hidden = true;
  $("modal-body").replaceChildren(); // descarga el iframe
}

function iframeView(url) {
  const wrap = el("div");
  const frame = el("iframe");
  frame.src = url;
  frame.referrerPolicy = "no-referrer";
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
  frame.loading = "lazy";
  wrap.append(frame, el("p", "modal-hint", "Si queda en blanco, esa web no permite mostrarse dentro de otro panel."));
  return wrap;
}

function onButton(cfg) {
  if (cfg.type === "nextMatch") return openModal("Próximos partidos · RC Celta", matchesList());
  if (cfg.type === "iframe" && isSafeUrl(cfg.url)) return openModal(cfg.label, iframeView(cfg.url));
}

function renderButtons() {
  const nodes = state.config.buttons.map((cfg) => {
    const btn = el("button", cfg.type === "nextMatch" ? "btn btn-match" : "btn", cfg.label);
    btn.type = "button";
    btn.dataset.type = cfg.type;
    btn.addEventListener("click", () => onButton(cfg));
    if (cfg.type === "nextMatch") renderMatchButton(btn);
    return btn;
  });
  $("buttons").replaceChildren(...nodes);
  $("modal-close").addEventListener("click", closeModal);
  $("modal").addEventListener("click", (e) => { if (e.target === $("modal")) closeModal(); });
}

/* ---------------- Estado ---------------- */

function renderStatus() {
  const box = $("status");
  const errors = [...state.errors].map((k) => SOURCE_LABELS[k]);
  box.classList.toggle("is-error", errors.length > 0);
  $("season-pill").classList.toggle("is-warn", state.errors.has("standings"));
  if (errors.length) setText("status-text", `Error: ${errors.join("/")}${navigator.onLine ? "" : " · sin conexión"}`);
  else setText("status-text", state.lastOk ? `Actualizado ${hhmm(state.lastOk)}` : "Cargando…");
}

function markSource(key, ok) {
  if (ok) state.errors.delete(key);
  else state.errors.add(key);
  if (ok) state.lastOk = new Date();
  renderStatus();
}

/* ---------------- Ciclo de datos ---------------- */

const SOURCES = {
  weather: { url: "/weather", render: renderWeather },
  standings: { url: "/laliga/standings", render: renderStandings },
  calendar: { url: "/calendar", render: renderCalendar },
};

function safeRender(key, data) {
  try { SOURCES[key].render(data); return true; } catch (err) { console.error(`render ${key}`, err); return false; }
}

async function refresh(key) {
  try {
    const data = await fetchJson(SOURCES[key].url);
    if (data.error) throw new Error(data.error);
    if (!safeRender(key, data)) throw new Error("datos no válidos");
    store.save(key, data);
    markSource(key, !data.stale); // dato antiguo servido por el servidor = aviso
  } catch (err) {
    console.warn(`[janet] ${key}: ${err.message}`);
    markSource(key, false); // se mantiene en pantalla lo último que había
  }
}

function restoreCached() {
  for (const key of Object.keys(SOURCES)) {
    const data = store.load(key);
    if (data) safeRender(key, data);
  }
}

function schedule(key) {
  const minutes = Number(state.config.refreshMinutes?.[key]) || 10;
  refresh(key);
  setInterval(() => refresh(key), minutes * 60 * 1000);
}

/* ---------------- Modo nocturno y recarga diaria ---------------- */

function isNightNow(nm) {
  const now = nowMinutesLocal();
  const start = minutesOfDay(nm.start);
  const end = minutesOfDay(nm.end);
  return start > end ? now >= start || now < end : now >= start && now < end;
}

function applyNightMode() {
  const nm = state.config.nightMode;
  const night = Boolean(nm?.enabled) && isNightNow(nm);
  if (document.body.classList.contains("is-night") === night && state.nightApplied) return;
  state.nightApplied = true;
  document.body.classList.toggle("is-night", night);
  document.body.style.setProperty("--night-dim", String(nm?.dimOpacity ?? 0.55));
  // Fully Kiosk expone window.fully: si existe, baja también el brillo real de la pantalla.
  const level = nm?.fullyBrightness?.[night ? "night" : "day"];
  if (window.fully && typeof window.fully.setScreenBrightness === "function" && Number.isFinite(level)) {
    window.fully.setScreenBrightness(level);
  }
}

function scheduleDailyReload() {
  const at = state.config.dailyReloadAt;
  if (!at) return;
  setInterval(async () => {
    if (hhmm() !== at) return;
    try { await fetchJson("/health"); location.reload(); } catch { /* sin servidor: no recargar */ }
  }, 60 * 1000);
}

/* ---------------- Arranque ---------------- */

async function loadConfig() {
  try {
    const cfg = await fetchJson("/config");
    store.save("config", cfg);
    return cfg;
  } catch {
    return store.load("config") || {};
  }
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

async function init() {
  startClock();
  const cfg = await loadConfig();
  state.config = { ...DEFAULTS, ...cfg, team: { ...DEFAULTS.team, ...cfg.team } };
  renderClock();
  renderButtons();
  restoreCached();
  renderStatus();
  Object.keys(SOURCES).forEach(schedule);
  applyNightMode();
  setInterval(applyNightMode, 30 * 1000);
  scheduleDailyReload();
  registerServiceWorker();
  window.addEventListener("online", () => Object.keys(SOURCES).forEach(refresh));
  window.addEventListener("offline", renderStatus);
  document.addEventListener("contextmenu", (e) => e.preventDefault());
}

document.addEventListener("DOMContentLoaded", init);
