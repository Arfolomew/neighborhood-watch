// Violation system - ground markers, fly over and click/tap to photograph

import * as THREE from 'three';
import { distance2D } from './utils.js';

const CAPTURE_RADIUS = 8; // 2D distance — how close you need to be overhead
const CAPTURE_HEIGHT = 20; // max altitude to still photograph
const MAX_ACTIVE = 5;
const SPAWN_CHECK_INTERVAL = 3;
const MIN_SPAWN_DIST = 25;
const MAX_SPAWN_DIST = 80;

// Violation definitions
const VIOLATION_TYPES = [
    // Common
    { id: 'dog_poop', label: 'UNATTENDED DOG WASTE', rarity: 'common' },
    { id: 'overgrown', label: 'OVERGROWN LAWN', rarity: 'common' },
    { id: 'trash_cans', label: 'TRASH BINS LEFT OUT', rarity: 'common' },
    { id: 'parking_lawn', label: 'CAR PARKED ON LAWN', rarity: 'common' },
    { id: 'rv_driveway', label: 'RV IN DRIVEWAY', rarity: 'common' },
    { id: 'dead_lawn', label: 'DEAD LAWN', rarity: 'common' },
    // Uncommon
    { id: 'flamingos', label: 'EXCESSIVE LAWN FLAMINGOS', rarity: 'uncommon' },
    { id: 'fireworks', label: 'ILLEGAL FIREWORKS', rarity: 'uncommon' },
    { id: 'basketball_hoop', label: 'OBSTRUCTIVE BASKETBALL HOOP', rarity: 'uncommon' },
    { id: 'boat_yard', label: 'BOAT IN FRONT YARD', rarity: 'uncommon' },
    { id: 'halfpipe', label: 'UNAUTHORIZED HALFPIPE', rarity: 'uncommon' },
    { id: 'paint_job', label: 'UNAPPROVED PAINT COLOR', rarity: 'uncommon' },
    // Rare
    { id: 'nude_sunbathing', label: 'INDECENT SUNBATHING', rarity: 'rare' },
    { id: 'gnomes', label: 'GNOME INFESTATION', rarity: 'rare' },
    { id: 'christmas', label: 'CHRISTMAS LIGHTS IN APRIL', rarity: 'rare' },
    { id: 'toilet_lawn', label: 'TOILET AS LAWN DECOR', rarity: 'rare' },
    { id: 'rooster', label: 'UNAUTHORIZED LIVESTOCK', rarity: 'rare' },
];

export class ViolationManager {
    constructor(scene) {
        this.scene = scene;
        this.activeViolations = [];
        this.spawnTimer = 0;
        this.totalPhotographed = 0;
    }

    pickViolationType() {
        const roll = Math.random();
        let pool;
        if (roll < 0.5) {
            pool = VIOLATION_TYPES.filter(v => v.rarity === 'common');
        } else if (roll < 0.8) {
            pool = VIOLATION_TYPES.filter(v => v.rarity === 'uncommon');
        } else {
            pool = VIOLATION_TYPES.filter(v => v.rarity === 'rare');
        }
        return pool[Math.floor(Math.random() * pool.length)];
    }

    spawnViolation(x, z) {
        if (this.activeViolations.length >= MAX_ACTIVE) return;

        const type = this.pickViolationType();
        const group = new THREE.Group();
        group.position.set(x, 0.05, z);

        // Color based on rarity
        let color;
        if (type.rarity === 'common') {
            color = 0x00ff88; // green
        } else if (type.rarity === 'uncommon') {
            color = 0xffaa00; // gold
        } else {
            color = 0xff3366; // pink/red
        }

        // Ground ring marker
        const ringGeo = new THREE.RingGeometry(2.0, 2.5, 32);
        const ringMat = new THREE.MeshBasicMaterial({
            color,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.7,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        group.add(ring);

        // Inner fill disc
        const innerGeo = new THREE.CircleGeometry(2.0, 32);
        const innerMat = new THREE.MeshBasicMaterial({
            color,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.15,
        });
        const inner = new THREE.Mesh(innerGeo, innerMat);
        inner.rotation.x = -Math.PI / 2;
        inner.position.y = 0.01;
        group.add(inner);

        // Vertical light beam so you can spot them from a distance
        const beamHeight = 30;
        const beamGeo = new THREE.CylinderGeometry(0.08, 0.08, beamHeight, 6);
        const beamMat = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.18,
        });
        const beam = new THREE.Mesh(beamGeo, beamMat);
        beam.position.y = beamHeight / 2;
        group.add(beam);

        // Point light for ground glow
        const glow = new THREE.PointLight(color, 1.5, 10);
        glow.position.y = 1;
        group.add(glow);

        this.scene.add(group);

        this.activeViolations.push({
            group,
            ring,
            ringMat,
            inner,
            innerMat,
            beam,
            beamGeo,
            beamMat,
            glow,
            type,
            x, z,
            age: 0,
            inRange: false,
        });
    }

    removeViolation(violation) {
        this.scene.remove(violation.group);
        violation.ringMat.dispose();
        violation.innerMat.dispose();
        violation.beamMat.dispose();
        violation.beamGeo.dispose();
        violation.ring.geometry.dispose();
        violation.inner.geometry.dispose();
        const idx = this.activeViolations.indexOf(violation);
        if (idx !== -1) this.activeViolations.splice(idx, 1);
    }

    // Returns captured violation type or null
    // input is the InputManager — checks for photo click/tap
    update(dt, dronePosition, neighborhoodManager, input) {
        // Spawn check
        this.spawnTimer += dt;
        if (this.spawnTimer >= SPAWN_CHECK_INTERVAL && this.activeViolations.length < MAX_ACTIVE) {
            this.spawnTimer = 0;
            this.trySpawn(dronePosition, neighborhoodManager);
        }

        // Animate and check for photo capture
        const time = Date.now() * 0.001;
        let closestInRange = null;
        let closestDist = Infinity;

        for (const v of this.activeViolations) {
            v.age += dt;

            // Pulse opacity
            const pulse = 0.5 + Math.sin(time * 3 + v.x * 0.5) * 0.2;
            v.ringMat.opacity = pulse + 0.2;
            v.innerMat.opacity = 0.1 + Math.sin(time * 2 + v.z) * 0.06;

            // Glow pulse
            v.glow.intensity = 1.0 + Math.sin(time * 4 + v.x) * 0.5;

            // Beam pulse
            v.beamMat.opacity = 0.12 + Math.sin(time * 1.5 + v.x) * 0.08;

            // Check if drone is overhead and low enough
            const dist2D = distance2D(dronePosition.x, dronePosition.z, v.x, v.z);
            v.inRange = dist2D < CAPTURE_RADIUS && dronePosition.y < CAPTURE_HEIGHT;

            if (v.inRange && dist2D < closestDist) {
                closestDist = dist2D;
                closestInRange = v;
            }
        }

        // If player clicks/taps while over a violation, capture it
        if (closestInRange && input && input.consumePhoto()) {
            this.totalPhotographed++;
            const type = closestInRange.type;
            this.removeViolation(closestInRange);
            return type;
        }

        // Remove violations that are way too far
        this.activeViolations = this.activeViolations.filter(v => {
            const dist = distance2D(dronePosition.x, dronePosition.z, v.x, v.z);
            if (dist > MAX_SPAWN_DIST * 1.5) {
                this.scene.remove(v.group);
                v.ringMat.dispose();
                v.innerMat.dispose();
                v.beamMat.dispose();
                v.beamGeo.dispose();
                v.ring.geometry.dispose();
                v.inner.geometry.dispose();
                return false;
            }
            return true;
        });

        return null;
    }

    // Check if any violation is in range (for HUD prompt)
    hasViolationInRange() {
        return this.activeViolations.some(v => v.inRange);
    }

    trySpawn(dronePosition, neighborhoodManager) {
        const spots = neighborhoodManager.getUnusedViolationSpots(dronePosition, MIN_SPAWN_DIST, MAX_SPAWN_DIST);
        if (spots.length > 0) {
            const spot = spots[Math.floor(Math.random() * spots.length)];
            spot.used = true;
            this.spawnViolation(spot.x, spot.z);
        } else {
            const angle = Math.random() * Math.PI * 2;
            const dist = MIN_SPAWN_DIST + Math.random() * (MAX_SPAWN_DIST - MIN_SPAWN_DIST);
            const x = dronePosition.x + Math.cos(angle) * dist;
            const z = dronePosition.z + Math.sin(angle) * dist;
            this.spawnViolation(x, z);
        }
    }
}
