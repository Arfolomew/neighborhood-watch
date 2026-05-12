// AI Enemy Drones - patrol, detect, chase, stun

import * as THREE from 'three';
import { lerp, clamp, distance2D, randRange } from './utils.js';
import { spawnDestroyExplosion, updateExplosions as updateExplosionsFn } from './explosion.js';

const ENEMY_PATROL_SPEED = 5;
const ENEMY_CHASE_SPEED = 10;
const ENEMY_DETECT_RANGE = 25;
const ENEMY_DETECT_ANGLE = 60; // degrees
const ENEMY_CHASE_TIMEOUT = 8;
const ENEMY_STUN_RANGE = 1.5;
const ENEMY_SPAWN_RADIUS = 60;
const ENEMY_DESPAWN_RADIUS = 100;
const COMPOUND_BOUND = 175; // stay inside walls (walls at ±180)
const INITIAL_ENEMIES = 2;
const MAX_ENEMIES = 6;

// Reusable vectors — avoid per-frame allocations in hot loops
const _dir = new THREE.Vector3();
const _toDrone = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _moveVec = new THREE.Vector3();

// Shared enemy drone geometries + materials — created once
const _enemyBodyGeo = new THREE.BoxGeometry(0.9, 0.17, 0.9);
const _enemyBodyMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.7, roughness: 0.2 });
const _enemyArmGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.75, 6);
const _enemyArmMat = new THREE.MeshStandardMaterial({ color: 0x880000 });
const _enemyRotorGeo = new THREE.CircleGeometry(0.22, 8);
const _enemyRotorMat = new THREE.MeshStandardMaterial({ color: 0x880000, transparent: true, opacity: 0.5, side: THREE.DoubleSide });
const _enemyLedGeo = new THREE.SphereGeometry(0.05, 6, 6);
const _enemyLedMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });

export class EnemyManager {
    constructor(scene) {
        this.scene = scene;
        this.enemies = [];
        this.explosions = [];
        this.elapsedTime = 0;
        this.spawnTimer = 0;
        this.initialEnemies = INITIAL_ENEMIES;
        this.maxEnemies = MAX_ENEMIES;
        this.patrolSpeed = ENEMY_PATROL_SPEED;
        this.chaseSpeed = ENEMY_CHASE_SPEED;
    }

    configure(levelConfig) {
        this.initialEnemies = levelConfig.enemyCount.initial;
        this.maxEnemies = levelConfig.enemyCount.max;
        this.patrolSpeed = levelConfig.enemyPatrolSpeed || ENEMY_PATROL_SPEED;
        this.chaseSpeed = levelConfig.enemyChaseSpeed || ENEMY_CHASE_SPEED;
        this.basePatrolSpeed = this.patrolSpeed;
        this.baseChaseSpeed = this.chaseSpeed;
        this.aggressionLevel = 0;
        this.detectRangeBonus = 0;
        this.chaseTimeoutBonus = 0;
    }

    // Called each time a tower is destroyed — enemies get angrier
    escalate(towersDestroyed) {
        this.aggressionLevel = towersDestroyed;
        this.patrolSpeed = this.basePatrolSpeed + towersDestroyed * 1;
        this.chaseSpeed = this.baseChaseSpeed + towersDestroyed * 1.5;
        this.detectRangeBonus = towersDestroyed * 5;
        this.chaseTimeoutBonus = towersDestroyed * 2;

        for (const enemy of this.enemies) {
            if (enemy.state === 'patrol') {
                enemy.state = 'chasing';
                enemy.chaseTimer = ENEMY_CHASE_TIMEOUT + this.chaseTimeoutBonus;
            }
        }
    }

    // Kill-based aggression — called every frame from main.js
    updateAggression(totalKills) {
        if (!this.basePatrolSpeed) return; // not configured yet
        let tier = 0;
        if (totalKills >= 30) tier = 3;
        else if (totalKills >= 20) tier = 2;
        else if (totalKills >= 10) tier = 1;

        if (tier === this._lastTier) return;
        this._lastTier = tier;

        const speedMult = [1, 1.2, 1.4, 1.6][tier];
        const maxBonus = [0, 1, 2, 3][tier];
        const detectBonus = [0, 10, 15, 20][tier];
        const timeoutReduction = [0, 1, 2, 3][tier];

        this.chaseSpeed = this.baseChaseSpeed * speedMult;
        this.patrolSpeed = this.basePatrolSpeed * (1 + tier * 0.15);
        this.maxEnemies = MAX_ENEMIES + maxBonus;
        this.detectRangeBonus = (this.detectRangeBonus || 0) + detectBonus;
        this.chaseTimeoutBonus = Math.max(0, (this.chaseTimeoutBonus || 0) - timeoutReduction);
    }

    getTargetCount() {
        return Math.min(this.initialEnemies + Math.floor(this.elapsedTime / 60), this.maxEnemies);
    }

    createEnemyMesh() {
        const group = new THREE.Group();

        // Body - red/black scheme (shared geo+mat)
        const body = new THREE.Mesh(_enemyBodyGeo, _enemyBodyMat);
        group.add(body);

        // Arms + rotors (shared geo+mat)
        const rotors = [];

        const armPositions = [
            { x: 0.4, z: 0.4 }, { x: -0.4, z: 0.4 },
            { x: 0.4, z: -0.4 }, { x: -0.4, z: -0.4 },
        ];

        armPositions.forEach(({ x, z }) => {
            const arm = new THREE.Mesh(_enemyArmGeo, _enemyArmMat);
            arm.position.set(x, 0.05, z);
            arm.rotation.z = Math.PI / 2;
            group.add(arm);

            const rotor = new THREE.Mesh(_enemyRotorGeo, _enemyRotorMat);
            rotor.position.set(x * 1.5, 0.13, z * 1.5);
            rotor.rotation.x = -Math.PI / 2;
            group.add(rotor);
            rotors.push(rotor);
        });

        // Red LED (mesh only — no PointLight for performance)
        const ledMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
        const ledMesh = new THREE.Mesh(_enemyLedGeo, ledMat);
        ledMesh.position.set(0, 0.15, 0);
        group.add(ledMesh);

        group.scale.set(1.2, 1.2, 1.2);

        return { group, rotors, ledMat };
    }

    spawnEnemy(dronePosition) {
        const angle = Math.random() * Math.PI * 2;
        const dist = ENEMY_SPAWN_RADIUS + Math.random() * 20;
        let x = dronePosition.x + Math.cos(angle) * dist;
        let z = dronePosition.z + Math.sin(angle) * dist;
        // Clamp within compound walls
        x = clamp(x, -COMPOUND_BOUND, COMPOUND_BOUND);
        z = clamp(z, -COMPOUND_BOUND, COMPOUND_BOUND);
        const y = randRange(8, 20);

        const { group, rotors, ledMat } = this.createEnemyMesh();
        group.position.set(x, y, z);
        this.scene.add(group);

        const enemy = {
            mesh: group,
            rotors,
            ledMat,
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
            clamp(cx + randRange(-30, 30), -COMPOUND_BOUND, COMPOUND_BOUND),
            randRange(8, 18),
            clamp(cz + randRange(-30, 30), -COMPOUND_BOUND, COMPOUND_BOUND)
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
                    this.moveToward(enemy, enemy.patrolTarget, this.patrolSpeed * 0.5, dt);
                    break;
            }

            enemy.mesh.position.copy(enemy.position);

            // Visual tilt
            enemy.mesh.rotation.z = lerp(enemy.mesh.rotation.z, -enemy.velocity.x * 0.03, 0.1);
            enemy.mesh.rotation.x = lerp(enemy.mesh.rotation.x, enemy.velocity.z * 0.03, 0.1);

            // LED pulse when chasing (color flash instead of PointLight)
            if (enemy.state === 'chasing') {
                const pulse = 0.5 + Math.sin(Date.now() * 0.01) * 0.5;
                enemy.ledMat.color.setRGB(1, pulse * 0.3, 0);
            } else {
                enemy.ledMat.color.setRGB(1, 0, 0);
            }
        }

        return playerStunned;
    }

    updatePatrol(enemy, dt, dronePosition) {
        // Move toward patrol target
        this.moveToward(enemy, enemy.patrolTarget, this.patrolSpeed, dt);

        // Check if reached target
        const dist = enemy.position.distanceTo(enemy.patrolTarget);
        if (dist < 3) {
            enemy.patrolTarget = this.randomPatrolTarget(enemy.position.x, enemy.position.z);
        }

        // Detection check
        const distToDrone = distance2D(enemy.position.x, enemy.position.z, dronePosition.x, dronePosition.z);
        const detectRange = ENEMY_DETECT_RANGE + this.elapsedTime * 0.02 + (this.detectRangeBonus || 0);

        if (distToDrone < detectRange) {
            // Check angle (forward cone)
            _toDrone.subVectors(dronePosition, enemy.position).normalize();
            _forward.set(
                Math.sin(enemy.mesh.rotation.y),
                0,
                Math.cos(enemy.mesh.rotation.y)
            );

            // Simplified: if velocity exists use it as forward
            if (enemy.velocity.lengthSq() > 0.1) {
                _forward.copy(enemy.velocity).normalize();
            }

            const angle = _forward.angleTo(_toDrone) * (180 / Math.PI);
            if (angle < ENEMY_DETECT_ANGLE / 2 || distToDrone < 10) {
                enemy.state = 'chasing';
                enemy.chaseTimer = ENEMY_CHASE_TIMEOUT + (this.chaseTimeoutBonus || 0);
            }
        }
    }

    updateChase(enemy, dt, dronePosition) {
        const speed = this.chaseSpeed + this.elapsedTime * 0.01;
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
        _dir.subVectors(target, enemy.position);
        const dist = _dir.length();
        if (dist > 0.1) {
            _dir.normalize().multiplyScalar(speed);
            enemy.velocity.lerp(_dir, 4 * dt);
        }
        _moveVec.copy(enemy.velocity).multiplyScalar(dt);
        enemy.position.add(_moveVec);
        // Keep inside compound
        enemy.position.x = clamp(enemy.position.x, -COMPOUND_BOUND, COMPOUND_BOUND);
        enemy.position.z = clamp(enemy.position.z, -COMPOUND_BOUND, COMPOUND_BOUND);
    }

    spawnExplosion(position) {
        spawnDestroyExplosion(this.scene, position, this.explosions, 'small');
    }

    updateExplosions(dt) {
        updateExplosionsFn(this.scene, this.explosions, dt);
    }

    // Reuse array to avoid per-frame allocations
    getEnemyPositions() {
        if (!this._posCache) this._posCache = [];
        const cache = this._posCache;
        while (cache.length < this.enemies.length) cache.push({});
        cache.length = this.enemies.length;
        for (let i = 0; i < this.enemies.length; i++) {
            const e = this.enemies[i];
            cache[i].x = e.position.x;
            cache[i].z = e.position.z;
            cache[i].state = e.state;
        }
        return cache;
    }
}
