// Procedural neighborhood generation - chunk-based suburb with houses, trees, roads, cars

import * as THREE from 'three';
import { seededRandom, randRange, distance2D } from './utils.js';

// Tinting disabled — full color from startup
const TINT_AMOUNT = 0;

function applyTint(mat, amount) {
    // No-op: tinting disabled
}

const CHUNK_SIZE = 45;
const RENDER_DISTANCE = 4; // chunks in each direction
const STREET_WIDTH = 6;
const SIDEWALK_WIDTH = 1.2;
const LOT_WIDTH = 8;
const LOT_DEPTH = 6;

const HOUSE_COLORS = [
    0xF5F0E1, // cream
    0xD4E4F7, // light blue
    0xE8D5C4, // beige
    0xF7E4D4, // peach
    0xD5E8D4, // sage green
    0xFFF8DC, // cornsilk
    0xE6E0F3, // lavender
    0xF0E6D3, // tan
];

const ROOF_COLORS = [
    0x6B4226, // brown
    0x4A4A4A, // dark gray
    0x8B4513, // saddle brown
    0x2F4F4F, // dark slate
    0x654321, // dark brown
];

const CAR_COLORS = [
    0xFFFFFF, // white
    0x222222, // black
    0xC0C0C0, // silver
    0xCC2222, // red
    0x2244AA, // blue
    0x227722, // green
    0x886622, // gold
];

const SHUTTER_COLORS = [
    0x2B3D4F, // navy
    0x4A2D1A, // dark brown
    0x1A3A1A, // forest green
    0x3A1A2D, // burgundy
    0x2D2D3A, // charcoal blue
    0x5A3A2A, // mocha
];

// No textures — flat-shaded stylized look

// --- Rounded car geometry builders ---
// Each builds a side-profile Shape and extrudes it for width.
// Profile is in the Y-Z plane (Y=up, Z=length), extruded along X.

function extrudeSideProfile(shape, width) {
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: width,
        bevelEnabled: false,
    });
    // Shape is drawn in X-Y, extruded along Z.
    // After extrusion: X=length, Y=height, Z=width.
    // We need: X=width, Y=height, Z=length (to match old BoxGeometry layout).
    // Rotate 90° around Y to swap X↔Z, then center width on X.
    geo.rotateY(Math.PI / 2);
    geo.translate(0, 0, 0);
    geo.center();
    // Re-align bottom to Y=0
    geo.computeBoundingBox();
    const minY = geo.boundingBox.min.y;
    geo.translate(0, -minY, 0);
    return geo;
}

function makeCarBody() {
    // Sedan body — rounded hood and trunk, ~4 units long, ~0.7 tall
    const s = new THREE.Shape();
    s.moveTo(-2, 0);        // rear bottom
    s.lineTo(-2, 0.5);      // rear face
    s.quadraticCurveTo(-1.9, 0.7, -1.6, 0.7); // rear top curve
    s.lineTo(1.4, 0.7);     // top flat
    s.quadraticCurveTo(1.8, 0.7, 2, 0.4);  // front hood curve
    s.lineTo(2, 0.15);      // front face
    s.quadraticCurveTo(1.9, 0, 1.7, 0);    // front bottom curve
    s.lineTo(-1.7, 0);      // bottom
    s.quadraticCurveTo(-1.9, 0, -2, 0);    // rear bottom curve
    return extrudeSideProfile(s, 1.8);
}

function makeCarTop() {
    // Sedan cabin — windshield slope, curved roof
    const s = new THREE.Shape();
    s.moveTo(-0.8, 0);       // rear of cabin bottom
    s.lineTo(-0.8, 0.15);    // rear pillar start
    s.quadraticCurveTo(-0.7, 0.55, -0.3, 0.58); // rear window curve
    s.lineTo(0.3, 0.58);     // roof
    s.quadraticCurveTo(0.6, 0.55, 0.85, 0.2);  // windshield slope
    s.lineTo(0.85, 0);       // front pillar bottom
    s.lineTo(-0.8, 0);
    return extrudeSideProfile(s, 1.5);
}

function makeSuvBody() {
    // SUV body — taller, boxier but still rounded
    const s = new THREE.Shape();
    s.moveTo(-2.1, 0);
    s.lineTo(-2.1, 0.7);
    s.quadraticCurveTo(-2, 0.9, -1.7, 0.9);
    s.lineTo(1.5, 0.9);
    s.quadraticCurveTo(1.9, 0.9, 2.1, 0.5);
    s.lineTo(2.1, 0.15);
    s.quadraticCurveTo(2, 0, 1.8, 0);
    s.lineTo(-1.8, 0);
    s.quadraticCurveTo(-2, 0, -2.1, 0);
    return extrudeSideProfile(s, 2.0);
}

function makeSuvTop() {
    // SUV cabin — tall, more upright
    const s = new THREE.Shape();
    s.moveTo(-1.2, 0);
    s.lineTo(-1.2, 0.3);
    s.quadraticCurveTo(-1.1, 0.65, -0.6, 0.68);
    s.lineTo(0.5, 0.68);
    s.quadraticCurveTo(0.9, 0.65, 1.1, 0.25);
    s.lineTo(1.1, 0);
    s.lineTo(-1.2, 0);
    return extrudeSideProfile(s, 1.7);
}

function makePickupBody() {
    // Pickup body — long, lower
    const s = new THREE.Shape();
    s.moveTo(-2.25, 0);
    s.lineTo(-2.25, 0.5);
    s.quadraticCurveTo(-2.15, 0.7, -1.8, 0.7);
    s.lineTo(1.6, 0.7);
    s.quadraticCurveTo(2, 0.7, 2.25, 0.4);
    s.lineTo(2.25, 0.15);
    s.quadraticCurveTo(2.15, 0, 2, 0);
    s.lineTo(-2, 0);
    s.quadraticCurveTo(-2.15, 0, -2.25, 0);
    return extrudeSideProfile(s, 1.9);
}

function makePickupCab() {
    // Pickup cab — shorter, upright
    const s = new THREE.Shape();
    s.moveTo(-0.6, 0);
    s.lineTo(-0.6, 0.2);
    s.quadraticCurveTo(-0.5, 0.65, -0.1, 0.68);
    s.lineTo(0.3, 0.68);
    s.quadraticCurveTo(0.55, 0.65, 0.6, 0.2);
    s.lineTo(0.6, 0);
    s.lineTo(-0.6, 0);
    return extrudeSideProfile(s, 1.7);
}

// Shared geometries (created once)
let sharedGeo = null;
let sharedMat = null;

function initSharedAssets() {
    if (sharedGeo) return;
    sharedGeo = {
        // House parts
        houseBody: new THREE.BoxGeometry(6, 3, 5),
        roofPyramid: new THREE.ConeGeometry(4.5, 2, 4),
        roofFlat: new THREE.BoxGeometry(6.5, 0.3, 5.5),
        door: new THREE.BoxGeometry(0.8, 1.5, 0.1),
        window: new THREE.BoxGeometry(0.8, 0.7, 0.1),
        garage: new THREE.BoxGeometry(3, 2.2, 5.2),

        // Trees
        trunk: new THREE.CylinderGeometry(0.15, 0.2, 2, 6),
        canopy: new THREE.SphereGeometry(1.2, 8, 6),

        // Roads
        road: new THREE.PlaneGeometry(STREET_WIDTH, CHUNK_SIZE),
        sidewalk: new THREE.PlaneGeometry(SIDEWALK_WIDTH, CHUNK_SIZE),

        // Fence
        fence: new THREE.BoxGeometry(0.1, 0.8, LOT_WIDTH - 1),

        // Cars — simple boxes (will be replaced by sprites)
        carBody: new THREE.BoxGeometry(2, 0.7, 4),
        carTop: new THREE.BoxGeometry(1.6, 0.6, 2),
        carWheel: new THREE.CylinderGeometry(0.25, 0.25, 0.15, 8),

        // SUV
        suvBody: new THREE.BoxGeometry(2.1, 0.9, 4.2),
        suvTop: new THREE.BoxGeometry(1.8, 0.7, 2.8),

        // Pickup
        pickupBody: new THREE.BoxGeometry(2, 0.7, 4.5),
        pickupCab: new THREE.BoxGeometry(1.8, 0.7, 1.8),
        pickupBed: new THREE.BoxGeometry(1.9, 0.5, 2.2),

        // House detail parts
        houseWing: new THREE.BoxGeometry(3.5, 3, 4), // L-shape perpendicular wing
        porch: new THREE.BoxGeometry(4, 0.1, 1.5), // flat overhang
        porchPost: new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6),
        frontSteps: new THREE.BoxGeometry(1.2, 0.3, 0.6),
        chimney: new THREE.BoxGeometry(0.7, 1.8, 0.7),
        shutter: new THREE.BoxGeometry(0.15, 0.7, 0.1), // thin flanking rectangles
        acUnit: new THREE.BoxGeometry(0.8, 0.6, 0.6),

        // Car detail parts
        headlight: new THREE.BoxGeometry(0.3, 0.2, 0.1),
        taillight: new THREE.BoxGeometry(0.25, 0.15, 0.1),
        bumper: new THREE.BoxGeometry(2.2, 0.25, 0.15),
        sideMirror: new THREE.BoxGeometry(0.15, 0.1, 0.2),
        licensePlate: new THREE.BoxGeometry(0.5, 0.2, 0.05),

        // Driveway
        driveway: new THREE.PlaneGeometry(3, LOT_DEPTH * 0.4),

        // Mailbox
        mailboxPost: new THREE.CylinderGeometry(0.05, 0.05, 1, 6),
        mailboxBox: new THREE.BoxGeometry(0.3, 0.25, 0.2),

        // Stop sign
        stopSignPost: new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6),
        stopSign: new THREE.CircleGeometry(0.35, 8),
    };

    sharedMat = {
        road: new THREE.MeshStandardMaterial({ color: 0x6B6B6B, flatShading: true, roughness: 0.9 }),
        sidewalk: new THREE.MeshStandardMaterial({ color: 0xBDBDBD, flatShading: true, roughness: 0.85 }),
        door: new THREE.MeshStandardMaterial({ color: 0x5C3A1E, flatShading: true, roughness: 0.9 }),
        window: new THREE.MeshStandardMaterial({ color: 0xAADDFF, flatShading: true, roughness: 0.1, metalness: 0.2, emissive: 0x223344, emissiveIntensity: 0.3 }),
        trunk: new THREE.MeshStandardMaterial({ color: 0x6B4226, flatShading: true, roughness: 0.9 }),
        canopy: new THREE.MeshStandardMaterial({ color: 0x66BB6A, flatShading: true, roughness: 0.8 }),
        canopyDark: new THREE.MeshStandardMaterial({ color: 0x43A047, flatShading: true, roughness: 0.8 }),
        fence: new THREE.MeshStandardMaterial({ color: 0xD7CCC8, flatShading: true, roughness: 0.8 }),
        driveway: new THREE.MeshStandardMaterial({ color: 0x9E9E9E, flatShading: true, roughness: 0.9 }),
        mailboxPost: new THREE.MeshStandardMaterial({ color: 0x555555, flatShading: true, roughness: 0.7, metalness: 0.3 }),
        mailbox: new THREE.MeshStandardMaterial({ color: 0x1565C0, flatShading: true, roughness: 0.6, metalness: 0.2 }),
        wheelMat: new THREE.MeshStandardMaterial({ color: 0x212121, flatShading: true, roughness: 0.5 }),
        windowTint: new THREE.MeshStandardMaterial({ color: 0x37474F, flatShading: true, roughness: 0.2, metalness: 0.1 }),
        stopSignPost: new THREE.MeshStandardMaterial({ color: 0x757575, flatShading: true, roughness: 0.6, metalness: 0.4 }),
        stopSign: new THREE.MeshStandardMaterial({ color: 0xD32F2F, flatShading: true, roughness: 0.5, side: THREE.DoubleSide }),

        // House detail materials
        porch: new THREE.MeshStandardMaterial({ color: 0xA1887F, flatShading: true, roughness: 0.8 }),
        porchPost: new THREE.MeshStandardMaterial({ color: 0xECEFF1, flatShading: true, roughness: 0.7 }),
        chimney: new THREE.MeshStandardMaterial({ color: 0x8D6E63, flatShading: true, roughness: 0.9 }),
        acUnit: new THREE.MeshStandardMaterial({ color: 0xBDBDBD, flatShading: true, roughness: 0.5, metalness: 0.3 }),
        frontSteps: new THREE.MeshStandardMaterial({ color: 0xBCAAA4, flatShading: true, roughness: 0.9 }),

        // Car detail materials
        headlight: new THREE.MeshStandardMaterial({ color: 0xFFF9C4, flatShading: true, emissive: 0xFFFF00, emissiveIntensity: 0.5, roughness: 0.2 }),
        taillight: new THREE.MeshStandardMaterial({ color: 0xC62828, flatShading: true, emissive: 0xFF0000, emissiveIntensity: 0.3, roughness: 0.3 }),
        bumper: new THREE.MeshStandardMaterial({ color: 0x9E9E9E, flatShading: true, roughness: 0.4, metalness: 0.5 }),
        licensePlate: new THREE.MeshStandardMaterial({ color: 0xF5F5F5, flatShading: true, roughness: 0.6 }),
    };

    // Store original colors and apply initial sepia tint to all shared materials
    for (const mat of Object.values(sharedMat)) {
        applyTint(mat, TINT_AMOUNT);
    }
}

export class NeighborhoodManager {
    constructor(scene) {
        this.scene = scene;
        this.chunks = new Map();
        this.colliders = new Map();
        this.droneChunkX = null;
        this.droneChunkZ = null;
        this.violationSpots = [];
        this.liberatedZones = []; // {x, z, radius}
        this.chunkMaterials = new Map(); // chunk key → array of per-chunk materials (house/car)
        this.tintDirty = false;

        initSharedAssets();
    }

    setLiberatedZones(zones) {
        this.liberatedZones = zones;
        this.tintDirty = true;
    }

    updateTinting() {
        if (!this.tintDirty) return;
        this.tintDirty = false;

        // Shared materials (roads, sidewalks, ground) stay fully tinted always.
        // Only per-chunk materials (houses, cars) change within liberated zones.

        // Update per-chunk materials based on distance to liberated zones
        for (const [key, mats] of this.chunkMaterials) {
            const [cx, cz] = key.split(',').map(Number);
            const chunkCenterX = cx * CHUNK_SIZE + CHUNK_SIZE / 2;
            const chunkCenterZ = cz * CHUNK_SIZE + CHUNK_SIZE / 2;

            // Find best (lowest) tint amount for this chunk
            let bestTint = TINT_AMOUNT;
            for (const zone of this.liberatedZones) {
                const dist = distance2D(chunkCenterX, chunkCenterZ, zone.x, zone.z);
                if (dist < zone.radius) {
                    const zoneTint = TINT_AMOUNT * (dist / zone.radius) * 0.3;
                    bestTint = Math.min(bestTint, zoneTint);
                }
            }

            for (const mat of mats) {
                if (mat._originalColor) {
                    mat.color.copy(tintColor(mat._originalColor, bestTint));
                }
            }
        }
    }

    // Check drone against all nearby colliders. Returns {hit, pushX, pushZ}
    checkCollision(dronePos, radius) {
        // Only collide when drone is low enough to hit objects
        if (dronePos.y > 8) return { hit: false };

        const cx = Math.floor(dronePos.x / CHUNK_SIZE);
        const cz = Math.floor(dronePos.z / CHUNK_SIZE);

        // Check current chunk + neighbors
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                const key = `${cx + dx},${cz + dz}`;
                const boxes = this.colliders.get(key);
                if (!boxes) continue;
                for (const box of boxes) {
                    if (dronePos.y > box.height) continue;
                    // AABB vs circle: find closest point on box to drone
                    const closestX = Math.max(box.x - box.hw, Math.min(dronePos.x, box.x + box.hw));
                    const closestZ = Math.max(box.z - box.hd, Math.min(dronePos.z, box.z + box.hd));
                    const distX = dronePos.x - closestX;
                    const distZ = dronePos.z - closestZ;
                    const distSq = distX * distX + distZ * distZ;
                    if (distSq < radius * radius) {
                        // Push drone out
                        const dist = Math.sqrt(distSq) || 0.01;
                        const pushX = (distX / dist) * (radius - dist + 0.1);
                        const pushZ = (distZ / dist) * (radius - dist + 0.1);
                        return { hit: true, pushX, pushZ };
                    }
                }
            }
        }
        return { hit: false };
    }

    worldToChunk(x, z) {
        return {
            cx: Math.floor(x / CHUNK_SIZE),
            cz: Math.floor(z / CHUNK_SIZE)
        };
    }

    update(dronePosition) {
        const { cx, cz } = this.worldToChunk(dronePosition.x, dronePosition.z);

        // Only update when drone moves to a new chunk
        if (cx === this.droneChunkX && cz === this.droneChunkZ) return;
        this.droneChunkX = cx;
        this.droneChunkZ = cz;

        // Generate new chunks in range
        const needed = new Set();
        for (let dx = -RENDER_DISTANCE; dx <= RENDER_DISTANCE; dx++) {
            for (let dz = -RENDER_DISTANCE; dz <= RENDER_DISTANCE; dz++) {
                const key = `${cx + dx},${cz + dz}`;
                needed.add(key);
                if (!this.chunks.has(key)) {
                    this.generateChunk(cx + dx, cz + dz);
                }
            }
        }

        // Remove out-of-range chunks
        for (const [key, chunk] of this.chunks) {
            if (!needed.has(key)) {
                this.disposeChunk(chunk);
                this.chunks.delete(key);
                this.colliders.delete(key);
                this.chunkMaterials.delete(key);
            }
        }
    }

    generateChunk(cx, cz) {
        const key = `${cx},${cz}`;
        const group = new THREE.Group();
        const chunkColliders = [];
        const chunkMats = []; // track per-house/car materials for tinting
        const rng = seededRandom(cx * 73856093 ^ cz * 19349669);

        const worldX = cx * CHUNK_SIZE;
        const worldZ = cz * CHUNK_SIZE;

        // Skip suburban content outside compound walls — city skyline handles that zone
        const chunkCenterDist = Math.sqrt(
            (cx * CHUNK_SIZE + CHUNK_SIZE / 2) ** 2 +
            (cz * CHUNK_SIZE + CHUNK_SIZE / 2) ** 2
        );
        if (chunkCenterDist > 195) {
            this.scene.add(group);
            this.chunks.set(key, group);
            this.colliders.set(key, chunkColliders);
            this.chunkMaterials.set(key, chunkMats);
            return;
        }

        // Skip the starting chunk (0,0) center — drone launch pad
        const isStartChunk = cx === 0 && cz === 0;

        // Grid layout: each chunk is ONE city block.
        // Roads run on the LEFT and BOTTOM edges of each chunk.
        // Houses fill the interior of the block, facing the nearest road.
        const roadLeftX = worldX; // NS road on left edge
        const roadBottomZ = worldZ; // EW road on bottom edge

        // Roads and sidewalks
        // NS road (left edge of chunk)
        const road = new THREE.Mesh(sharedGeo.road, sharedMat.road);
        road.rotation.x = -Math.PI / 2;
        road.position.set(roadLeftX, 0.05, worldZ + CHUNK_SIZE / 2);
        road.receiveShadow = true;
        group.add(road);

        // EW road (bottom edge of chunk)
        const roadEW = new THREE.Mesh(
            new THREE.PlaneGeometry(CHUNK_SIZE, STREET_WIDTH),
            sharedMat.road
        );
        roadEW.rotation.x = -Math.PI / 2;
        roadEW.position.set(worldX + CHUNK_SIZE / 2, 0.05, roadBottomZ);
        roadEW.receiveShadow = true;
        group.add(roadEW);

        // Sidewalks — all 4 sides of the block, trimmed at intersections
        const swLength = CHUNK_SIZE - STREET_WIDTH; // stop short of road on both ends
        const swOffset = STREET_WIDTH / 2 + SIDEWALK_WIDTH / 2; // sidewalk center from road center
        const swCenter = worldZ + CHUNK_SIZE / 2; // Z center for vertical sidewalks
        const swCenterX = worldX + CHUNK_SIZE / 2; // X center for horizontal sidewalks

        // Left side (right of this chunk's NS road)
        const swLeft = new THREE.Mesh(new THREE.PlaneGeometry(SIDEWALK_WIDTH, swLength), sharedMat.sidewalk);
        swLeft.rotation.x = -Math.PI / 2;
        swLeft.position.set(roadLeftX + swOffset, 0.06, swCenter);
        swLeft.receiveShadow = true;
        group.add(swLeft);

        // Right side (left of the next chunk's NS road)
        const swRight = new THREE.Mesh(new THREE.PlaneGeometry(SIDEWALK_WIDTH, swLength), sharedMat.sidewalk);
        swRight.rotation.x = -Math.PI / 2;
        swRight.position.set(worldX + CHUNK_SIZE - swOffset, 0.06, swCenter);
        swRight.receiveShadow = true;
        group.add(swRight);

        // Bottom side (top of this chunk's EW road)
        const swBottom = new THREE.Mesh(new THREE.PlaneGeometry(swLength, SIDEWALK_WIDTH), sharedMat.sidewalk);
        swBottom.rotation.x = -Math.PI / 2;
        swBottom.position.set(swCenterX, 0.06, roadBottomZ + swOffset);
        swBottom.receiveShadow = true;
        group.add(swBottom);

        // Top side (bottom of the next chunk's EW road)
        const swTop = new THREE.Mesh(new THREE.PlaneGeometry(swLength, SIDEWALK_WIDTH), sharedMat.sidewalk);
        swTop.rotation.x = -Math.PI / 2;
        swTop.position.set(swCenterX, 0.06, worldZ + CHUNK_SIZE - swOffset);
        swTop.receiveShadow = true;
        group.add(swTop);

        // Stop signs — diagonal corners (SE + NW) like a real 2-way stop
        // Sign 1: SE corner — for northbound traffic (driver going +Z, sign on their right)
        if (rng() < 0.7) {
            const s1x = roadLeftX + STREET_WIDTH / 2 + 1;
            const s1z = roadBottomZ - STREET_WIDTH / 2 - 1.5;
            const post1 = new THREE.Mesh(sharedGeo.stopSignPost, sharedMat.stopSignPost);
            post1.position.set(s1x, 1.1, s1z);
            group.add(post1);
            const face1 = new THREE.Mesh(sharedGeo.stopSign, sharedMat.stopSign);
            face1.position.set(s1x, 2.45, s1z);
            face1.rotation.y = Math.PI + Math.PI / 2; // 90° from previous
            group.add(face1);

            // Sign 2: NW corner — for southbound traffic (driver going -Z, sign on their right)
            const s2x = roadLeftX - STREET_WIDTH / 2 - 1;
            const s2z = roadBottomZ + STREET_WIDTH / 2 + 1.5;
            const post2 = new THREE.Mesh(sharedGeo.stopSignPost, sharedMat.stopSignPost);
            post2.position.set(s2x, 1.1, s2z);
            group.add(post2);
            const face2 = new THREE.Mesh(sharedGeo.stopSign, sharedMat.stopSign);
            face2.position.set(s2x, 2.45, s2z);
            face2.rotation.y = Math.PI / 2; // 90° from default
            group.add(face2);
        }

        // House placement: row along the left road (facing left/west)
        // and row along the bottom road (facing down/south)
        const housePositions = []; // track for tree exclusion
        if (!isStartChunk) {
            const setback = STREET_WIDTH / 2 + SIDEWALK_WIDTH + 9; // distance from road center to house center (big front yard)
            const housesPerRow = 2;

            // Row facing the left (NS) road — houses inside the block
            const startZ = worldZ + setback + 2; // start past where EW houses sit (avoid corner overlap)
            const availZ = CHUNK_SIZE - setback - 5;
            const spacingZ = availZ / housesPerRow;

            for (let i = 0; i < housesPerRow; i++) {
                if (rng() < 0.15) continue; // 85% chance to place
                const houseX = roadLeftX + setback;
                const houseZ = startZ + i * spacingZ + spacingZ / 2;
                this.addHouse(group, houseX, houseZ, rng, true, 1, chunkMats);
                housePositions.push({ x: houseX, z: houseZ });
                chunkColliders.push({ x: houseX, z: houseZ, hw: 3, hd: 4, height: 5 });

                if (rng() < 0.4) {
                    this.violationSpots.push({
                        x: roadLeftX + STREET_WIDTH / 2 + SIDEWALK_WIDTH + 2,
                        z: houseZ,
                        used: false
                    });
                }
            }

            // Row facing the bottom (EW) road
            const startX = worldX + setback + 2;
            const availX = CHUNK_SIZE - setback - 5;
            const spacingX = availX / housesPerRow;

            for (let i = 0; i < housesPerRow; i++) {
                if (rng() < 0.15) continue;
                const houseX = startX + i * spacingX + spacingX / 2;
                const houseZ = roadBottomZ + setback;
                this.addHouse(group, houseX, houseZ, rng, false, 1, chunkMats);
                housePositions.push({ x: houseX, z: houseZ });
                // House collider: body is 6 wide x 5 deep when facingEW (default)
                chunkColliders.push({ x: houseX, z: houseZ, hw: 4, hd: 3, height: 5 });

                if (rng() < 0.4) {
                    this.violationSpots.push({
                        x: houseX,
                        z: roadBottomZ + STREET_WIDTH / 2 + SIDEWALK_WIDTH + 2,
                        used: false
                    });
                }
            }
        }

        // Trees in back/side yards — avoid house footprints
        const treeCount = 2 + Math.floor(rng() * 3);
        for (let i = 0; i < treeCount; i++) {
            const tx = worldX + STREET_WIDTH + 4 + rng() * (CHUNK_SIZE - STREET_WIDTH - 8);
            const tz = worldZ + STREET_WIDTH + 4 + rng() * (CHUNK_SIZE - STREET_WIDTH - 8);
            // Skip if too close to any house (covers main body + wing + garage)
            const tooClose = housePositions.some(h => {
                const dx = tx - h.x;
                const dz = tz - h.z;
                return Math.abs(dx) < 7 && Math.abs(dz) < 7;
            });
            if (tooClose) continue;
            this.addTree(group, tx, tz, rng);
            chunkColliders.push({ x: tx, z: tz, hw: 1.2, hd: 1.2, height: 4 });
        }

        // Street-parked car along NS road
        if (rng() < 0.5) {
            const carZ = worldZ + STREET_WIDTH + 2 + rng() * (CHUNK_SIZE - STREET_WIDTH - 4);
            const carX = roadLeftX + STREET_WIDTH / 2 - 1.5;
            this.addCar(group, carX, carZ, 0, rng, chunkMats);
            chunkColliders.push({ x: carX, z: carZ, hw: 1.2, hd: 2.5, height: 2 });
        }

        // Street-parked car along EW road
        if (rng() < 0.4) {
            const carX = worldX + STREET_WIDTH + 2 + rng() * (CHUNK_SIZE - STREET_WIDTH - 4);
            const carZ = roadBottomZ + STREET_WIDTH / 2 - 1.5;
            this.addCar(group, carX, carZ, Math.PI / 2, rng, chunkMats);
            chunkColliders.push({ x: carX, z: carZ, hw: 2.5, hd: 1.2, height: 2 });
        }

        this.scene.add(group);
        this.chunks.set(key, group);
        this.colliders.set(key, chunkColliders);
        this.chunkMaterials.set(key, chunkMats);
    }

    addHouse(group, x, z, rng, facingNS, side, chunkMats = null) {
        const colorIdx = Math.floor(rng() * HOUSE_COLORS.length);
        const roofIdx = Math.floor(rng() * ROOF_COLORS.length);
        const shutterIdx = Math.floor(rng() * SHUTTER_COLORS.length);
        const houseMat = new THREE.MeshStandardMaterial({ color: HOUSE_COLORS[colorIdx], flatShading: true, roughness: 0.85 });
        const roofMat = new THREE.MeshStandardMaterial({ color: ROOF_COLORS[roofIdx], flatShading: true, roughness: 0.8 });
        const shutterMat = new THREE.MeshStandardMaterial({ color: SHUTTER_COLORS[shutterIdx], flatShading: true, roughness: 0.7 });
        // Tint per-house materials for oppressed look
        applyTint(houseMat, TINT_AMOUNT);
        applyTint(roofMat, TINT_AMOUNT);
        applyTint(shutterMat, TINT_AMOUNT);
        if (chunkMats) chunkMats.push(houseMat, roofMat, shutterMat);

        // House body — rotated so the wide side (6 units) faces the road
        // BoxGeometry(6, 3, 5): 6 is X (width), 5 is Z (depth) by default
        const body = new THREE.Mesh(sharedGeo.houseBody, houseMat);
        body.position.set(x, 1.5, z);
        body.castShadow = true;
        body.receiveShadow = true;
        // For NS road: front faces X direction (toward road) — rotate so depth faces X
        if (facingNS) body.rotation.y = Math.PI / 2; // swap width/depth so front faces road in X
        // For EW road: front faces Z direction (toward road) — default orientation works
        group.add(body);

        // L-shaped wing — perpendicular extension on ~60% of houses
        const hasWing = rng() < 0.6;
        if (hasWing) {
            const wing = new THREE.Mesh(sharedGeo.houseWing, houseMat);
            wing.castShadow = true;
            wing.receiveShadow = true;
            if (facingNS) {
                // Main body depth is along X (rotated). Wing goes along Z.
                wing.position.set(x + side * 0.5, 1.5, z + 2.8);
            } else {
                // Main body depth is along Z. Wing goes along X.
                wing.position.set(x + 2.8, 1.5, z + side * 0.5);
                wing.rotation.y = Math.PI / 2;
            }
            group.add(wing);

            // Wing flat roof
            const wingRoof = new THREE.Mesh(
                new THREE.BoxGeometry(4, 0.25, 4.5),
                roofMat
            );
            wingRoof.castShadow = true;
            if (facingNS) {
                wingRoof.position.set(x + side * 0.5, 3.1, z + 2.8);
            } else {
                wingRoof.position.set(x + 2.8, 3.1, z + side * 0.5);
                wingRoof.rotation.y = Math.PI / 2;
            }
            group.add(wingRoof);
        }

        // Attached garage — lower box on the opposite side from the wing
        const hasGarage = rng() < 0.5;
        if (hasGarage) {
            const garage = new THREE.Mesh(sharedGeo.garage, houseMat);
            garage.castShadow = true;
            garage.receiveShadow = true;
            if (facingNS) {
                garage.position.set(x, 1.1, z - 3.8);
                garage.rotation.y = Math.PI / 2;
            } else {
                garage.position.set(x - 3.8, 1.1, z);
            }
            group.add(garage);

            // Garage flat roof
            const garageRoof = new THREE.Mesh(
                new THREE.BoxGeometry(3.3, 0.2, 5.5),
                roofMat
            );
            garageRoof.castShadow = true;
            if (facingNS) {
                garageRoof.position.set(x, 2.3, z - 3.8);
                garageRoof.rotation.y = Math.PI / 2;
            } else {
                garageRoof.position.set(x - 3.8, 2.3, z);
            }
            group.add(garageRoof);
        }

        // Roof
        const usePointyRoof = rng() > 0.4;
        if (usePointyRoof) {
            const roof = new THREE.Mesh(sharedGeo.roofPyramid, roofMat);
            roof.position.set(x, 4, z);
            roof.rotation.y = Math.PI / 4;
            roof.castShadow = true;
            group.add(roof);
        } else {
            const roof = new THREE.Mesh(sharedGeo.roofFlat, roofMat);
            roof.position.set(x, 3.15, z);
            if (facingNS) roof.rotation.y = Math.PI / 2;
            roof.castShadow = true;
            group.add(roof);
        }

        // Chimney on ~40% of houses
        if (rng() < 0.4) {
            const chimney = new THREE.Mesh(sharedGeo.chimney, sharedMat.chimney);
            chimney.castShadow = true;
            if (facingNS) {
                chimney.position.set(x + side * 0.8, usePointyRoof ? 4.2 : 3.9, z + 1.5);
            } else {
                chimney.position.set(x + 1.5, usePointyRoof ? 4.2 : 3.9, z + side * 0.8);
            }
            group.add(chimney);
        }

        // Door — flush against the wall facing the road
        const doorOffset = 2.55; // half of house depth (5/2) + tiny gap
        const door = new THREE.Mesh(sharedGeo.door, sharedMat.door);
        if (facingNS) {
            door.position.set(x - side * doorOffset, 0.75, z);
            door.rotation.y = Math.PI / 2;
        } else {
            door.position.set(x, 0.75, z - side * doorOffset);
        }
        group.add(door);

        // Front steps — small box in front of door
        const steps = new THREE.Mesh(sharedGeo.frontSteps, sharedMat.frontSteps);
        if (facingNS) {
            steps.position.set(x - side * (doorOffset + 0.35), 0.15, z);
            steps.rotation.y = Math.PI / 2;
        } else {
            steps.position.set(x, 0.15, z - side * (doorOffset + 0.35));
        }
        group.add(steps);

        // Front porch — overhang above the door with posts
        const porch = new THREE.Mesh(sharedGeo.porch, sharedMat.porch);
        porch.castShadow = true;
        if (facingNS) {
            porch.position.set(x - side * (doorOffset + 0.5), 2.3, z);
            porch.rotation.y = Math.PI / 2;
        } else {
            porch.position.set(x, 2.3, z - side * (doorOffset + 0.5));
        }
        group.add(porch);

        // Porch posts (2, flanking the porch)
        for (let p = -1; p <= 1; p += 2) {
            const post = new THREE.Mesh(sharedGeo.porchPost, sharedMat.porchPost);
            if (facingNS) {
                post.position.set(x - side * (doorOffset + 0.8), 1.1, z + p * 1.7);
            } else {
                post.position.set(x + p * 1.7, 1.1, z - side * (doorOffset + 0.8));
            }
            group.add(post);
        }

        // Windows (2 on front face, flanking the door) + shutters
        for (let w = -1; w <= 1; w += 2) {
            const win = new THREE.Mesh(sharedGeo.window, sharedMat.window);
            if (facingNS) {
                win.position.set(x - side * doorOffset, 1.8, z + w * 1.5);
                win.rotation.y = Math.PI / 2;

                // Shutters — 2 thin rectangles flanking each window
                for (let s = -1; s <= 1; s += 2) {
                    const shutter = new THREE.Mesh(sharedGeo.shutter, shutterMat);
                    shutter.position.set(x - side * doorOffset, 1.8, z + w * 1.5 + s * 0.55);
                    shutter.rotation.y = Math.PI / 2;
                    group.add(shutter);
                }
            } else {
                win.position.set(x + w * 1.5, 1.8, z - side * doorOffset);

                // Shutters
                for (let s = -1; s <= 1; s += 2) {
                    const shutter = new THREE.Mesh(sharedGeo.shutter, shutterMat);
                    shutter.position.set(x + w * 1.5 + s * 0.55, 1.8, z - side * doorOffset);
                    group.add(shutter);
                }
            }
            group.add(win);
        }

        // AC unit in back yard (~30% of houses)
        if (rng() < 0.3) {
            const ac = new THREE.Mesh(sharedGeo.acUnit, sharedMat.acUnit);
            if (facingNS) {
                ac.position.set(x + side * 3.5, 0.3, z + (rng() - 0.5) * 2);
            } else {
                ac.position.set(x + (rng() - 0.5) * 2, 0.3, z + side * 3.5);
            }
            group.add(ac);
        }

        // Driveway — runs from house front all the way to sidewalk
        if (rng() < 0.6) {
            const dwLength = 8; // reach from house to just before sidewalk
            const dwGeo = new THREE.PlaneGeometry(3, dwLength);
            const dw = new THREE.Mesh(dwGeo, sharedMat.driveway);
            dw.rotation.x = -Math.PI / 2;
            if (facingNS) {
                dw.position.set(x - side * (doorOffset + dwLength / 2 - 1), 0.015, z + 2);
                dw.rotation.z = Math.PI / 2;
            } else {
                dw.position.set(x + 2, 0.015, z - side * (doorOffset + dwLength / 2 - 1));
            }
            dw.receiveShadow = true;
            group.add(dw);

            // Car in driveway (50% of driveways) — parked halfway down
            if (rng() < 0.5) {
                if (facingNS) {
                    this.addCar(group, x - side * (doorOffset + 3), z + 2, Math.PI / 2, rng, chunkMats);
                } else {
                    this.addCar(group, x + 2, z - side * (doorOffset + 3), 0, rng, chunkMats);
                }
            }
        }

        // Fence between lots
        if (rng() < 0.4) {
            const fence = new THREE.Mesh(sharedGeo.fence, sharedMat.fence);
            if (facingNS) {
                fence.position.set(x, 0.4, z + LOT_WIDTH / 2);
                fence.rotation.y = Math.PI / 2;
            } else {
                fence.position.set(x + LOT_WIDTH / 2, 0.4, z);
            }
            group.add(fence);
        }

        // Mailbox at sidewalk edge (right at the curb/sidewalk boundary)
        if (rng() < 0.5) {
            const post = new THREE.Mesh(sharedGeo.mailboxPost, sharedMat.mailboxPost);
            const box = new THREE.Mesh(sharedGeo.mailboxBox, sharedMat.mailbox);
            const mailboxOffset = doorOffset + 6.5; // past the door, right at sidewalk edge
            if (facingNS) {
                post.position.set(x - side * mailboxOffset, 0.5, z - 1);
                box.position.set(x - side * mailboxOffset, 1.05, z - 1);
            } else {
                post.position.set(x - 1, 0.5, z - side * mailboxOffset);
                box.position.set(x - 1, 1.05, z - side * mailboxOffset);
            }
            group.add(post);
            group.add(box);
        }
    }

    addSpriteHouse(group, x, z, facingNS, side) {
        // Billboard sprite house — always faces camera
        const mat = new THREE.SpriteMaterial({
            map: spriteTextures.cyberHouse,
            transparent: true,
            alphaTest: 0.1,
        });
        const sprite = new THREE.Sprite(mat);
        // Scale to match house proportions (~8 wide, ~8 tall based on 862x824 aspect)
        const scale = 8;
        const aspect = 862 / 824;
        sprite.scale.set(scale * aspect, scale, 1);
        // Position: center of sprite at half height so bottom sits on ground
        sprite.position.set(x, scale / 2, z);
        sprite.castShadow = false;
        group.add(sprite);
    }

    addTree(group, x, z, rng) {
        const trunk = new THREE.Mesh(sharedGeo.trunk, sharedMat.trunk);
        trunk.position.set(x, 1, z);
        trunk.castShadow = true;
        group.add(trunk);

        const isDark = rng() > 0.6;
        const canopy = new THREE.Mesh(
            sharedGeo.canopy,
            isDark ? sharedMat.canopyDark : sharedMat.canopy
        );
        const scale = 0.7 + rng() * 0.6;
        canopy.scale.set(scale, scale * 0.8, scale);
        canopy.position.set(x, 2.0 + scale * 0.9, z);
        canopy.castShadow = true;
        group.add(canopy);
    }

    addCar(group, x, z, rotation, rng, chunkMats = null) {
        const type = rng();
        const colorIdx = Math.floor(rng() * CAR_COLORS.length);
        const carMat = new THREE.MeshStandardMaterial({ color: CAR_COLORS[colorIdx], flatShading: true, roughness: 0.4, metalness: 0.2 });
        applyTint(carMat, TINT_AMOUNT);
        if (chunkMats) chunkMats.push(carMat);

        const carGroup = new THREE.Group();
        carGroup.position.set(x, 0, z);
        carGroup.rotation.y = rotation;

        if (type < 0.4) {
            // Sedan
            const body = new THREE.Mesh(sharedGeo.carBody, carMat);
            body.position.y = 0.55;
            carGroup.add(body);
            const top = new THREE.Mesh(sharedGeo.carTop, sharedMat.windowTint);
            top.position.y = 1.2;
            top.position.z = -0.3;
            carGroup.add(top);
        } else if (type < 0.7) {
            // SUV
            const body = new THREE.Mesh(sharedGeo.suvBody, carMat);
            body.position.y = 0.65;
            carGroup.add(body);
            const top = new THREE.Mesh(sharedGeo.suvTop, sharedMat.windowTint);
            top.position.y = 1.4;
            carGroup.add(top);
        } else {
            // Pickup
            const body = new THREE.Mesh(sharedGeo.pickupBody, carMat);
            body.position.y = 0.55;
            carGroup.add(body);
            const cab = new THREE.Mesh(sharedGeo.pickupCab, sharedMat.windowTint);
            cab.position.y = 1.2;
            cab.position.z = -1;
            carGroup.add(cab);
            const bed = new THREE.Mesh(sharedGeo.pickupBed, carMat);
            bed.position.y = 1.05;
            bed.position.z = 1;
            carGroup.add(bed);
        }

        // Wheels
        for (const wx of [-0.9, 0.9]) {
            for (const wz of [-1.3, 1.3]) {
                const wheel = new THREE.Mesh(sharedGeo.carWheel, sharedMat.wheelMat);
                wheel.position.set(wx, 0.25, wz);
                wheel.rotation.z = Math.PI / 2;
                carGroup.add(wheel);
            }
        }

        // Car length varies by type — figure out front/rear Z for details
        const frontZ = type < 0.4 ? -2 : type < 0.7 ? -2.1 : -2.25;
        const rearZ = type < 0.4 ? 2 : type < 0.7 ? 2.1 : 2.25;
        const bodyY = type < 0.7 ? 0.55 : 0.55;

        // Headlights (2 small yellow boxes on front)
        for (const hx of [-0.7, 0.7]) {
            const hl = new THREE.Mesh(sharedGeo.headlight, sharedMat.headlight);
            hl.position.set(hx, bodyY, frontZ);
            carGroup.add(hl);
        }

        // Taillights (2 small red boxes on rear)
        for (const tx of [-0.7, 0.7]) {
            const tl = new THREE.Mesh(sharedGeo.taillight, sharedMat.taillight);
            tl.position.set(tx, bodyY, rearZ);
            carGroup.add(tl);
        }

        // Front bumper
        const fBumper = new THREE.Mesh(sharedGeo.bumper, sharedMat.bumper);
        fBumper.position.set(0, 0.35, frontZ - 0.05);
        carGroup.add(fBumper);

        // Rear bumper
        const rBumper = new THREE.Mesh(sharedGeo.bumper, sharedMat.bumper);
        rBumper.position.set(0, 0.35, rearZ + 0.05);
        carGroup.add(rBumper);

        // Side mirrors (tiny boxes sticking out from cabin sides)
        const cabZ = type < 0.4 ? -0.3 : type < 0.7 ? 0 : -1;
        const cabY = type < 0.4 ? 1.2 : type < 0.7 ? 1.4 : 1.2;
        for (const mx of [-1.05, 1.05]) {
            const mirror = new THREE.Mesh(sharedGeo.sideMirror, sharedMat.wheelMat);
            mirror.position.set(mx, cabY - 0.1, cabZ - 0.6);
            carGroup.add(mirror);
        }

        // License plate (tiny white rectangle on rear)
        const plate = new THREE.Mesh(sharedGeo.licensePlate, sharedMat.licensePlate);
        plate.position.set(0, 0.45, rearZ + 0.06);
        carGroup.add(plate);

        carGroup.castShadow = true;
        group.add(carGroup);
    }

    disposeChunk(group) {
        this.scene.remove(group);
        // Materials/geometries are shared, don't dispose them
        // Just remove from scene
        group.traverse((child) => {
            if (child.isMesh) {
                // Only dispose materials that were created per-house (colors)
                if (child.material && !Object.values(sharedMat).includes(child.material)) {
                    child.material.dispose();
                }
            }
        });
    }

    getUnusedViolationSpots(dronePos, minDist, maxDist) {
        return this.violationSpots.filter(spot => {
            if (spot.used) return false;
            const dx = spot.x - dronePos.x;
            const dz = spot.z - dronePos.z;
            const dist = Math.sqrt(dx * dx + dz * dz);
            return dist >= minDist && dist <= maxDist;
        });
    }
}
