# Vela Bay

A small open-world night city in the browser: walk around, take any car you
like, and see where it goes. Built with Vite, TypeScript, React and three.js.

## Running it

You need [Node.js](https://nodejs.org/) 20 or newer installed.

```bash
git clone https://github.com/HITANSH9/VELLA-BAY.git
cd VELLA-BAY
npm install
npm run dev
```

Then open <http://localhost:5173/> in Chrome, Edge, Firefox or Safari and
press **Play**. Keep the terminal open while you play; `Ctrl+C` stops the
game server.

WebGL is required — if the city will not start, turn on hardware
acceleration in your browser settings (`chrome://settings/system`).

## No install: the single-file build

```bash
npm run build
```

This produces one self-contained `dist/index.html` (about 28 MB, all car
models and textures inlined). You can open that file straight in a browser,
no server needed.

## Controls

| Key | What |
| --- | --- |
| WASD | Walk / drive |
| Mouse | Look around |
| E | Get in / out of a car |
| Hold Alt | Choose a weapon |
| M | Map |
| P | Pause and controls |

While driving: **F** toggles headlights, **Q/E** (or the arrow keys) work
the indicators, and braking lights the brake lamps.

## Layout

- `src/game/` — engine, city, traffic, vehicles, character and combat
- `src/components/` — HUD, menus and the title screen
- `src/assets/cars/` — baked car models (`.bin`)
- `tools/bake-cars.mjs` — the baker that turns source glTF models into the
  packed `.bin` files the game loads
