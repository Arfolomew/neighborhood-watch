# Neighborhood Watch

A 3D rebel drone combat game built with Three.js for VibeJam 2026.

## Play Now

[https://jakemakesai.com](https://jakemakesai.com)

## About

You pilot a rebel drone through a surveillance-state compound. Destroy propaganda towers, fight enemy drones, and liberate zones to take back the neighborhood.

## Features

- Three.js r170 with procedural city generation
- Walled compound with guard towers, barbed wire, and locked gates
- Propaganda tower destruction and enemy drone combat
- Multi-level progression system with zone liberation
- Procedural explosion effects and projectile physics
- Full mobile support with dual dpad touch controls
- Original soundtrack and combat audio
- Minimap with zone status indicators

## Tech Stack

- **Rendering:** Three.js r170 (vanilla JS, no build step)
- **Audio:** Howler.js
- **Textures:** Procedural canvas-generated (no external texture assets)
- **Hosting:** Cloudflare Pages

## Controls

### Desktop
- **Space** — Forward
- **Shift** — Backward
- **Arrow Up/Down** — Altitude
- **Arrow Left/Right** — Turn
- **Mouse Click** — Fire

### Mobile
- **Left Dpad** — Move (forward/backward/strafe)
- **Right Dpad** — Steer (turn/altitude)
- **Fire Button** — Shoot

## Running Locally

No build step required. Just serve the files:

```bash
npx serve .
```

Then open `http://localhost:3000` in your browser.

## License

Open source. Feel free to learn from, remix, or build on this project.
