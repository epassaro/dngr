# TEG en el navegador

Port de [Tenés Empanadas Graciela](https://github.com/wfx/teg) a WebAssembly,
para jugar en el navegador con amigos, **punto a punto (P2P)** y sin servidor.

- El juego es el código original de TEG (C++) compilado con Emscripten: servidor,
  cliente y robots.
- Quien crea la partida es el **anfitrión**: el servidor de TEG y los robots corren
  en su pestaña.
- Los demás jugadores se conectan directo al anfitrión por **WebRTC**. Para que los
  navegadores se encuentren se usa [Trystero](https://github.com/dmotz/trystero)
  con relays públicos de Nostr, así que no hay que mantener nada propio.
- La interfaz es nueva (HTML/JS) y reemplaza la de GTK. Reutiliza los temas
  originales (mapa, países, dados, tarjetas) y la traducción al español de TEG.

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
| `teg/` | Código de upstream (`wfx/teg@11645100`) con cambios mínimos bajo `#ifdef __EMSCRIPTEN__` |
| `teg/common/queue_transport.*` | Transporte en memoria que reemplaza a los sockets |
| `teg/server/web_main.cpp` | Entradas del servidor para JS (abrir, alimentar y cortar conexiones; robots) |
| `teg/client/gui-web/web.cpp` | "GUI" web: pasa los `gui_*` a JS, exporta el estado en JSON y las acciones del jugador |
| `teg/client/web_bridge.cpp` | Conexión cliente/robot ↔ JS |
| `wasm/` | Makefile de Emscripten, `config.h` y gettext propio (tablas generadas desde `teg/po/*.po`) |
| `web/src/engine/` | Unión de los módulos wasm (anfitrión, cliente, robots) |
| `web/src/net/room.js` | Salas P2P con Trystero |
| `web/src/ui/map.js` | Mapa a partir de `teg_theme.xml` |
| `web/test/smoke.mjs` | Prueba de punta a punta en Node: servidor + 3 robots + un jugador automatizado |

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
```

Para probar en una sola máquina, abrí la partida en una pestaña y el link de
invitación en otra ventana (o en otro navegador).

`web/dist/` es un sitio 100% estático: se puede publicar en GitHub Pages,
Netlify, etc. No hace falta backend.

## Limitaciones conocidas

- Si el anfitrión cierra la pestaña, la partida termina.
- Algunas redes muy restrictivas (CGNAT, firewalls corporativos) no permiten
  conexiones WebRTC directas sin un servidor TURN.
- Los puntajes históricos no se guardan entre partidas.

## Licencia

GPL v2, igual que TEG. El código de `teg/` y los temas son de sus autores
originales (ver `teg/AUTHORS` y `teg/PEOPLE`).
