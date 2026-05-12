// Shared explosion sprite system — pooled particles for zero-alloc combat
import * as THREE from 'three';

// Generate procedural fireball texture via canvas
function makeFireballTexture() {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const cx = size / 2, cy = size / 2;

    const outer = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
    outer.addColorStop(0, 'rgba(255, 200, 50, 1)');
    outer.addColorStop(0.25, 'rgba(255, 120, 20, 0.9)');
    outer.addColorStop(0.5, 'rgba(200, 60, 10, 0.6)');
    outer.addColorStop(0.75, 'rgba(80, 30, 10, 0.3)');
    outer.addColorStop(1, 'rgba(30, 30, 30, 0)');
    ctx.fillStyle = outer;
    ctx.fillRect(0, 0, size, size);

    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.15);
    core.addColorStop(0, 'rgba(255, 255, 220, 1)');
    core.addColorStop(1, 'rgba(255, 255, 220, 0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
}

function makeSmokeTexture() {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const cx = size / 2, cy = size / 2;

    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
    grad.addColorStop(0, 'rgba(60, 60, 60, 0.7)');
    grad.addColorStop(0.6, 'rgba(40, 40, 40, 0.3)');
    grad.addColorStop(1, 'rgba(20, 20, 20, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
}

// Cached textures (created once)
let fireballTex = null;
let smokeTex = null;
const debrisGeo = new THREE.BoxGeometry(0.15, 0.15, 0.5);

function getFireballTex() {
    if (!fireballTex) fireballTex = makeFireballTexture();
    return fireballTex;
}

function getSmokeTex() {
    if (!smokeTex) smokeTex = makeSmokeTexture();
    return smokeTex;
}

// --- Particle Pool ---
// Pre-allocate sprite + debris particles to avoid per-explosion material/mesh creation.
// Each particle is created ONCE and recycled by toggling visibility + resetting properties.

const POOL_FIREBALLS = 30;
const POOL_SMOKE = 40;
const POOL_DEBRIS = 20;

const _fireballPool = [];
const _smokePool = [];
const _debrisPool = [];

let _poolScene = null; // set on first use

function ensurePool(scene) {
    if (_poolScene === scene) return;
    _poolScene = scene;

    // Pre-create fireball sprites
    for (let i = 0; i < POOL_FIREBALLS; i++) {
        const mat = new THREE.SpriteMaterial({ map: getFireballTex(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
        const sprite = new THREE.Sprite(mat);
        sprite.visible = false;
        scene.add(sprite);
        _fireballPool.push({ mesh: sprite, mat, inUse: false });
    }

    // Pre-create smoke sprites
    for (let i = 0; i < POOL_SMOKE; i++) {
        const mat = new THREE.SpriteMaterial({ map: getSmokeTex(), transparent: true, opacity: 0, depthWrite: false });
        const sprite = new THREE.Sprite(mat);
        sprite.visible = false;
        scene.add(sprite);
        _smokePool.push({ mesh: sprite, mat, inUse: false });
    }

    // Pre-create debris meshes
    for (let i = 0; i < POOL_DEBRIS; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: 0x444444, transparent: true, opacity: 0 });
        const mesh = new THREE.Mesh(debrisGeo, mat);
        mesh.visible = false;
        scene.add(mesh);
        _debrisPool.push({ mesh, mat, inUse: false });
    }
}

function acquireFromPool(pool) {
    for (let i = 0; i < pool.length; i++) {
        if (!pool[i].inUse) {
            pool[i].inUse = true;
            pool[i].mesh.visible = true;
            return pool[i];
        }
    }
    return null; // pool exhausted — skip this particle (graceful degradation)
}

function releaseToPool(poolItem) {
    poolItem.inUse = false;
    poolItem.mesh.visible = false;
    poolItem.mat.opacity = 0;
}

// --- Explosion configs ---
const CONFIGS = {
    small:  { fireballs: 2, smoke: 3, debris: 1, spread: 3, fireScale: 1.5, upForce: 4 },
    medium: { fireballs: 4, smoke: 5, debris: 3, spread: 5, fireScale: 2.5, upForce: 6 },
    large:  { fireballs: 6, smoke: 8, debris: 5, spread: 6, fireScale: 3.5, upForce: 8 },
};

// Spawn a small hit puff (2 smoke sprites from pool)
export function spawnHitEffect(scene, pos, explosions) {
    ensurePool(scene);
    const particles = [];

    for (let i = 0; i < 2; i++) {
        const poolItem = acquireFromPool(_smokePool);
        if (!poolItem) continue;
        poolItem.mesh.position.copy(pos);
        poolItem.mesh.scale.setScalar(0.4);
        poolItem.mat.opacity = 0.7;
        particles.push({
            poolItem, type: 'smoke',
            vel: new THREE.Vector3((Math.random() - 0.5) * 3, 1 + Math.random() * 3, (Math.random() - 0.5) * 3),
            life: 0.4 + Math.random() * 0.3, age: 0, baseScale: 0.4,
            originX: pos.x, originY: pos.y, originZ: pos.z,
        });
    }

    if (particles.length > 0) {
        explosions.push({ particles, age: 0, maxLife: 0.8 });
    }
}

// Spawn a destroy explosion (fireballs + smoke + debris from pool)
export function spawnDestroyExplosion(scene, pos, explosions, size = 'medium') {
    ensurePool(scene);
    const config = CONFIGS[size] || CONFIGS.medium;
    const particles = [];

    // Fireballs
    for (let i = 0; i < config.fireballs; i++) {
        const poolItem = acquireFromPool(_fireballPool);
        if (!poolItem) continue;
        poolItem.mesh.position.copy(pos);
        const baseScale = config.fireScale * (0.6 + Math.random() * 0.8);
        poolItem.mesh.scale.setScalar(baseScale * 0.3);
        poolItem.mat.opacity = 0.9;
        const delay = Math.random() * 0.15;
        particles.push({
            poolItem, type: 'fireball',
            vel: new THREE.Vector3((Math.random() - 0.5) * config.spread, 1 + Math.random() * config.upForce, (Math.random() - 0.5) * config.spread),
            life: 0.5 + Math.random() * 0.6, age: -delay, baseScale,
            originX: pos.x, originY: pos.y, originZ: pos.z,
        });
    }

    // Smoke
    for (let i = 0; i < config.smoke; i++) {
        const poolItem = acquireFromPool(_smokePool);
        if (!poolItem) continue;
        poolItem.mesh.position.copy(pos);
        const baseScale = 0.5 + Math.random() * 0.5;
        poolItem.mesh.scale.setScalar(baseScale);
        poolItem.mat.opacity = 0.6;
        const delay = Math.random() * 0.3;
        particles.push({
            poolItem, type: 'smoke',
            vel: new THREE.Vector3((Math.random() - 0.5) * 3, 2 + Math.random() * 4, (Math.random() - 0.5) * 3),
            life: 1.2 + Math.random() * 1.0, age: -delay, baseScale,
            originX: pos.x, originY: pos.y, originZ: pos.z,
        });
    }

    // Debris
    for (let i = 0; i < config.debris; i++) {
        const poolItem = acquireFromPool(_debrisPool);
        if (!poolItem) continue;
        poolItem.mesh.position.copy(pos);
        poolItem.mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
        poolItem.mat.opacity = 0.9;
        particles.push({
            poolItem, type: 'debris',
            vel: new THREE.Vector3((Math.random() - 0.5) * 12, 3 + Math.random() * 8, (Math.random() - 0.5) * 12),
            life: 1.5 + Math.random() * 0.5, age: 0,
            spinX: Math.random() * 8, spinY: Math.random() * 8,
            originX: pos.x, originY: pos.y, originZ: pos.z,
        });
    }

    if (particles.length > 0) {
        explosions.push({ particles, age: 0, maxLife: 3.0 });
    }
}

// Update all active explosions — call each frame
export function updateExplosions(scene, explosions, dt) {
    for (let i = explosions.length - 1; i >= 0; i--) {
        const exp = explosions[i];
        exp.age += dt;

        for (let j = 0; j < exp.particles.length; j++) {
            const p = exp.particles[j];
            if (p.age < 0) { p.age += dt; p.poolItem.mesh.visible = false; continue; }
            p.poolItem.mesh.visible = true;
            p.age += dt;
            p.poolItem.mesh.position.addScaledVector(p.vel, dt);
            p.vel.y -= 5 * dt; // gravity

            const t = Math.min(1, p.age / p.life);

            if (p.type === 'fireball') {
                const growPhase = Math.min(1, p.age / 0.15);
                const shrinkPhase = Math.max(0, 1 - (p.age - 0.2) / (p.life - 0.2));
                const s = p.baseScale * growPhase * (0.3 + 0.7 * shrinkPhase);
                p.poolItem.mesh.scale.setScalar(s);
                p.poolItem.mat.opacity = shrinkPhase * 0.9;
                p.vel.y += 4 * dt; // buoyancy
            } else if (p.type === 'smoke') {
                const s = p.baseScale * (1 + t * 4);
                p.poolItem.mesh.scale.setScalar(s);
                p.poolItem.mat.opacity = Math.max(0, 0.6 * (1 - t));
                p.vel.y += 3 * dt; // buoyancy
            } else if (p.type === 'debris') {
                p.poolItem.mat.opacity = Math.max(0, 1 - t);
                p.poolItem.mesh.rotation.x += p.spinX * dt;
                p.poolItem.mesh.rotation.y += p.spinY * dt;
            }
        }

        if (exp.age >= exp.maxLife) {
            // Release all particles back to pool (no dispose — they're reused)
            for (let j = 0; j < exp.particles.length; j++) {
                releaseToPool(exp.particles[j].poolItem);
            }
            explosions.splice(i, 1);
        }
    }
}
