// Player drone - mesh, physics, chase camera

import * as THREE from 'three';
import { lerp, clamp } from './utils.js';

const DRONE_SPEED = 12;
const DRONE_ASCEND_SPEED = 6;
const DRONE_DESCEND_SPEED = 8;
const DRONE_ACCEL = 8;
const DRONE_DRAG = 4;
const MIN_ALTITUDE = 3;
const MAX_ALTITUDE = 40;
const CRUISE_ALTITUDE = 15;
const DRONE_TILT_MAX = 0.3;
const CAMERA_DISTANCE = 8;
const CAMERA_HEIGHT = 4;
const CAMERA_LERP = 0.08;

export class PlayerDrone {
    constructor(scene, camera) {
        this.scene = scene;
        this.camera = camera;
        this.position = new THREE.Vector3(0, 0.5, 0);
        this.velocity = new THREE.Vector3(0, 0, 0);
        this.cameraYaw = 0;
        this.rotorAngle = 0;
        this.stunTimer = 0;
        this.isLifting = false;
        this.liftoffTimer = 0;

        this.mesh = this.createMesh();
        this.mesh.rotation.order = 'YXZ'; // yaw first, then pitch/roll in local frame
        this.mesh.position.copy(this.position);
        scene.add(this.mesh);
    }

    createMesh() {
        const group = new THREE.Group();

        // Body
        const bodyGeo = new THREE.BoxGeometry(0.8, 0.15, 0.8);
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.6, roughness: 0.3 });
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        group.add(body);

        // Arms (4 diagonal)
        const armGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.7, 6);
        const armMat = new THREE.MeshStandardMaterial({ color: 0x444444 });
        const armPositions = [
            { x: 0.35, z: 0.35, rot: Math.PI / 4 },
            { x: -0.35, z: 0.35, rot: -Math.PI / 4 },
            { x: 0.35, z: -0.35, rot: -Math.PI / 4 },
            { x: -0.35, z: -0.35, rot: Math.PI / 4 },
        ];

        this.rotors = [];
        armPositions.forEach(({ x, z, rot }) => {
            const arm = new THREE.Mesh(armGeo, armMat);
            arm.position.set(x, 0.05, z);
            arm.rotation.z = Math.PI / 2;
            arm.rotation.y = rot;
            group.add(arm);

            // Rotor disc at arm tip
            const rotorGeo = new THREE.CircleGeometry(0.2, 8);
            const rotorMat = new THREE.MeshStandardMaterial({
                color: 0x666666,
                transparent: true,
                opacity: 0.6,
                side: THREE.DoubleSide
            });
            const rotor = new THREE.Mesh(rotorGeo, rotorMat);
            rotor.position.set(x * 1.4, 0.12, z * 1.4);
            rotor.rotation.x = -Math.PI / 2;
            group.add(rotor);
            this.rotors.push(rotor);
        });

        // Camera lens (bottom)
        const lensGeo = new THREE.SphereGeometry(0.08, 8, 8);
        const lensMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.9, roughness: 0.1 });
        const lens = new THREE.Mesh(lensGeo, lensMat);
        lens.position.set(0, -0.1, 0.2);
        group.add(lens);

        // LED light on top
        this.led = new THREE.PointLight(0x00ff00, 0.5, 3);
        this.led.position.set(0, 0.12, 0);
        group.add(this.led);

        // Small LED mesh
        const ledGeo = new THREE.SphereGeometry(0.04, 6, 6);
        const ledMat = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
        this.ledMesh = new THREE.Mesh(ledGeo, ledMat);
        this.ledMesh.position.set(0, 0.12, 0);
        group.add(this.ledMesh);

        return group;
    }

    startLiftoff() {
        this.isLifting = true;
        this.liftoffTimer = 0;
    }

    setAlertMode(alert) {
        const color = alert ? 0xff0000 : 0x00ff00;
        this.led.color.setHex(color);
        this.ledMesh.material.color.setHex(color);
    }

    stun() {
        this.stunTimer = 2.0;
    }

    get isStunned() {
        return this.stunTimer > 0;
    }

    update(dt, input) {
        // Spin rotors always
        this.rotorAngle += dt * 30;
        this.rotors.forEach(r => { r.rotation.z = this.rotorAngle; });

        // Liftoff phase
        if (this.isLifting) {
            this.liftoffTimer += dt;
            const t = clamp(this.liftoffTimer / 2.0, 0, 1);
            const eased = t * (2 - t); // easeOutQuad
            this.position.y = lerp(0.5, CRUISE_ALTITUDE, eased);
            this.mesh.position.copy(this.position);
            this.updateCamera(dt);
            if (t >= 1) {
                this.isLifting = false;
            }
            return false; // not ready for gameplay
        }

        // Stun
        if (this.stunTimer > 0) {
            this.stunTimer -= dt;
            // Wobble during stun
            this.mesh.rotation.z = Math.sin(Date.now() * 0.02) * 0.3;
            this.mesh.rotation.x = Math.cos(Date.now() * 0.015) * 0.2;
            // Drift downward slightly
            this.position.y = clamp(this.position.y - 2 * dt, MIN_ALTITUDE, MAX_ALTITUDE);
            this.mesh.position.copy(this.position);
            this.updateCamera(dt);
            return true;
        }

        // Normal flight — camera-relative movement
        // Camera forward = (sin(yaw), cos(yaw)), camera right = (cos(yaw), -sin(yaw))
        // W/Up = dz=-1 should go forward, D/Right = dx=1 should go right
        const sinYaw = Math.sin(this.cameraYaw);
        const cosYaw = Math.cos(this.cameraYaw);
        const targetVx = (-input.dx * cosYaw - input.dz * sinYaw) * DRONE_SPEED;
        const targetVz = (input.dx * sinYaw - input.dz * cosYaw) * DRONE_SPEED;

        // Smooth acceleration
        this.velocity.x += (targetVx - this.velocity.x) * DRONE_ACCEL * dt;
        this.velocity.z += (targetVz - this.velocity.z) * DRONE_ACCEL * dt;

        // Drag when no input
        if (Math.abs(input.dx) < 0.1 && Math.abs(input.dz) < 0.1) {
            this.velocity.x *= Math.exp(-DRONE_DRAG * dt);
            this.velocity.z *= Math.exp(-DRONE_DRAG * dt);
        }

        // Vertical
        if (input.ascend) {
            this.velocity.y += DRONE_ASCEND_SPEED * dt;
        } else if (input.descend) {
            this.velocity.y -= DRONE_DESCEND_SPEED * dt;
        } else {
            this.velocity.y *= Math.exp(-6 * dt); // hover damping
        }

        // Apply
        this.position.x += this.velocity.x * dt;
        this.position.z += this.velocity.z * dt;
        this.position.y = clamp(this.position.y + this.velocity.y * dt, MIN_ALTITUDE, MAX_ALTITUDE);

        // Yaw drone to face movement direction
        const speed = Math.sqrt(this.velocity.x * this.velocity.x + this.velocity.z * this.velocity.z);
        if (speed > 0.5) {
            const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
            // Smooth yaw rotation (handle wrapping)
            let diff = targetYaw - this.mesh.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            this.mesh.rotation.y += diff * 0.06;
        }

        // Tilt in drone's local frame (YXZ order: yaw applied first, so X/Z are local)
        const heading = this.mesh.rotation.y;
        const forwardSpeed = this.velocity.x * Math.sin(heading) + this.velocity.z * Math.cos(heading);
        const lateralSpeed = this.velocity.x * Math.cos(heading) - this.velocity.z * Math.sin(heading);
        this.mesh.rotation.x = lerp(this.mesh.rotation.x, forwardSpeed * 0.02, 0.1);
        this.mesh.rotation.z = lerp(this.mesh.rotation.z, -lateralSpeed * 0.02, 0.1);

        this.mesh.position.copy(this.position);
        this.updateCamera(dt);
        return true;
    }

    updateCamera(dt) {
        // Camera follows behind the drone's facing direction
        const speed = Math.sqrt(this.velocity.x * this.velocity.x + this.velocity.z * this.velocity.z);
        if (speed > 0.5) {
            const heading = Math.atan2(this.velocity.x, this.velocity.z);
            // Much faster camera follow so it stays behind the drone
            let diff = heading - this.cameraYaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            this.cameraYaw += diff * 0.08;
        }

        const camX = this.position.x - Math.sin(this.cameraYaw) * CAMERA_DISTANCE;
        const camY = this.position.y + CAMERA_HEIGHT;
        const camZ = this.position.z - Math.cos(this.cameraYaw) * CAMERA_DISTANCE;

        this.camera.position.lerp(new THREE.Vector3(camX, camY, camZ), 0.1);
        this.camera.lookAt(this.position.x, this.position.y, this.position.z);
    }

    getSpeed() {
        return Math.sqrt(this.velocity.x * this.velocity.x + this.velocity.z * this.velocity.z);
    }
}
