// AI Enemy Drones - patrol, detect, chase, stun

import * as THREE from 'three';
import { lerp, clamp, distance2D, randRange } from './utils.js';

// Explosion particle pool
const EXPLOSION_PARTICLE_COUNT = 20;
const SMOKE_PARTICLE_COUNT = 8;

const ENEMY_PATROL_SPEED = 5;
const ENEMY_CHASE_SPEED = 10;
const ENEMY_DETECT_RANGE = 25;
const ENEMY_DETECT_ANGLE = 60; // degrees
const ENEMY_CHASE_TIMEOUT = 8;
const ENEMY_STUN_RANGE = 1.5;
const ENEMY_SPAWN_RADIUS = 60;
const ENEMY_DESPAWN_RADIUS = 100;
const INITIAL_ENEMIES = 2;
const MAX_ENEMIES = 6;

export class EnemyManager {
    constructor(scene) {
        this.scene = scene;
        this.enemies = [];
        this.explosions = [];
        this.elapsedTime = 0;
        this.spawnTimer = 0;
    }

    getTargetCount() {
        return Math.min(INITIAL_ENEMIES + Math.floor(this.elapsedTime / 60), MAX_ENEMIES);
    }

    createEnemyMesh() {
        const group = new THREE.Group();

        // Body - red/black scheme
        const bodyGeo = new THREE.BoxGeometry(0.9, 0.17, 0.9);
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.7, roughness: 0.2 });
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        group.add(body);

        // Arms + rotors
        const armGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.75, 6);
        const armMat = new THREE.MeshStandardMaterial({ color: 0x880000 });
        const rotors = [];

        const armPositions = [
            { x: 0.4, z: 0.4 }, { x: -0.4, z: 0.4 },
            { x: 0.4, z: -0.4 }, { x: -0.4, z: -0.4 },
        ];

        armPositions.forEach(({ x, z }) => {
            const arm = new THREE.Mesh(armGeo, armMat);
            arm.position.set(x, 0.05, z);
            arm.rotation.z = Math.PI / 2;
            group.add(arm);

            const rotorGeo = new THREE.CircleGeometry(0.22, 8);
            const rotorMat = new THREE.MeshStandardMaterial({
                color: 0x880000, transparent: true, opacity: 0.5, side: THREE.DoubleSide
            });
            const rotor = new THREE.Mesh(rotorGeo, rotorMat);
            rotor.position.set(x * 1.5, 0.13, z * 1.5);
            rotor.rotation.x = -Math.PI / 2;
            group.add(rotor);
            rotors.push(rotor);
        });

        // Red LED
        const led = new THREE.PointLight(0xff0000, 0.8, 5);
        led.position.set(0, 0.15, 0);
        group.add(led);

        const ledGeo = new THREE.SphereGeometry(0.05, 6, 6);
        const ledMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
        const ledMesh = new THREE.Mesh(ledGeo, ledMat);
        ledMesh.position.set(0, 0.15, 0);
        group.add(ledMesh);

        group.scale.set(1.2, 1.2, 1.2);

        return { group, rotors, led };
    }

    spawnEnemy(dronePosition) {
        const angle = Math.random() * Math.PI * 2;
        const dist = ENEMY_SPAWN_RADIUS + Math.random() * 20;
        const x = dronePosition.x + Math.cos(angle) * dist;
        const z = dronePosition.z + Math.sin(angle) * dist;
        const y = randRange(8, 20);

        const { group, rotors, led } = this.createEnemyMesh();
        group.position.set(x, y, z);
        this.scene.add(group);

        const enemy = {
            mesh: group,
            rotors,
            led,
            position: new THREE.Vector3(x, y, z),
            velocity: new THREE.Vector3(0, 0, 0),
            state: 'patrol', // patrol | chasing | cooldown
            patrolTarget: this.randomPatrolTarget(x, z),
            chaseTimer: 0,
            cooldownTimer: 0,
            rotorAngle: 0,
        };

        this.enemies.push(enemy);
    }

    randomPatrolTarget(cx, cz) {
        return new THREE.Vector3(
            cx + randRange(-30, 30),
            randRange(8, 18),
            cz + randRange(-30, 30)
        );
    }

    update(dt, dronePosition) {
        this.elapsedTime += dt;

        // Spawn management
        const targetCount = this.getTargetCount();
        this.spawnTimer += dt;
        if (this.spawnTimer > 5 && this.enemies.length < targetCount) {
            this.spawnTimer = 0;
            this.spawnEnemy(dronePosition);
        }

        let playerStunned = false;

        for (let i = this.enemies.length - 1; i >= 0; i--) {
            const enemy = this.enemies[i];

            // Spin rotors
            enemy.rotorAngle += dt * 25;
            enemy.rotors.forEach(r => { r.rotation.z = enemy.rotorAngle; });

            // Despawn if too far
            const distToDrone = distance2D(enemy.position.x, enemy.position.z, dronePosition.x, dronePosition.z);
            if (distToDrone > ENEMY_DESPAWN_RADIUS) {
                this.scene.remove(enemy.mesh);
                this.enemies.splice(i, 1);
                continue;
            }

            switch (enemy.state) {
                case 'patrol':
                    this.updatePatrol(enemy, dt, dronePosition);
                    break;
                case 'chasing':
                    if (this.updateChase(enemy, dt, dronePosition)) {
                        playerStunned = true;
                    }
                    break;
                case 'cooldown':
                    enemy.cooldownTimer -= dt;
                    if (enemy.cooldownTimer <= 0) {
                        enemy.state = 'patrol';
                        enemy.patrolTarget = this.randomPatrolTarget(enemy.position.x, enemy.position.z);
                    }
                    this.moveToward(enemy, enemy.patrolTarget, ENEMY_PATROL_SPEED * 0.5, dt);
                    break;
            }

            enemy.mesh.position.copy(enemy.position);

            // Visual tilt
            enemy.mesh.rotation.z = lerp(enemy.mesh.rotation.z, -enemy.velocity.x * 0.03, 0.1);
            enemy.mesh.rotation.x = lerp(enemy.mesh.rotation.x, enemy.velocity.z * 0.03, 0.1);

            // LED pulse when chasing
            if (enemy.state === 'chasing') {
                enemy.led.intensity = 0.5 + Math.sin(Date.now() * 0.01) * 0.5;
            } else {
                enemy.led.intensity = 0.3;
            }
        }

        return playerStunned;
    }

    updatePatrol(enemy, dt, dronePosition) {
        // Move toward patrol target
        this.moveToward(enemy, enemy.patrolTarget, ENEMY_PATROL_SPEED, dt);

        // Check if reached target
        const dist = enemy.position.distanceTo(enemy.patrolTarget);
        if (dist < 3) {
            enemy.patrolTarget = this.randomPatrolTarget(enemy.position.x, enemy.position.z);
        }

        // Detection check
        const distToDrone = distance2D(enemy.position.x, enemy.position.z, dronePosition.x, dronePosition.z);
        const detectRange = ENEMY_DETECT_RANGE + this.elapsedTime * 0.02; // slowly increases

        if (distToDrone < detectRange) {
            // Check angle (forward cone)
            const toDrone = new THREE.Vector3().subVectors(dronePosition, enemy.position).normalize();
            const forward = new THREE.Vector3(
                Math.sin(enemy.mesh.rotation.y),
                0,
                Math.cos(enemy.mesh.rotation.y)
            ).normalize();

            // Simplified: if velocity exists use it as forward
            if (enemy.velocity.lengthSq() > 0.1) {
                forward.copy(enemy.velocity).normalize();
            }

            const angle = forward.angleTo(toDrone) * (180 / Math.PI);
            if (angle < ENEMY_DETECT_ANGLE / 2 || distToDrone < 10) {
                enemy.state = 'chasing';
                enemy.chaseTimer = ENEMY_CHASE_TIMEOUT;
            }
        }
    }

    updateChase(enemy, dt, dronePosition) {
        const speed = ENEMY_CHASE_SPEED + this.elapsedTime * 0.01;
        this.moveToward(enemy, dronePosition, speed, dt);

        enemy.chaseTimer -= dt;
        if (enemy.chaseTimer <= 0) {
            enemy.state = 'cooldown';
            enemy.cooldownTimer = 5;
            return false;
        }

        // Collision check
        const dist = enemy.position.distanceTo(dronePosition);
        if (dist < ENEMY_STUN_RANGE) {
            // Hit! Spawn explosion at enemy position, destroy enemy
            this.spawnExplosion(enemy.position.clone());
            this.scene.remove(enemy.mesh);
            const idx = this.enemies.indexOf(enemy);
            if (idx !== -1) this.enemies.splice(idx, 1);
            return true;
        }

        // Break chase if too far
        const distXZ = distance2D(enemy.position.x, enemy.position.z, dronePosition.x, dronePosition.z);
        if (distXZ > ENEMY_DETECT_RANGE * 2) {
            enemy.state = 'cooldown';
            enemy.cooldownTimer = 3;
        }

        return false;
    }

    moveToward(enemy, target, speed, dt) {
        const dir = new THREE.Vector3().subVectors(target, enemy.position);
        const dist = dir.length();
        if (dist > 0.1) {
            dir.normalize().multiplyScalar(speed);
            enemy.velocity.lerp(dir, 4 * dt);
        }
        enemy.position.add(enemy.velocity.clone().multiplyScalar(dt));
    }

    spawnExplosion(position) {
        const group = new THREE.Group();
        group.position.copy(position);
        this.scene.add(group);

        const particles = [];

        // Grey smoke puff — tiny particles
        const totalParticles = EXPLOSION_PARTICLE_COUNT + SMOKE_PARTICLE_COUNT;
        for (let i = 0; i < totalParticles; i++) {
            const size = 0.04 + Math.random() * 0.08;
            const geo = new THREE.SphereGeometry(size, 5, 5);
            const mat = new THREE.MeshBasicMaterial({ color: 0x999999, transparent: true, opacity: 0.5 });
            const mesh = new THREE.Mesh(geo, mat);
            const vel = new THREE.Vector3(
                (Math.random() - 0.5) * 4,
                1 + Math.random() * 4,
                (Math.random() - 0.5) * 4
            );
            group.add(mesh);
            particles.push({ mesh, vel, life: 0.5 + Math.random() * 0.8, age: 0, type: 'smoke' });
        }

        // Subtle flash
        const flash = new THREE.PointLight(0xaaaaaa, 2, 8);
        group.add(flash);

        this.explosions.push({ group, particles, flash, age: 0, maxLife: 2.0 });
    }

    updateExplosions(dt) {
        for (let i = this.explosions.length - 1; i >= 0; i--) {
            const exp = this.explosions[i];
            exp.age += dt;

            // Fade flash quickly
            exp.flash.intensity = Math.max(0, 3 - exp.age * 10);

            // Update particles
            for (const p of exp.particles) {
                p.age += dt;
                p.mesh.position.add(p.vel.clone().multiplyScalar(dt));
                p.vel.y -= 3 * dt; // gravity

                const lifeRatio = p.age / p.life;
                p.mesh.material.opacity = Math.max(0, 1 - lifeRatio);

                if (p.type === 'smoke') {
                    // Smoke grows as it rises
                    const scale = 1 + lifeRatio * 2;
                    p.mesh.scale.set(scale, scale, scale);
                    p.vel.y += 2 * dt; // buoyancy counteracts gravity
                }
            }

            // Remove when done
            if (exp.age >= exp.maxLife) {
                this.scene.remove(exp.group);
                exp.particles.forEach(p => {
                    p.mesh.geometry.dispose();
                    p.mesh.material.dispose();
                });
                this.explosions.splice(i, 1);
            }
        }
    }

    getEnemyPositions() {
        return this.enemies.map(e => ({ x: e.position.x, z: e.position.z, state: e.state }));
    }
}
