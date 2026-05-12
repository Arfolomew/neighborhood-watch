// Surveillance target system — infinite spawning, timer-based, escalating difficulty
// Targets: Surveillance Van, Satellite Tower, Comms Building, Camera Cluster,
//          Billboard, Surveillance Drone, Loudspeaker

import * as THREE from 'three';
import { distance2D } from './utils.js';
import { spawnHitEffect, spawnDestroyExplosion, updateExplosions as updateExplosionsFn } from './explosion.js';

// Flat-shaded material helper
function mat(color, opts = {}) {
    return new THREE.MeshStandardMaterial({
        color, flatShading: true, roughness: opts.roughness ?? 0.7, metalness: opts.metalness ?? 0.2, ...opts
    });
}
function glow(color, opacity = 0.5) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity });
}

const CHUNK_SIZE = 45;
const STREET_WIDTH = 6;
const VAN_SPEED = 8; // units/sec — cruising speed on streets

// Target definitions
const TARGET_DEFS = {
    van:        { hp: 3, points: 200, timeBonus: 8,  label: 'SURVEILLANCE VAN',   weight: 15, ground: true },
    tower:      { hp: 4, points: 300, timeBonus: 10, label: 'SATELLITE TOWER',     weight: 15, ground: false },
    building:   { hp: 5, points: 400, timeBonus: 12, label: 'COMMS BUILDING',      weight: 10, ground: false },
    cameras:    { hp: 2, points: 150, timeBonus: 5,  label: 'CAMERA CLUSTER',      weight: 20, ground: false },
    billboard:  { hp: 2, points: 150, timeBonus: 6,  label: 'BILLBOARD',           weight: 15, ground: false },
    spydrone:   { hp: 1, points: 175, timeBonus: 5,  label: 'SPY DRONE',           weight: 15, ground: false },
    speaker:    { hp: 1, points: 100, timeBonus: 4,  label: 'LOUDSPEAKER',         weight: 10, ground: false },
};

const TOTAL_WEIGHT = Object.values(TARGET_DEFS).reduce((s, d) => s + d.weight, 0);

// Beam geometry + material (shared)
const beamGeo = new THREE.CylinderGeometry(0.15, 0.4, 40, 6, 1, true);
const beamMat = new THREE.MeshBasicMaterial({ color: 0xFFDD00, transparent: true, opacity: 0.15, side: THREE.DoubleSide });

// Billboard texture
const textureLoader = new THREE.TextureLoader();
let billboardTex = null;
function getBillboardTex() {
    if (!billboardTex) {
        billboardTex = textureLoader.load('sprites/billboard_see_something.png');
        billboardTex.colorSpace = THREE.SRGBColorSpace;
    }
    return billboardTex;
}

export class ZoneManager {
    constructor(scene, config) {
        this.scene = scene;
        this.config = config;
        this.targets = [];
        this.explosions = [];
        this.totalTargets = 0;
        this.totalDestroyed = 0;
        this.wave = 0;
        this.spawnTimer = 0;
        this.spawnInterval = 8;
        this.maxActive = 6;
        this.difficultyScale = 1;
        this.turretHitPlayer = false;

        // Initial spawn
        this.spawnWave(5);
    }

    pickType() {
        let r = Math.random() * TOTAL_WEIGHT;
        for (const [type, def] of Object.entries(TARGET_DEFS)) {
            r -= def.weight;
            if (r <= 0) return type;
        }
        return 'cameras';
    }

    // Find a valid spawn position within compound walls
    findSpawnPos(isGround) {
        const COMPOUND_BOUND = 170; // stay 10 units inside walls (walls at ±180)
        const SAFE_MIN = 22; // minimum local coord to avoid roads + houses
        const SAFE_MAX = CHUNK_SIZE - 3;

        for (let attempt = 0; attempt < 50; attempt++) {
            // Random position within compound bounds
            const x = (Math.random() * 2 - 1) * COMPOUND_BOUND;
            const z = (Math.random() * 2 - 1) * COMPOUND_BOUND;

            // Get position within chunk
            const localX = ((x % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
            const localZ = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;

            // Must be in the safe interior zone (away from roads, sidewalks, and houses)
            if (localX < SAFE_MIN || localX > SAFE_MAX) continue;
            if (localZ < SAFE_MIN || localZ > SAFE_MAX) continue;

            // Check distance from existing targets (min 15 units apart)
            const tooClose = this.targets.some(t => !t.destroyed && distance2D(x, z, t.x, t.z) < 15);
            if (tooClose) continue;

            return { x, z };
        }
        // Fallback — snap to a safe chunk center within bounds
        const x = (Math.random() * 2 - 1) * 80;
        const z = (Math.random() * 2 - 1) * 80;
        const cx = Math.floor(x / CHUNK_SIZE) * CHUNK_SIZE + CHUNK_SIZE * 0.7;
        const cz = Math.floor(z / CHUNK_SIZE) * CHUNK_SIZE + CHUNK_SIZE * 0.7;
        return { x: cx, z: cz };
    }

    spawnWave(count) {
        this.wave++;
        for (let i = 0; i < count; i++) {
            if (this.activeCount() >= this.maxActive) break;
            const type = this.pickType();
            const def = TARGET_DEFS[type];
            const pos = this.findSpawnPos(def.ground);
            this.addTarget(type, pos.x, pos.z);
        }
        this.difficultyScale = 1 + (this.wave - 1) * 0.15;
        this.maxActive = Math.min(12, 6 + Math.floor(this.wave / 2));
        this.spawnInterval = Math.max(4, 8 - this.wave * 0.5);
    }

    activeCount() {
        let count = 0;
        for (let i = 0; i < this.targets.length; i++) {
            if (!this.targets[i].destroyed) count++;
        }
        return count;
    }

    addTarget(type, x, z) {
        const def = TARGET_DEFS[type];
        const group = new THREE.Group();
        group.position.set(x, 0, z);

        let hitHeight = 5;

        switch (type) {
            case 'van': hitHeight = this.buildVan(group); break;
            case 'tower': hitHeight = this.buildTower(group); break;
            case 'building': hitHeight = this.buildBuilding(group); break;
            case 'cameras': hitHeight = this.buildCameras(group); break;
            case 'billboard': hitHeight = this.buildBillboard(group); break;
            case 'spydrone': hitHeight = this.buildSpyDrone(group); break;
            case 'speaker': hitHeight = this.buildSpeaker(group); break;
        }

        // Yellow beam of light shooting into the sky (shared material)
        const beam = new THREE.Mesh(beamGeo, beamMat);
        beam.position.y = 20;
        group.add(beam);

        this.scene.add(group);

        const scaledHp = Math.ceil(def.hp * this.difficultyScale);

        const target = {
            type, group, x, z,
            hp: scaledHp, maxHp: scaledHp,
            points: def.points, timeBonus: def.timeBonus, label: def.label,
            hitHeight, destroyed: false,
            hitFlashTimer: 0,
            beam,
        };

        // Van patrol — snap to nearest street and drive along it
        if (type === 'van') {
            this.initVanPatrol(target);
        }

        this.targets.push(target);
        this.totalTargets++;
        return target;
    }

    // --- Target Builders (return hitHeight) ---

    buildVan(group) {
        // Large surveillance van with dish antenna on top
        const bodyMat = mat(0x2A2A2A, { roughness: 0.5 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.2, 5.5), bodyMat);
        body.position.y = 1.4;
        body.castShadow = true;
        group.add(body);
        group.userData.flashMat = bodyMat;

        // Windshield
        const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.0, 0.1), mat(0x334455, { roughness: 0.1 }));
        windshield.position.set(0, 1.8, -2.8);
        group.add(windshield);

        // Satellite dish on roof
        const dishMat = mat(0xCCCCCC, { metalness: 0.7, roughness: 0.2, side: THREE.DoubleSide });
        const dish = new THREE.Mesh(new THREE.ConeGeometry(1.0, 0.5, 8, 1, true), dishMat);
        dish.position.set(0.3, 3.2, 0.5);
        dish.rotation.x = Math.PI;
        group.add(dish);

        // Dish arm
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 4), mat(0x888888, { metalness: 0.6 }));
        arm.position.set(0.3, 2.9, 0.5);
        group.add(arm);

        // Antenna array on roof
        for (let i = 0; i < 3; i++) {
            const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8 + i * 0.3, 4), mat(0x666666, { metalness: 0.5 }));
            ant.position.set(-0.8 + i * 0.4, 2.9 + (0.8 + i * 0.3) / 2, -1.5);
            group.add(ant);
        }

        // Side panel — dark tinted (hiding equipment)
        const panelMat = mat(0x1A1A1A, { roughness: 0.3 });
        for (const side of [-1, 1]) {
            const panel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.2, 3.0), panelMat);
            panel.position.set(side * 1.43, 1.4, 0);
            group.add(panel);
        }

        // Red recording LED
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), glow(0xFF0000, 0.9));
        led.position.set(0, 2.55, -2.75);
        group.add(led);
        group.userData.led = led;

        // Wheels
        const wheelMat = mat(0x222222, { roughness: 0.5 });
        for (const wx of [-1.2, 1.2]) {
            for (const wz of [-1.8, 1.8]) {
                const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.25, 8), wheelMat);
                wheel.position.set(wx, 0.35, wz);
                wheel.rotation.z = Math.PI / 2;
                group.add(wheel);
            }
        }

        return 5;
    }

    buildTower(group) {
        const postMat = mat(0x555555, { metalness: 0.7, roughness: 0.3 });
        const towerHeight = 18;

        // 4 corner posts (tapered)
        for (let px = -1; px <= 1; px += 2) {
            for (let pz = -1; pz <= 1; pz += 2) {
                const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, towerHeight, 6), postMat);
                post.position.set(px * 1.3, towerHeight / 2, pz * 1.3);
                post.castShadow = true;
                group.add(post);
            }
        }

        // Cross braces
        const braceMat = mat(0x666666, { metalness: 0.6 });
        for (let h = 3; h <= 15; h += 4) {
            for (let side = 0; side < 4; side++) {
                const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.8, 4), braceMat);
                brace.position.y = h;
                if (side < 2) { brace.rotation.z = Math.PI / 2; brace.position.z = (side === 0 ? -1 : 1) * 1.3; }
                else { brace.rotation.x = Math.PI / 2; brace.position.x = (side === 2 ? -1 : 1) * 1.3; }
                group.add(brace);
            }
        }

        // Multiple dishes at different heights
        const dishMat = mat(0x999999, { metalness: 0.8, roughness: 0.2, side: THREE.DoubleSide });
        for (const h of [10, 14, towerHeight]) {
            const dish = new THREE.Mesh(new THREE.ConeGeometry(0.8 + (h === towerHeight ? 0.4 : 0), 0.4, 8, 1, true), dishMat);
            dish.position.set(Math.random() > 0.5 ? 1.5 : -1.5, h, 0);
            dish.rotation.x = Math.PI;
            dish.rotation.z = (Math.random() - 0.5) * 0.5;
            group.add(dish);
        }

        // Spike
        const spike = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3, 4), postMat);
        spike.position.y = towerHeight + 2;
        group.add(spike);

        // Blinking red light
        const topLight = new THREE.Mesh(new THREE.SphereGeometry(0.15, 6, 6), glow(0xFF0000));
        topLight.position.y = towerHeight + 3.5;
        group.add(topLight);
        group.userData.topLight = topLight;

        const pointLight = new THREE.PointLight(0xFF0000, 2, 15);
        pointLight.position.y = towerHeight + 3.5;
        group.add(pointLight);
        group.userData.pointLight = pointLight;

        group.userData.flashMat = postMat;
        return 22;
    }

    buildBuilding(group) {
        // Comms/surveillance building
        const wallMat = mat(0x3A3A4A, { roughness: 0.8 });
        const building = new THREE.Mesh(new THREE.BoxGeometry(9, 5, 7), wallMat);
        building.position.y = 2.5;
        building.castShadow = true;
        group.add(building);
        group.userData.flashMat = wallMat;

        // Roof
        const roofMat = mat(0x2A2A35, { roughness: 0.7 });
        const roof = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.4, 7.5), roofMat);
        roof.position.y = 5.2;
        roof.castShadow = true;
        group.add(roof);

        // Multiple satellite dishes on roof
        const dishMat = mat(0x999999, { metalness: 0.8, roughness: 0.2, side: THREE.DoubleSide });
        const dishPositions = [[-2.5, 0], [2.5, 0], [0, 2]];
        for (const [dx, dz] of dishPositions) {
            const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 4), mat(0x666666, { metalness: 0.5 }));
            arm.position.set(dx, 6.0, dz);
            group.add(arm);
            const dish = new THREE.Mesh(new THREE.ConeGeometry(0.9, 0.4, 8, 1, true), dishMat);
            dish.position.set(dx, 6.8, dz);
            dish.rotation.x = Math.PI;
            group.add(dish);
        }

        // Antenna tower on top
        const antennaMat = mat(0x666666, { metalness: 0.7, roughness: 0.3 });
        const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 8, 6), antennaMat);
        antenna.position.y = 9.4;
        antenna.castShadow = true;
        group.add(antenna);

        // Red recording light
        const airLight = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 6), glow(0xFF0000, 0.9));
        airLight.position.set(0, 13.5, 0);
        group.add(airLight);
        group.userData.topLight = airLight;

        // Door
        const door = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.1), mat(0x222222));
        door.position.set(0, 1.1, 3.55);
        group.add(door);

        // Windows — dark tinted (monitoring screens inside)
        const winMat = mat(0x223344, { emissive: 0x112233, emissiveIntensity: 0.4, roughness: 0.1 });
        for (const wx of [-3, -1.5, 1.5, 3]) {
            const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.1), winMat);
            win.position.set(wx, 3.5, 3.55);
            group.add(win);
        }

        // "RESTRICTED" stripe on wall
        const stripeMat = mat(0xCC0000, { roughness: 0.5 });
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(9.1, 0.3, 0.05), stripeMat);
        stripe.position.set(0, 0.5, 3.55);
        group.add(stripe);

        return 14;
    }

    buildCameras(group) {
        // Tall pole with cluster of surveillance cameras
        const poleMat = mat(0x444444, { metalness: 0.8, roughness: 0.2 });
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 7, 6), poleMat);
        pole.position.y = 3.5;
        pole.castShadow = true;
        group.add(pole);
        group.userData.flashMat = poleMat;

        // Camera cluster at top — 4 cameras pointing in cardinal directions
        const camMat = mat(0x222222, { metalness: 0.9, roughness: 0.1 });
        const count = 4;
        for (let i = 0; i < count; i++) {
            const angle = (i / count) * Math.PI * 2;

            // Arm
            const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.5, 4), poleMat);
            arm.position.set(Math.cos(angle) * 0.6, 7.2, Math.sin(angle) * 0.6);
            arm.rotation.z = -Math.PI / 3 * Math.cos(angle);
            arm.rotation.x = Math.PI / 3 * Math.sin(angle);
            group.add(arm);

            // Camera body
            const cam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.5), camMat);
            cam.position.set(Math.cos(angle) * 1.3, 7.5, Math.sin(angle) * 1.3);
            cam.rotation.y = angle;
            group.add(cam);

            // Red LED
            const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 4, 4), glow(0xFF0000, 0.9));
            led.position.set(Math.cos(angle) * 1.55, 7.6, Math.sin(angle) * 1.55);
            group.add(led);
        }

        // Base housing
        const baseMat = mat(0x333333, { metalness: 0.6 });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 0.4, 8), baseMat);
        base.position.y = 0.2;
        group.add(base);

        return 8;
    }

    buildBillboard(group) {
        // Two posts
        const postMat = mat(0x555555, { metalness: 0.6, roughness: 0.3 });
        for (const px of [-2.5, 2.5]) {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 8, 6), postMat);
            post.position.set(px, 4, 0);
            post.castShadow = true;
            group.add(post);
        }

        // Billboard face with texture
        const boardMat = new THREE.MeshStandardMaterial({
            map: getBillboardTex(),
            flatShading: true,
            roughness: 0.8,
        });
        const board = new THREE.Mesh(new THREE.BoxGeometry(6, 4, 0.2), boardMat);
        board.position.y = 9;
        board.castShadow = true;
        group.add(board);
        group.userData.flashMat = boardMat;

        // Back face (plain)
        const backMat = mat(0x555555, { roughness: 0.8 });
        const back = new THREE.Mesh(new THREE.BoxGeometry(6, 4, 0.1), backMat);
        back.position.set(0, 9, -0.15);
        group.add(back);

        // Frame
        const frameMat = mat(0x444444, { metalness: 0.7 });
        const frame = new THREE.Mesh(new THREE.BoxGeometry(6.3, 3.3, 0.1), frameMat);
        frame.position.set(0, 9, -0.1);
        group.add(frame);

        // Spotlights on top
        const spotGeo = new THREE.BoxGeometry(1.0, 0.3, 0.4);
        for (const sx of [-1.5, 1.5]) {
            const spot = new THREE.Mesh(spotGeo, mat(0x333333, { metalness: 0.8 }));
            spot.position.set(sx, 10.7, 0.3);
            group.add(spot);
        }

        return 11;
    }

    buildSpyDrone(group) {
        // Small surveillance drone — hovers at altitude, flies in a circle
        // Body
        const bodyMat = mat(0x333333, { metalness: 0.6, roughness: 0.3 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.25, 0.8), bodyMat);
        body.position.y = 8;
        group.add(body);
        group.userData.flashMat = bodyMat;

        // 4 arms + rotors
        const armMat = mat(0x444444, { metalness: 0.5 });
        const rotorMat = mat(0x666666, { metalness: 0.4, side: THREE.DoubleSide });
        for (let i = 0; i < 4; i++) {
            const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
            const ax = Math.cos(angle) * 0.7;
            const az = Math.sin(angle) * 0.7;
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.7), armMat);
            arm.position.set(ax * 0.5, 8, az * 0.5);
            arm.rotation.y = -angle;
            group.add(arm);
            const rotor = new THREE.Mesh(new THREE.CircleGeometry(0.35, 8), rotorMat);
            rotor.position.set(ax, 8.15, az);
            rotor.rotation.x = -Math.PI / 2;
            group.add(rotor);
        }

        // Camera lens underneath
        const lensMat = glow(0xFF0000, 0.8);
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), lensMat);
        lens.position.set(0, 7.85, 0);
        group.add(lens);
        group.userData.lens = lens;

        // Blinking LED
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.05, 4, 4), glow(0x00FF00, 0.9));
        led.position.set(0.3, 8.15, 0);
        group.add(led);
        group.userData.led = led;

        // Store orbit data
        group.userData.orbitAngle = Math.random() * Math.PI * 2;
        group.userData.orbitRadius = 5 + Math.random() * 8;
        group.userData.orbitSpeed = 0.4 + Math.random() * 0.3;
        group.userData.baseX = 0;
        group.userData.baseZ = 0;

        return 12; // high hit zone since it flies
    }

    buildSpeaker(group) {
        // Pole-mounted loudspeaker
        const poleMat = mat(0x555555, { metalness: 0.7, roughness: 0.3 });
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 5, 6), poleMat);
        pole.position.y = 2.5;
        pole.castShadow = true;
        group.add(pole);
        group.userData.flashMat = poleMat;

        // Speaker horn
        const coneMat = mat(0x777777, { metalness: 0.5 });
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.0, 6, 1, true), coneMat);
        cone.position.y = 5.2;
        cone.rotation.x = Math.PI / 2;
        cone.rotation.z = Math.random() * Math.PI * 2;
        group.add(cone);

        // Sound wave rings
        const ringMat = glow(0xFF4400, 0.12);
        for (let i = 0; i < 2; i++) {
            const ring = new THREE.Mesh(new THREE.RingGeometry(0.8 + i * 0.6, 1.0 + i * 0.6, 12), ringMat);
            ring.position.y = 5.2;
            ring.rotation.x = -Math.PI / 2;
            group.add(ring);
        }

        return 6;
    }

    // --- Van Patrol System ---
    // Road centers are at n*CHUNK_SIZE. Parked cars sit at n*CHUNK_SIZE + 1.5 (curb lane).
    // Van drives on the opposite lane at n*CHUNK_SIZE - 1.5 to avoid parked cars.
    initVanPatrol(target) {
        const nearestNS = Math.round(target.x / CHUNK_SIZE) * CHUNK_SIZE;
        const nearestEW = Math.round(target.z / CHUNK_SIZE) * CHUNK_SIZE;
        const distNS = Math.abs(target.x - nearestNS);
        const distEW = Math.abs(target.z - nearestEW);

        // Pick whichever street is closer; 'ns' = driving along Z, 'ew' = driving along X
        let dir, streetPos;
        if (distNS < distEW) {
            dir = 'ns';
            streetPos = nearestNS - 1.5; // drive lane (opposite side from parked cars)
            target.x = streetPos;
        } else {
            dir = 'ew';
            streetPos = nearestEW - 1.5;
            target.z = streetPos;
        }

        target.group.position.set(target.x, 0, target.z);

        // Pick random drive direction (+1 or -1)
        const sign = Math.random() > 0.5 ? 1 : -1;

        target.van = {
            dir,             // 'ns' or 'ew'
            streetPos,       // fixed axis coordinate (drive lane)
            sign,            // +1 or -1 along moving axis
            speed: VAN_SPEED * (0.8 + Math.random() * 0.4), // slight variation
            turnCooldown: 0, // prevent instant re-turns
        };

        // Set initial facing
        if (dir === 'ns') {
            target.group.rotation.y = sign > 0 ? 0 : Math.PI;
        } else {
            target.group.rotation.y = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
        }
    }

    updateVan(target, dt) {
        const v = target.van;
        const moveAmount = v.speed * dt;
        const BOUND = 170; // compound inner bound

        v.turnCooldown = Math.max(0, v.turnCooldown - dt);

        if (v.dir === 'ns') {
            // Driving along Z axis, fixed X
            target.z += v.sign * moveAmount;
            target.x = v.streetPos;

            // Check for intersection — snap to grid
            const nearestIntersection = Math.round(target.z / CHUNK_SIZE) * CHUNK_SIZE;
            const distToIntersection = Math.abs(target.z - nearestIntersection);

            // At an intersection, chance to turn onto EW road
            if (distToIntersection < 1.0 && v.turnCooldown <= 0 && Math.random() < 0.4) {
                v.dir = 'ew';
                v.streetPos = nearestIntersection - 1.5; // drive lane
                target.z = v.streetPos;
                v.sign = Math.random() > 0.5 ? 1 : -1;
                v.turnCooldown = 2.0;
                target.group.rotation.y = v.sign > 0 ? -Math.PI / 2 : Math.PI / 2;
            }

            // U-turn at compound walls
            if (target.z > BOUND || target.z < -BOUND) {
                v.sign *= -1;
                target.z = Math.max(-BOUND, Math.min(BOUND, target.z));
                target.group.rotation.y = v.sign > 0 ? 0 : Math.PI;
                v.turnCooldown = 2.0;
            }
        } else {
            // Driving along X axis, fixed Z
            target.x += v.sign * moveAmount;
            target.z = v.streetPos;

            const nearestIntersection = Math.round(target.x / CHUNK_SIZE) * CHUNK_SIZE;
            const distToIntersection = Math.abs(target.x - nearestIntersection);

            // At an intersection, chance to turn onto NS road
            if (distToIntersection < 1.0 && v.turnCooldown <= 0 && Math.random() < 0.4) {
                v.dir = 'ns';
                v.streetPos = nearestIntersection - 1.5; // drive lane
                target.x = v.streetPos;
                v.sign = Math.random() > 0.5 ? 1 : -1;
                v.turnCooldown = 2.0;
                target.group.rotation.y = v.sign > 0 ? 0 : Math.PI;
            }

            if (target.x > BOUND || target.x < -BOUND) {
                v.sign *= -1;
                target.x = Math.max(-BOUND, Math.min(BOUND, target.x));
                target.group.rotation.y = v.sign > 0 ? -Math.PI / 2 : Math.PI / 2;
                v.turnCooldown = 2.0;
            }
        }

        // Update group position
        target.group.position.x = target.x;
        target.group.position.z = target.z;
    }

    // --- Update Loop ---
    update(dt, dronePosition) {
        const time = Date.now() * 0.001;
        this.turretHitPlayer = false;
        this._beamPulsed = false;

        // Spawn timer
        this.spawnTimer += dt;
        if (this.spawnTimer >= this.spawnInterval && this.activeCount() < this.maxActive) {
            this.spawnTimer = 0;
            const count = Math.min(3, this.maxActive - this.activeCount());
            this.spawnWave(count);
        }

        // Animate targets
        for (const target of this.targets) {
            if (target.destroyed) continue;

            // Hit flash (shake around current position, not base position for moving targets)
            if (target.hitFlashTimer > 0) {
                target.hitFlashTimer -= dt;
                const flash = Math.max(0, target.hitFlashTimer / 0.12);
                const flashMat = target.group.userData.flashMat;
                if (flashMat) flashMat.emissive.setRGB(flash * 0.6, flash * 0.3, 0);
                // For stationary targets, shake around base pos; for moving, the update loop handles position
                if (target.type !== 'van' && target.type !== 'spydrone') {
                    target.group.position.x = target.x + (Math.random() - 0.5) * flash * 0.3;
                    target.group.position.z = target.z + (Math.random() - 0.5) * flash * 0.3;
                } else {
                    // Shake offset on top of current position
                    target.group.position.x += (Math.random() - 0.5) * flash * 0.3;
                    target.group.position.z += (Math.random() - 0.5) * flash * 0.3;
                }
            } else {
                const flashMat = target.group.userData.flashMat;
                if (flashMat && flashMat.emissive) flashMat.emissive.setRGB(0, 0, 0);
                if (target.type !== 'van' && target.type !== 'spydrone') {
                    target.group.position.x = target.x;
                    target.group.position.z = target.z;
                }
            }

            // Beam pulse (shared material — global pulse is fine)
            if (target.beam && !this._beamPulsed) {
                beamMat.opacity = 0.1 + Math.sin(time * 2) * 0.05;
                this._beamPulsed = true;
            }

            // Type-specific animation
            switch (target.type) {
                case 'van':
                    // Drive along streets
                    if (target.van) {
                        this.updateVan(target, dt);
                    }
                    // Blink recording LED
                    if (target.group.userData.led) {
                        target.group.userData.led.material.opacity = Math.sin(time * 5) > 0 ? 0.9 : 0.1;
                    }
                    break;
                case 'tower':
                case 'building':
                    if (target.group.userData.topLight) {
                        const blink = Math.sin(time * 2.5 + target.z) > 0 ? 1 : 0;
                        target.group.userData.topLight.material.opacity = blink;
                        if (target.group.userData.pointLight) target.group.userData.pointLight.intensity = blink * 2;
                    }
                    break;
                case 'spydrone':
                    // Orbit in a circle
                    const ud = target.group.userData;
                    ud.orbitAngle += ud.orbitSpeed * dt;
                    const ox = ud.baseX + Math.cos(ud.orbitAngle) * ud.orbitRadius;
                    const oz = ud.baseZ + Math.sin(ud.orbitAngle) * ud.orbitRadius;
                    target.group.position.x = target.x + ox;
                    target.group.position.z = target.z + oz;
                    // Blink LED
                    if (ud.led) ud.led.material.opacity = Math.sin(time * 6) > 0.3 ? 0.9 : 0.2;
                    if (ud.lens) ud.lens.material.opacity = 0.5 + Math.sin(time * 3) * 0.3;
                    break;
            }
        }

        this.updateExplosions(dt);
    }

    checkTurretHits() { return this.turretHitPlayer; }

    // --- Hit Detection ---
    // Reusable results array
    _hitResults = [];

    checkHits(projectileSlots) {
        const results = this._hitResults;
        results.length = 0;

        for (let pi = 0; pi < projectileSlots.length; pi++) {
            const proj = projectileSlots[pi];
            if (!proj.active) continue; // already consumed by enemy hit

            for (let ti = 0; ti < this.targets.length; ti++) {
                const target = this.targets[ti];
                if (target.destroyed) continue;

                // For moving targets (spy drones, vans), use actual position
                let tx = target.x, tz = target.z;
                if (target.type === 'spydrone' || target.type === 'van') {
                    tx = target.group.position.x;
                    tz = target.group.position.z;
                }

                const distXZ = distance2D(proj.position.x, proj.position.z, tx, tz);
                const hitRadius = target.type === 'building' ? 6 : target.type === 'van' ? 3.5 : target.type === 'billboard' ? 4 : 3;
                const inHeight = proj.position.y > 0 && proj.position.y < target.hitHeight;

                if (distXZ < hitRadius && inHeight) {
                    target.hp--;
                    target.hitFlashTimer = 0.12;
                    this.spawnHitSmoke(proj.position);

                    if (target.hp <= 0) {
                        this.destroyTarget(target);
                        results.push({ target, destroyed: true, projectileSlot: proj });
                    } else {
                        results.push({ target, destroyed: false, projectileSlot: proj });
                    }
                    break;
                }
            }
        }
        return results;
    }

    destroyTarget(target) {
        target.destroyed = true;
        this.totalDestroyed++;
        this.spawnDestroySmoke(target);
        if (target.beam) target.beam.visible = false;
        setTimeout(() => { target.group.visible = false; }, 300);
    }

    // --- Effects ---
    spawnHitSmoke(pos) {
        spawnHitEffect(this.scene, pos, this.explosions);
    }

    // Reusable vector for destroy position
    _destroyPos = new THREE.Vector3();

    spawnDestroySmoke(target) {
        const h = target.hitHeight / 2;
        const isMoving = target.type === 'spydrone' || target.type === 'van';
        const px = isMoving ? target.group.position.x : target.x;
        const pz = isMoving ? target.group.position.z : target.z;
        this._destroyPos.set(px, h, pz);
        const size = target.type === 'building' ? 'large' : target.type === 'tower' ? 'medium' : 'small';
        spawnDestroyExplosion(this.scene, this._destroyPos, this.explosions, size);
    }

    updateExplosions(dt) {
        updateExplosionsFn(this.scene, this.explosions, dt);
    }

    // --- Data for minimap and HUD ---
    // Reuse array to avoid per-frame allocations
    getTargetPositions() {
        if (!this._targetPosCache) this._targetPosCache = [];
        const cache = this._targetPosCache;
        // Resize to match targets
        while (cache.length < this.targets.length) cache.push({});
        cache.length = this.targets.length;
        for (let i = 0; i < this.targets.length; i++) {
            const t = this.targets[i];
            const c = cache[i];
            const isMoving = t.type === 'spydrone' || t.type === 'van';
            c.x = isMoving ? t.group.position.x : t.x;
            c.z = isMoving ? t.group.position.z : t.z;
            c.type = t.type; c.destroyed = t.destroyed;
            c.hp = t.hp; c.maxHp = t.maxHp; c.label = t.label; c.shielded = false;
        }
        return cache;
    }

    getLiberatedZones() {
        return [];
    }

    isAllDestroyed() {
        return false;
    }

    dispose() {
        for (const t of this.targets) this.scene.remove(t.group);
        // Release pooled explosion particles
        for (const exp of this.explosions) {
            for (const p of exp.particles) {
                p.poolItem.inUse = false;
                p.poolItem.mesh.visible = false;
            }
        }
        this.targets = [];
        this.explosions = [];
    }
}
