// Signal towers — propaganda broadcast towers that the player must shoot down

import * as THREE from 'three';
import { distance2D } from './utils.js';
import { spawnHitEffect, spawnDestroyExplosion, updateExplosions as updateExplosionsFn } from './explosion.js';

const TOWER_HP = 6;
const HIT_RANGE = 4;

// Shared geometries — created once, reused across all towers
const _postGeo = new THREE.CylinderGeometry(0.08, 0.12, 18, 6);
const _braceGeoCache = {};
const _spikeGeo = new THREE.CylinderGeometry(0.03, 0.03, 3, 4);
const _dishGeo = new THREE.ConeGeometry(1.2, 0.6, 8, 1, true);
const _lightGeo = new THREE.SphereGeometry(0.15, 6, 6);

// Shared turret geometries + materials
const _turretBaseGeo = new THREE.CylinderGeometry(0.8, 1.0, 0.6, 8);
const _turretBarrelGeo = new THREE.CylinderGeometry(0.08, 0.1, 1.5, 6);
const _turretLensGeo = new THREE.SphereGeometry(0.12, 6, 6);
const _turretBulletGeo = new THREE.SphereGeometry(0.1, 4, 4);
const _turretBulletMat = new THREE.MeshBasicMaterial({ color: 0xff3300 });

// Turret projectile pool — avoid scene.add/remove per shot
const TURRET_POOL_SIZE = 16;
const _turretPool = [];
let _turretPoolScene = null;

function ensureTurretPool(scene) {
    if (_turretPoolScene === scene) return;
    _turretPoolScene = scene;
    for (let i = 0; i < TURRET_POOL_SIZE; i++) {
        const mesh = new THREE.Mesh(_turretBulletGeo, _turretBulletMat);
        mesh.visible = false;
        scene.add(mesh);
        _turretPool.push({
            mesh,
            position: new THREE.Vector3(),
            velocity: new THREE.Vector3(),
            age: 0,
            active: false,
        });
    }
}

function acquireTurretBullet() {
    for (let i = 0; i < _turretPool.length; i++) {
        if (!_turretPool[i].active) return _turretPool[i];
    }
    return null;
}

// Reusable vectors for turretFire
const _turretOrigin = new THREE.Vector3();
const _turretDir = new THREE.Vector3();

// Reusable hit results array
const _towerHitResults = [];

function getBraceGeo(width) {
    const key = width.toFixed(2);
    if (!_braceGeoCache[key]) {
        _braceGeoCache[key] = new THREE.CylinderGeometry(0.04, 0.04, width * 1.2, 4);
    }
    return _braceGeoCache[key];
}

export class TowerManager {
    constructor(scene, config) {
        this.scene = scene;
        this.config = config;
        this.towers = [];
        this.totalDestroyed = 0;
        this.explosions = [];
        this.turrets = []; // enemy turrets at tower bases

        this.placeTowers();
    }

    placeTowers() {
        const count = this.config.towerCount;
        const baseRadius = 120;

        for (let i = 0; i < count; i++) {
            const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
            const radius = baseRadius + (i % 2) * 30;
            const x = Math.cos(angle) * radius;
            const z = Math.sin(angle) * radius;

            this.addTower(x, z, i);
        }
    }

    addTower(x, z, index) {
        const group = new THREE.Group();
        group.position.set(x, 0, z);

        const postMat = new THREE.MeshStandardMaterial({ color: 0x444444, metalness: 0.8, roughness: 0.3 });
        const braceMat = new THREE.MeshStandardMaterial({ color: 0x555555, metalness: 0.7, roughness: 0.4 });

        const towerHeight = 18;
        const baseWidth = 2.5;
        const topWidth = 0.8;

        // 4 corner posts
        for (let px = -1; px <= 1; px += 2) {
            for (let pz = -1; pz <= 1; pz += 2) {
                const post = new THREE.Mesh(_postGeo, postMat);
                post.position.set(
                    px * (baseWidth + topWidth) / 2 * 0.5,
                    towerHeight / 2,
                    pz * (baseWidth + topWidth) / 2 * 0.5
                );
                post.castShadow = true;
                group.add(post);
            }
        }

        // Cross-braces at 3 heights
        for (let h = 3; h <= 15; h += 6) {
            const braceWidth = baseWidth - (h / towerHeight) * (baseWidth - topWidth);
            for (let side = 0; side < 4; side++) {
                const brace = new THREE.Mesh(getBraceGeo(braceWidth), braceMat);
                brace.position.y = h;
                if (side < 2) {
                    brace.rotation.z = Math.PI / 2;
                    brace.position.x = 0;
                    brace.position.z = (side === 0 ? -1 : 1) * braceWidth * 0.5;
                } else {
                    brace.rotation.x = Math.PI / 2;
                    brace.rotation.z = Math.PI / 2;
                    brace.position.z = 0;
                    brace.position.x = (side === 2 ? -1 : 1) * braceWidth * 0.5;
                }
                group.add(brace);
            }
        }

        // Antenna dish at top
        const dishMat = new THREE.MeshStandardMaterial({
            color: 0x888888, metalness: 0.9, roughness: 0.2, side: THREE.DoubleSide
        });
        const dish = new THREE.Mesh(_dishGeo, dishMat);
        dish.position.y = towerHeight + 0.3;
        dish.rotation.x = Math.PI;
        group.add(dish);

        // Antenna spike
        const spike = new THREE.Mesh(_spikeGeo, postMat);
        spike.position.y = towerHeight + 2;
        group.add(spike);

        // Red blinking light
        const lightMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
        const lightMesh = new THREE.Mesh(_lightGeo, lightMat);
        lightMesh.position.y = towerHeight + 3.5;
        group.add(lightMesh);

        const pointLight = new THREE.PointLight(0xff0000, 2, 20);
        pointLight.position.y = towerHeight + 3.5;
        group.add(pointLight);

        // Ground broadcast ring
        const ringGeo = new THREE.RingGeometry(this.config.towerRadius - 1, this.config.towerRadius, 64);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0xff2200, side: THREE.DoubleSide, transparent: true, opacity: 0.15
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.05;
        group.add(ring);

        this.scene.add(group);

        // --- Turret at base ---
        const turret = this.addTurret(x, z, index);

        this.towers.push({
            group,
            x, z,
            index,
            destroyed: false,
            hp: TOWER_HP,
            maxHp: TOWER_HP,
            lightMesh,
            lightMat,
            pointLight,
            ring,
            ringMat,
            dishMat,
            postMat,
            braceMat,
            towerHeight,
            hitFlashTimer: 0,
            turret,
        });
    }

    // --- Turret system ---
    addTurret(x, z, index) {
        const turretGroup = new THREE.Group();
        turretGroup.position.set(x, 0, z);

        // Base — low armored box
        const baseMat = new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.9, roughness: 0.2 });
        const base = new THREE.Mesh(_turretBaseGeo, baseMat);
        base.position.y = 0.3;
        turretGroup.add(base);

        // Barrel pivot (rotates to track player)
        const barrelPivot = new THREE.Group();
        barrelPivot.position.y = 0.6;
        turretGroup.add(barrelPivot);

        // Barrel
        const barrelMat = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.9, roughness: 0.1 });
        const barrel = new THREE.Mesh(_turretBarrelGeo, barrelMat);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.z = 0.75;
        barrelPivot.add(barrel);

        // Red lens on top
        const lensMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
        const lens = new THREE.Mesh(_turretLensGeo, lensMat);
        lens.position.y = 0.15;
        barrelPivot.add(lens);

        this.scene.add(turretGroup);

        const turret = {
            group: turretGroup,
            barrelPivot,
            lensMat,
            x, z,
            fireTimer: 1 + Math.random() * 2, // stagger initial fire
            fireCooldown: 3.5, // seconds between shots (must be > 2s stun duration)
            range: 35,
            active: true,
            projectiles: [],
        };
        this.turrets.push(turret);
        return turret;
    }

    update(dt, dronePosition) {
        const time = Date.now() * 0.001;

        for (const tower of this.towers) {
            if (tower.destroyed) continue;

            // Blink the red light
            const blink = Math.sin(time * 3 + tower.index) > 0 ? 1 : 0;
            tower.pointLight.intensity = blink * 2;
            tower.lightMat.opacity = blink;

            // Pulse the broadcast ring
            tower.ringMat.opacity = 0.08 + Math.sin(time * 1.5 + tower.index) * 0.07;

            // Hit flash decay
            if (tower.hitFlashTimer > 0) {
                tower.hitFlashTimer -= dt;
                const flash = Math.max(0, tower.hitFlashTimer / 0.15);
                tower.postMat.color.setRGB(0.27 + flash * 0.73, 0.27 + flash * 0.73, 0.27 + flash * 0.73);
                tower.postMat.emissive.setRGB(flash * 0.5, flash * 0.2, 0);
                tower.group.position.x = tower.x + (Math.random() - 0.5) * flash * 0.4;
                tower.group.position.z = tower.z + (Math.random() - 0.5) * flash * 0.4;
            } else {
                tower.postMat.emissive.setRGB(0, 0, 0);
                tower.group.position.x = tower.x;
                tower.group.position.z = tower.z;
            }
        }

        // Update turrets
        this.updateTurrets(dt, dronePosition);

        // Update explosions
        this.updateExplosions(dt);
    }

    updateTurrets(dt, dronePosition) {
        this.turretHitPlayer = false; // reset each frame

        for (const turret of this.turrets) {
            if (!turret.active) continue;

            // Track player — rotate barrel toward drone
            const dx = dronePosition.x - turret.x;
            const dz = dronePosition.z - turret.z;
            const angle = Math.atan2(dx, dz);
            turret.barrelPivot.rotation.y = angle;

            const dist = Math.sqrt(dx * dx + dz * dz);

            // Fire if in range
            turret.fireTimer -= dt;
            if (dist < turret.range && turret.fireTimer <= 0) {
                turret.fireTimer = turret.fireCooldown;
                this.turretFire(turret, dronePosition);
                turret.lensMat.color.setHex(0xffff00);
                setTimeout(() => { if (turret.active) turret.lensMat.color.setHex(0xff0000); }, 100);
            }

            // Update turret projectiles (pooled — toggle visibility, no scene.add/remove)
            for (let i = turret.projectiles.length - 1; i >= 0; i--) {
                const p = turret.projectiles[i];
                p.age += dt;
                if (p.age > 2.0) {
                    p.active = false;
                    p.mesh.visible = false;
                    turret.projectiles.splice(i, 1);
                    continue;
                }
                p.position.addScaledVector(p.velocity, dt);
                p.mesh.position.copy(p.position);

                // Check if hit drone
                const hitDist = p.position.distanceTo(dronePosition);
                if (hitDist < 1.5) {
                    this.turretHitPlayer = true;
                    p.active = false;
                    p.mesh.visible = false;
                    turret.projectiles.splice(i, 1);
                }
            }
        }
    }

    turretFire(turret, dronePosition) {
        ensureTurretPool(this.scene);
        const bullet = acquireTurretBullet();
        if (!bullet) return; // pool exhausted

        _turretOrigin.set(turret.x, 1.0, turret.z);
        _turretDir.subVectors(dronePosition, _turretOrigin).normalize();
        // Add slight inaccuracy so player can dodge
        _turretDir.x += (Math.random() - 0.5) * 0.15;
        _turretDir.y += (Math.random() - 0.5) * 0.1;
        _turretDir.z += (Math.random() - 0.5) * 0.15;
        _turretDir.normalize();

        bullet.position.copy(_turretOrigin);
        bullet.velocity.copy(_turretDir).multiplyScalar(30);
        bullet.mesh.position.copy(_turretOrigin);
        bullet.mesh.visible = true;
        bullet.age = 0;
        bullet.active = true;

        turret.projectiles.push(bullet);
    }

    // Check if any turret projectile hit the drone this frame
    checkTurretHits() {
        return this.turretHitPlayer;
    }

    spawnHitSmoke(projectilePos) {
        spawnHitEffect(this.scene, projectilePos, this.explosions);
    }

    // Reusable vector for destroy position
    _destroyPos = new THREE.Vector3();

    spawnDestroySmoke(tower) {
        this._destroyPos.set(tower.x, tower.towerHeight / 2, tower.z);
        spawnDestroyExplosion(this.scene, this._destroyPos, this.explosions, 'large');
    }

    updateExplosions(dt) {
        updateExplosionsFn(this.scene, this.explosions, dt);
    }

    checkHits(projectileSlots) {
        const results = _towerHitResults;
        results.length = 0;

        for (let pi = 0; pi < projectileSlots.length; pi++) {
            const proj = projectileSlots[pi];
            if (!proj.active) continue;

            for (const tower of this.towers) {
                if (tower.destroyed) continue;

                const distXZ = distance2D(proj.position.x, proj.position.z, tower.x, tower.z);
                const inHeight = proj.position.y > 0 && proj.position.y < tower.towerHeight + 4;

                if (distXZ < HIT_RANGE && inHeight) {
                    tower.hp--;
                    tower.hitFlashTimer = 0.15;

                    // Small dark smoke puff on hit
                    this.spawnHitSmoke(proj.position);

                    if (tower.hp <= 0) {
                        this.destroyTower(tower);
                        results.push({ tower, destroyed: true, projectileSlot: proj });
                    } else {
                        results.push({ tower, destroyed: false, projectileSlot: proj });
                    }
                    break;
                }
            }
        }

        return results;
    }

    destroyTower(tower) {
        tower.destroyed = true;
        this.totalDestroyed++;

        // Dark smoke plume
        this.spawnDestroySmoke(tower);

        // Hide the tower mesh after a short delay (let smoke build first)
        setTimeout(() => {
            tower.group.visible = false;
        }, 300);

        // Kill turret
        if (tower.turret) {
            tower.turret.active = false;
            // Release pooled turret projectiles
            for (const p of tower.turret.projectiles) {
                p.active = false;
                p.mesh.visible = false;
            }
            tower.turret.projectiles = [];
            tower.turret.group.visible = false;
        }

        // Kill the red light
        tower.pointLight.intensity = 0;

        // Broadcast ring turns green
        tower.ringMat.color.setHex(0x00ff44);
        tower.ringMat.opacity = 0.2;
    }

    getTowerPositions() {
        return this.towers.map(t => ({
            x: t.x, z: t.z,
            destroyed: t.destroyed,
            hp: t.hp,
            maxHp: t.maxHp,
        }));
    }

    getLiberatedZones() {
        return this.towers
            .filter(t => t.destroyed)
            .map(t => ({ x: t.x, z: t.z, radius: this.config.towerRadius }));
    }

    isAllDestroyed() {
        return this.totalDestroyed >= this.config.towerCount;
    }

    dispose() {
        for (const tower of this.towers) {
            this.scene.remove(tower.group);
        }
        for (const turret of this.turrets) {
            this.scene.remove(turret.group);
            for (const p of turret.projectiles) {
                p.active = false;
                p.mesh.visible = false;
            }
        }
        // Release pooled explosion particles
        for (const exp of this.explosions) {
            for (const p of exp.particles) {
                p.poolItem.inUse = false;
                p.poolItem.mesh.visible = false;
            }
        }
        this.towers = [];
        this.turrets = [];
        this.explosions = [];
    }
}
