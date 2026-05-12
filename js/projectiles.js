// Projectile system — pooled meshes, zero scene.add/remove during gameplay

import * as THREE from 'three';

const PROJECTILE_SPEED = 60;
const PROJECTILE_LIFETIME = 1.5;
const PROJECTILE_SIZE = 0.15;
const POOL_SIZE = 20; // max simultaneous projectiles

// Shared geometry and material
const projectileGeo = new THREE.SphereGeometry(PROJECTILE_SIZE, 4, 4);
const projectileMat = new THREE.MeshBasicMaterial({ color: 0x00ffcc });

export class ProjectileManager {
    constructor(scene) {
        this.scene = scene;

        // Pre-allocate all projectile meshes into the scene (hidden)
        this.slots = [];
        for (let i = 0; i < POOL_SIZE; i++) {
            const mesh = new THREE.Mesh(projectileGeo, projectileMat);
            mesh.visible = false;
            mesh.layers.set(1);
            scene.add(mesh);
            this.slots.push({
                mesh,
                position: new THREE.Vector3(),
                velocity: new THREE.Vector3(),
                age: 0,
                active: false,
            });
        }

        // Reusable arrays — never re-allocated
        this._activeList = [];
        this._positionList = [];
    }

    fire(origin, direction) {
        // Find a free slot
        let slot = null;
        for (let i = 0; i < POOL_SIZE; i++) {
            if (!this.slots[i].active) {
                slot = this.slots[i];
                break;
            }
        }
        if (!slot) return; // pool full, drop the shot

        slot.active = true;
        slot.age = 0;
        slot.position.copy(origin);
        slot.velocity.copy(direction).normalize().multiplyScalar(PROJECTILE_SPEED);
        slot.mesh.position.copy(origin);
        slot.mesh.visible = true;
    }

    update(dt) {
        const list = this._activeList;
        list.length = 0;

        for (let i = 0; i < POOL_SIZE; i++) {
            const s = this.slots[i];
            if (!s.active) continue;

            s.age += dt;
            if (s.age >= PROJECTILE_LIFETIME) {
                s.active = false;
                s.mesh.visible = false;
                continue;
            }

            s.position.addScaledVector(s.velocity, dt);
            s.mesh.position.copy(s.position);

            list.push(s);
        }

        return list;
    }

    // Get current active projectiles without moving them
    getPositions() {
        const list = this._positionList;
        list.length = 0;
        for (let i = 0; i < POOL_SIZE; i++) {
            if (this.slots[i].active) {
                list.push(this.slots[i]);
            }
        }
        return list;
    }

    // Deactivate a projectile slot directly (no splice, no scene.remove)
    removeProjectile(slot) {
        slot.active = false;
        slot.mesh.visible = false;
    }

    dispose() {
        for (let i = 0; i < POOL_SIZE; i++) {
            this.slots[i].active = false;
            this.slots[i].mesh.visible = false;
        }
    }
}
