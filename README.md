<img src="web/public/icons/logo.png" alt="DNGR" width="240">

# DNGR: Dados y Generales

Juego de estrategia por turnos para conquistar el mundo desde el navegador, con
amigos o contra robots, **punto a punto (P2P)** y sin servidor.

**Jugar: https://epassaro.github.io/dngr/**

Basado en [Tenés Empanadas Graciela](https://github.com/wfx/teg) (TEG), software
libre, compilado a WebAssembly.

- El juego es el código original de TEG (C++) compilado con Emscripten: servidor,
  cliente y robots.
- Quien crea la partida es el **anfitrión**: el servidor de TEG y los robots corren
  en su pestaña.
- Los demás jugadores se conectan directo al anfitrión por **WebRTC**. Para que los
  navegadores se encuentren se usa [Trystero](https://github.com/dmotz/trystero)
  con relays públicos de Nostr, así que no hay que mantener nada propio.
- La interfaz es nueva (HTML/JS) y reemplaza la de GTK. Reutiliza los temas
  originales (mapa, países, dados, tarjetas) y la traducción al español de TEG.

Reglamento oficial del juego de mesa (Yetem):
https://yetem.com/wp-content/uploads/2017/06/TEG.pdf

## Qué agrega al TEG original

- **Modo rápido** (opción de la sala): el defensor tira como máximo 2 dados.
- **Probabilidades** (opción de la sala, desactivada por defecto): antes de
  atacar, la chance exacta de conquistar el país.
- **Partida guardada**: si el anfitrión recarga la página, "Reabrir sala" la
  retoma desde el comienzo de la fase en curso; si cerró la pestaña o la app,
  "Continuar partida" en el inicio.
- **App instalable** (PWA): desde Chrome, "📲 Instalar la app"; contra robots se
  juega sin conexión.
- **Observadores**: entrar a mirar una partida, también si ya empezó.
- **Niebla de guerra** con los dados de los países ocultos (no se mostraban).
- Los 2 ejércitos de una tarjeta de un país propio se reclaman al final de
  cualquier turno, como dice el reglamento.

## Arquitectura

```
 Navegador del anfitrión                        Navegador de otro jugador
┌─────────────────────────────────┐            ┌───────────────────────────┐
│ teg-server.wasm                 │            │ UI (web/src)              │
│ teg-robot.wasm (uno por robot)  │  WebRTC    │ teg-client.wasm           │
│ teg-client.wasm + UI            │◄─────────►│                            │
└─────────────────────────────────┘            └───────────────────────────┘
```

Entre los módulos viaja el mismo protocolo de texto de siempre (`teg/protocol.txt`).

| Carpeta | Qué hay |
|---|---|
| `teg/` | Código de upstream (`wfx/teg@11645100`): lo propio de la web va bajo `#ifdef __EMSCRIPTEN__`; los cambios de reglas y bugs, abajo |
| `teg/common/queue_transport.*` | Transporte en memoria que reemplaza a los sockets |
| `teg/server/web_main.cpp` | Entradas del servidor para JS (abrir, alimentar y cortar conexiones; robots) |
| `teg/client/gui-web/web.cpp` | "GUI" web: pasa los `gui_*` a JS, exporta el estado en JSON y las acciones del jugador |
| `teg/client/web_bridge.cpp` | Conexión cliente/robot ↔ JS |
| `wasm/` | Makefile de Emscripten, `config.h` y gettext propio (tablas generadas desde `teg/po/*.po`) |
| `web/src/engine/` | Unión de los módulos wasm (anfitrión, cliente, robots) |
| `web/src/engine/save.js` | Partida guardada del anfitrión (IndexedDB) |
| `web/src/engine/odds.js` | Probabilidad exacta de conquista |
| `web/src/net/room.js` | Salas P2P con Trystero |
| `web/src/ui/map.js` | Mapa a partir de `teg_theme.xml` |
| `web/src/ui/fx.js` | Avisos, popup de combate, animaciones y sonidos |
| `web/scripts/clean-theme.py` | Genera el "Mapa ilustrado" (sin texto dibujado ni logo); ubicación de contadores y nombres hecha con el editor `?editar` |
| `web/test/smoke.mjs` | Prueba de punta a punta en Node: servidor + 3 robots + un jugador automatizado |
| `web/test/e2e.mjs` | Partida completa en Chrome con clics reales contra robots |
| `web/test/e2e-join.mjs` | Observadores, entrar tarde, volver a entrar, rendirse |
| `web/test/offline.mjs` | App instalada: abrir y jugar contra robots sin conexión |
| `web/src/sw.js`, `web/src/pwa.js` | App instalable: archivos guardados en el navegador y versiones nuevas |
| `web/test/simulate.mjs` | Partidas enteras entre robots en Node, para comparar reglas |

### Cambios al código de TEG

Fuera de lo propio de la web, estos cambios tocan reglas o arreglan bugs del
original (candidatos a mandar a `wfx/teg`):

- **Modo rápido**: opción `rules` del servidor; usa el campo `reglas` que ya
  viajaba en `modalidad` sin usarse (`server/options.cpp`, `server/play.cpp`).
- **Tarjetas**: el servidor ya no pone solo los 2 ejércitos de una tarjeta
  propia recién recibida; se reclaman con `ejer2` al final de cualquier turno
  (`server/play.cpp`, `client/ejer2.cpp`).
- **Tarjetas de un jugador que sale**: el que elimina a otro hereda sus
  tarjetas, como dice el reglamento; al rendirse vuelven al mazo. El original
  las dejaba fuera del juego (`token_attack()`, `token_surrender()`,
  `server/play.cpp`).
- **Dados con niebla de guerra**: el cliente rechazaba el país `-1` que manda
  el servidor para un ataque oculto (`clitok_dados()`, `client/inputfd.cpp`).
- **Volver a entrar**: `token_typeofgame()` tenía la condición al revés y
  `token_new_round()` contestaba con el jugador de turno en vez del que abrió
  la ronda (`server/play.cpp`).
- Traducción al español corregida (`teg/po/es.po`).

## Compilar y correr

Requisitos: Node 22+, Python 3, make y [Emscripten](https://emscripten.org/).

```sh
# Emscripten local (una vez)
git clone https://github.com/emscripten-core/emsdk.git .emsdk
.emsdk/emsdk install latest && .emsdk/emsdk activate latest

# Módulos wasm
source .emsdk/emsdk_env.sh
make -C wasm            # LANGS="es pt_BR" para sumar idiomas

# Interfaz
cd web
npm install
npm test                # partida automática en Node
npm run dev             # http://localhost:5173
npm run build           # sitio estático en web/dist/

# Pruebas en el navegador (con `npm run dev` corriendo; necesitan Chrome,
# o CHROME=/ruta/al/chrome)
npm run test:e2e        # FOG=1 niebla de guerra, QUICK=1 modo rápido
npm run test:join
npm run test:offline    # compila y prueba sin conexión (no necesita `npm run dev`)
node test/simulate.mjs <semilla> <0|1>   # robots contra robots; 1 = modo rápido
```

Para probar en una sola máquina, abrí la partida en una pestaña y el link de
invitación en otra ventana (o en otro navegador).

`web/dist/` es un sitio 100% estático: se puede publicar en GitHub Pages,
Netlify, etc. No hace falta backend. Cada push a `master` lo compila, corre
`npm test` y lo publica en GitHub Pages (`.github/workflows/pages.yml`).

## Limitaciones conocidas

- La partida corre en la pestaña del anfitrión: si la cierra y no vuelve, la
  partida termina. Se puede retomar en ese mismo navegador, pero solo si no
  cambió el motor (se guarda la memoria del servidor wasm).
- Algunas redes muy restrictivas (CGNAT, firewalls corporativos) no permiten
  conexiones WebRTC directas sin un servidor TURN.
- Los puntajes históricos no se guardan entre partidas.

## Licencia

GPL v2 (ver `LICENSE`), igual que TEG. El código de `teg/` y los temas son de sus autores
originales (ver `teg/AUTHORS` y `teg/PEOPLE`).
