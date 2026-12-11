# Janet · dashboard de pared

Panel para una Galaxy Tab A9+ en horizontal dentro de Fully Kiosk Browser. Muestra la clasificación de LaLiga con el RC Celta destacado, la hora, el tiempo y el próximo partido. No necesita dependencias npm ni build.

## Estructura

```
janet/
├── server.js                 # Servidor Node (http nativo): API con caché + estáticos
├── lib/core.js               # Lógica común: fuentes, caché, normalización, cabeceras
├── config.json               # Ciudad, coordenadas, equipo, botones, modo nocturno
├── data/standings.sample.json
├── public/                   # Frontend (sin frameworks)
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   └── sw.js                 # Abre sin conexión (solo con HTTPS)
├── netlify/functions/        # Alternativa: las mismas rutas como funciones de Netlify
├── netlify.toml
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── package.json
```

## Variables de entorno

| Variable | Obligatoria | Descripción |
|---|---|---|
| `OWM_KEY` | Sí | Clave gratuita de OpenWeatherMap |
| `FOOTBALL_DATA_KEY` | No | Clave gratuita de football-data.org. Si falta, se usan datos de ejemplo |
| `LAT`, `LON` | No | Coordenadas. Si faltan, se usan las de `config.json` |
| `PORT` | No | Puerto, por defecto `8080` |
| `DEMO` | No | Con `1` y sin `OWM_KEY`, muestra un tiempo de ejemplo |

Las claves solo existen en el servidor. El navegador pide `/weather`, `/laliga/standings`, `/calendar` y `/config` a su mismo origen.

## Arrancar con Docker (red local)

```bash
cp .env.example .env      # rellena OWM_KEY y FOOTBALL_DATA_KEY
docker compose up -d --build
docker compose logs -f    # los fallos de las fuentes salen aquí
```

Abre `http://IP-DEL-SERVIDOR:8080`. No redirijas ese puerto en el router.

Sin Docker: `node server.js` (Node 24+), o `npm run demo` para probar el diseño sin claves.

## Despliegue alternativo en Netlify

1. Sube el repositorio a Netlify. No hace falta comando de build y el directorio publicado es `public`.
2. En Site settings → Environment variables, añade `OWM_KEY` y `FOOTBALL_DATA_KEY`.
3. Las funciones de `netlify/functions` atienden las mismas rutas. La CDN de Netlify guarda las respuestas buenas (10 min para el tiempo y 5 min para la clasificación) y sigue sirviendo la última durante 24 h si la fuente falla.

Ten en cuenta que en Netlify la URL es pública y no lleva login. Las claves están protegidas, pero cualquiera con la URL puede ver el panel.

## Fully Kiosk Browser

- Settings → Web Content Settings → Start URL: la URL del panel.
- Web Zoom and Scaling: desactiva el zoom y deja la escala al 100 % (la tablet trabaja a unos 1280×800 px CSS).
- Device Management: Keep Screen On activado y la orientación fijada en horizontal.
- Advanced Web Settings: activa Enable JavaScript Interface si quieres que el modo nocturno baje también el brillo real (`nightMode.fullyBrightness`, de 0 a 255).
- Opcional: Auto Reload on Network Reconnect.

## Personalizar (`config.json`)

- Ciudad: `city` y `coords` (`lat`, `lon`).
- Equipo: `team.id` es el id de football-data.org (Celta = 558; puedes buscarlo en `/v4/competitions/PD/teams`). `team.badge` es el texto del badge. `team.competition` es el código de la liga (`PD` = LaLiga).
- Botones: la lista `buttons`. Hay dos tipos:
  - `{ "label": "Próximo partido", "type": "nextMatch" }`: muestra el próximo partido y, al tocarlo, los cinco siguientes.
  - `{ "label": "Texto", "type": "iframe", "url": "https://…" }`: abre la web en un iframe a pantalla completa. Solo admite `https`. Muchas webs, entre ellas laliga.com y rccelta.es, impiden mostrarse dentro de un iframe y aparecerán en blanco. Para este tipo usa URLs pensadas para incrustarse (widgets o embeds).
- Refrescos: `refreshMinutes` (navegador) y `cacheMinutes` (servidor).
- Modo nocturno: `nightMode.enabled`, `start`, `end`, `dimOpacity`.
- `modalAutoCloseSeconds`: cierra solo las ventanas abiertas. `dailyReloadAt`: recarga diaria, que solo se hace si el servidor responde.

Con Docker, `config.json` se monta como volumen. Tras editarlo basta con `docker compose restart`.

## Robustez

- El servidor guarda en memoria el último dato bueno. Si una fuente falla, sigue sirviéndolo marcado como `stale`. Si nunca tuvo datos, responde `502 {"error":"weather_unavailable"}` (o `standings_unavailable` / `calendar_unavailable`).
- El navegador guarda en `localStorage` lo último recibido. Sin conexión siguen la hora, la fecha y los últimos datos, y la barra inferior pasa a naranja con el aviso, por ejemplo "Error: tiempo".
- Los textos de las API se insertan siempre con `textContent`. Hay CSP estricta, sin cookies y sin CDN. Los iconos vienen solo de `openweathermap.org/img/wn`.
