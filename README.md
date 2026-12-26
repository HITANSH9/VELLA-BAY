# Vela Bay

A small open-world city in the browser, lived through a full day-night
cycle: rain fronts roll in off the bay, street races run at marked start
lines, and the wanted level brings cruisers after you — shake the heat at a
SPRAY booth. Buy a car of your own at Sol Motors on the Sunset Flats lot,
or just take any car you like, and see where it goes.
Built with Vite, TypeScript, React and three.js.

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
| WASD / arrows | Walk / drive |
| Mouse | Look around |
| E | Get in / out of a car, or use what is in front of you |
| F (hold) | Fire / punch |
| Right mouse (hold) | Aim / block |
| R | Reload (on foot) |
| Hold Alt, or 1–4, Q | Weapon wheel / pick a weapon / last weapon |
| L | Headlights |
| Q / R | Indicators, left / right (while driving) |
| Space | Jump (on foot) / handbrake (driving) |
| C (hold) | Look back |
| X / Z | Zoom the camera out / in |
| J | Take or drop a courier job (deliver to the beacon before the clock runs out) |
| P | Photo mode: freezes time, WASD moves the camera, mouse looks, wheel zooms, [ ] widens/narrows the lens, Space saves a PNG |
| V | Recentre the view |
| G or H | Horn (driving) / greet (on foot) |
| T (Shift+T) | Pass an hour (six hours) |
| M | Map |
| P / Esc | Pause and controls |

Braking lights the brake lamps; the steering wheel turns the signal off
again, like a real car. Full day-night and weather run on their own — Hold
**T** is just there for impatient people.

## Layout

- `src/game/` — engine, city, traffic, vehicles, character and combat
- `src/components/` — HUD, menus and the title screen
- `src/assets/cars/` — baked car models (`.bin`)
- `tools/bake-cars.mjs` — the baker that turns source glTF models into the
  packed `.bin` files the game loads
