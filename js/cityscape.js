// cityscape.js — Futuristic city skyline on a skysphere horizon

import * as THREE from 'three';

export class CityScape {
    constructor(scene) {
        this.scene = scene;
        this._build();
    }

    _seededRng(seed) {
        let s = seed >>> 0;
        return () => {
            s = (Math.imul(1664525, s) + 1013904223) >>> 0;
            return s / 4294967296;
        };
    }

    _drawCityCanvas() {
        // Canvas is 4096 wide × 2048 tall
        // V=0 (sphere south pole) = canvas y=2048 bottom  [below ground, never seen]
        // V=0.5 (sphere equator)  = canvas y=1024 middle  [horizon = ground level]
        // V=1 (sphere north pole) = canvas y=0 top        [zenith / overhead]
        // City is painted just above the equator (horizon): buildings rise from y=1024 upward
        const W = 4096, H = 2048;
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');

        // Fully transparent — scene.background (sky blue) shows through empty areas
        ctx.clearRect(0, 0, W, H);

        const rng = this._seededRng(8675309);
        const HORIZON = 1024; // y = horizon / equator of sphere

        // Buildings are tiny — truly distant. Max ~80px above horizon out of 2048 = ~7°.
        // Atmospheric perspective: far layers are washed out toward sky blue.

        // ── Layer 1: Farthest buildings — almost invisible, very short ──
        let x = 0;
        while (x < W) {
            const bw = 30 + rng() * 80;
            const bh = 8 + rng() * 22;        // 8–30px tall
            const by = HORIZON - bh;
            ctx.fillStyle = `rgba(155, 190, 220, 0.55)`;
            ctx.fillRect(x, by, bw, HORIZON - by);
            x += bw + rng() * 6;
        }

        // ── Layer 2: Mid-distance buildings ──
        x = 0;
        while (x < W) {
            const bw = 22 + rng() * 60;
            const bh = 14 + rng() * 36;       // 14–50px tall
            const by = HORIZON - bh;
            ctx.fillStyle = `rgba(90, 115, 155, 0.80)`;
            ctx.fillRect(x, by, bw, HORIZON - by);

            // Tiny windows — barely visible at distance
            if (bh > 24) {
                const cols = Math.max(1, Math.floor(bw / 8));
                const rows = Math.max(1, Math.floor(bh / 10));
                for (let r = 0; r < rows; r++) {
                    for (let c = 0; c < cols; c++) {
                        if (rng() < 0.45) {
                            const wx = x + 2 + c * ((bw - 4) / cols);
                            const wy = by + 2 + r * (bh / (rows + 1));
                            ctx.fillStyle = `rgba(200, 230, 255, ${0.3 + rng() * 0.35})`;
                            ctx.fillRect(wx, wy, 3, 4);
                        }
                    }
                }
            }
            x += bw + rng() * 8;
        }

        // ── Layer 3: Nearest (foreground) buildings — tallest, most detail ──
        x = 0;
        while (x < W) {
            const bw = 25 + rng() * 80;
            const bh = 22 + rng() * 58;       // 22–80px tall — still small/distant
            const by = HORIZON - bh;
            const hasSetback = rng() < 0.35;
            const hasSpire   = rng() < 0.25;

            // Dark steel-blue, slightly desaturated for distance
            const br = 45 + Math.floor(rng() * 20);
            const bg = 58 + Math.floor(rng() * 20);
            const bb = 88 + Math.floor(rng() * 25);
            ctx.fillStyle = `rgb(${br},${bg},${bb})`;
            ctx.fillRect(x, by, bw, HORIZON - by);

            let topY = by;
            if (hasSetback) {
                const sw = bw * 0.55;
                const sh = bh * 0.28;
                const sx = x + (bw - sw) / 2;
                topY = by - sh;
                ctx.fillStyle = `rgb(${br - 5},${bg - 3},${bb - 5})`;
                ctx.fillRect(sx, topY, sw, sh + 1);
                // Subtle neon band
                ctx.fillStyle = `rgba(0, 200, 255, 0.6)`;
                ctx.fillRect(sx, by - 1, sw, 2);
            }

            if (hasSpire) {
                const sh = bh * 0.3;
                const sx = x + bw / 2;
                ctx.beginPath();
                ctx.moveTo(sx - 1, topY);
                ctx.lineTo(sx, topY - sh);
                ctx.lineTo(sx + 1, topY);
                ctx.fillStyle = `rgb(${br},${bg},${bb})`;
                ctx.fill();
                // Tiny glowing tip
                const tg = ctx.createRadialGradient(sx, topY - sh, 0, sx, topY - sh, 4);
                tg.addColorStop(0, 'rgba(0, 230, 255, 0.9)');
                tg.addColorStop(1, 'rgba(0, 180, 255, 0)');
                ctx.beginPath();
                ctx.arc(sx, topY - sh, 4, 0, Math.PI * 2);
                ctx.fillStyle = tg;
                ctx.fill();
            }

            // Subtle roof accent
            if (rng() < 0.42) {
                ctx.fillStyle = rng() < 0.6
                    ? `rgba(0, 190, 255, 0.65)`
                    : `rgba(0, 255, 190, 0.55)`;
                ctx.fillRect(x, by, bw, 1);
            }

            // Windows — small, subtle
            const cols = Math.max(2, Math.floor(bw / 9));
            const rows = Math.max(1, Math.floor(bh / 11));
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    if (rng() < 0.48) {
                        const wx = x + 2 + c * ((bw - 4) / cols);
                        const wy = by + 3 + r * ((bh - 5) / rows);
                        const alpha = 0.3 + rng() * 0.4;
                        ctx.fillStyle = rng() < 0.6
                            ? `rgba(180, 220, 255, ${alpha})`
                            : `rgba(255, 245, 200, ${alpha})`;
                        ctx.fillRect(wx, wy, 4, 5);
                    }
                }
            }

            x += bw + rng() * 12;
        }

        // ── Atmospheric haze — fades upward from horizon, never reaches opaque sky level ──
        // Kept below the tallest buildings' tops so no solid band is visible against sky
        const haze = ctx.createLinearGradient(0, HORIZON - 60, 0, HORIZON + 5);
        haze.addColorStop(0,    'rgba(255, 255, 255, 0.0)');  // fully transparent at top edge
        haze.addColorStop(0.3,  'rgba(235, 245, 255, 0.18)');
        haze.addColorStop(0.65, 'rgba(220, 238, 255, 0.42)');
        haze.addColorStop(1,    'rgba(210, 232, 255, 0.60)'); // denser at horizon base
        ctx.fillStyle = haze;
        ctx.fillRect(0, HORIZON - 60, W, 65);

        // ── Subtle city light glow at the horizon base ──
        const glow = ctx.createLinearGradient(0, HORIZON - 15, 0, HORIZON + 8);
        glow.addColorStop(0, 'rgba(120, 190, 255, 0)');
        glow.addColorStop(0.5,'rgba(100, 170, 255, 0.12)');
        glow.addColorStop(1,  'rgba(80, 140, 220, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, HORIZON - 15, W, 23);

        return canvas;
    }

    _build() {
        const canvas = this._drawCityCanvas();
        const texture = new THREE.CanvasTexture(canvas);
        // flipY=true (default): canvas y=0 (top) → sphere north pole (zenith) ✓
        //                        canvas y=H/2   → sphere equator (horizon)    ✓

        const mat = new THREE.MeshBasicMaterial({
            map: texture,
            side: THREE.BackSide,   // render inside of sphere (drone is inside)
            transparent: true,
            alphaTest: 0.04,        // discard near-transparent pixels → background shows through
            fog: false,             // always visible, unaffected by scene fog
            depthWrite: false,      // never writes depth — pure background layer
        });

        // Sphere radius 580 — well past compound corners (~254 units diagonal)
        const geo = new THREE.SphereGeometry(580, 64, 32);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = -1;      // draw before everything else — true background
        this.scene.add(mesh);
    }
}
