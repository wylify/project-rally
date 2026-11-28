# Retro Rally — prototype

Browser rally game with PS1-era rendering and an arcade/sim-hybrid driving model.
Three.js + TypeScript + Vite, no art assets (everything is generated in code).

**Play:** https://wylify.github.io/project-rally/

It's also a PWA: on a phone, use **Add to Home Screen** (iPhone: Share menu in Safari;
Android: browser menu → Install app). The installed game opens full-screen in landscape and
works offline after the first visit.

## Deploy

Every push to `main` builds the game and deploys it to GitHub Pages
(`.github/workflows/deploy.yml`). The build uses relative paths, so it works under any sub-path.
To build locally: `RALLY_HTTP=1 deno run -A npm:vite build` (output in `dist/`).
After changing the icon design, regenerate the icons with `python3 scripts/make-icons.py`.

## Run

```bash
deno install
deno run -A npm:vite
```

This serves **HTTPS** on port 5180 with a self-signed certificate, on your local network too
(the Network URL it prints). HTTPS is what lets tilt steering work on iPhone.

For desktop browsers without the certificate warning, run plain HTTP on port 5179 instead
(or alongside):

```bash
RALLY_HTTP=1 deno run -A npm:vite
```

With Node instead of Deno: `npm install`, then `npm run dev` (HTTPS) or `npm run dev:http`.

## Controls

| | Keyboard | Controller | Touch |
|---|---|---|---|
| Throttle / brake (reverse after a short stop) | ↑ / ↓ or W / S | RT / LT (analog), or right stick | GAS / BRAKE |
| Steer | ← → or A D | Left stick (analog) or D-pad | Drag on the left half, ◀ ▶ buttons, or tilt |
| Handbrake | Space | A / B / RB | HAND BRAKE |
| Reset to road | R | Y | ↺ |
| Camera | C | LB | CAM |
| Pause | Esc / P | Start | II |
| Tuning panel | T | | |
| Co-driver voice / mute | V / M | | |

**Settings** (main menu or pause): touch steering mode, auto-accelerate, touch sensitivity,
stick deadzone, steering response curve, vibration, and **Remap controller**, which works
for wheels, pedals and any controller without the standard layout. Mappings are saved per controller.

**Playing on a phone:** open the `https://<your-mac-ip>:5180` Network URL on a phone on the same Wi-Fi.
Safari warns that the connection isn't private (the certificate is self-signed): tap **Show Details →
visit this website**, then confirm. For tilt, pick TILT under Settings → Touch steering and allow
Motion & Orientation access when asked. iPhone asks again after each reload, on your first tap
of a stage. If tilt gets no data, the game says so after the start.

## Code map

- `src/vehicle.ts`: physics. Includes the arcade **drift assist**: once a slide starts (handbrake or brake tap with steering, or the rear stepping out), steering sets the drift angle and the path bends around the corner; centred steering or countersteer ends it. Toggle in Settings, tune under "Drift assist" in the tuning panel. Raycast suspension, slip-angle tyre model with a friction circle, AWD, auto gearbox, handbrake, assists. All tunables live in `defaultParams`.
- `src/stage.ts`: procedural point-to-point stage (arcs + straights, no self-overlap), heightfield with the road carved in, surfaces, trees/rocks, pace notes.
- `src/biomes.ts`: biome data (grip, colours, fog, scenery). Add a biome here.
- `src/retro.ts`: PS1 look. Vertex snapping, affine textures, vertex lighting and fog, low-res target, dithering, 15-bit colour.
- `src/stageMesh.ts`, `src/carMesh.ts`: low-poly geometry.
- `src/input.ts` merges keyboard, `src/gamepad.ts` (analog, remapping, rumble) and `src/touch.ts`; `src/settings.ts` stores preferences.
- `public/`: PWA manifest, service worker (`sw.js`, network first with offline cache) and icons.
- `src/camera.ts`, `src/audio.ts` (synthesised engine), `src/ghost.ts`, `src/particles.ts`.
- `src/main.ts`: game loop (fixed 120 Hz physics with interpolated rendering), menus, HUD, splits.

Debug from the browser console: `game.car`, `game.stage`, `game.warp(index)`, `game.input.override = {steer, throttle, brake, handbrake}`.
