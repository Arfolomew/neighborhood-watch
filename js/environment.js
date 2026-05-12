// Environment - lighting, sky, fog, ground

import * as THREE from 'three';
import { lerp } from './utils.js';

export class Environment {
    constructor(scene) {
        this.scene = scene;
        this.liberationProgress = 0;
        this.targetLiberation = 0;
        this.setup();
    }

    setup() {
        // Clear blue sky
        this.scene.background = new THREE.Color(0x87CEEB);

        // Fog — pushed out far enough to see the skyline cylinder
        this.scene.fog = new THREE.Fog(0xC8D8E8, 100, 320);

        // Hemisphere light — bright sky + warm ground bounce
        this.hemi = new THREE.HemisphereLight(0xB1E1FF, 0xB97A20, 1.2);
        this.scene.add(this.hemi);

        // Main sun — bright warm directional
        this.sun = new THREE.DirectionalLight(0xFFEED5, 2.5);
        this.sun.position.set(40, 25, 30);
        this.sun.castShadow = true;
        this.sun.shadow.mapSize.set(2048, 2048);
        this.sun.shadow.camera.near = 1;
        this.sun.shadow.camera.far = 150;
        this.sun.shadow.camera.left = -60;
        this.sun.shadow.camera.right = 60;
        this.sun.shadow.camera.top = 60;
        this.sun.shadow.camera.bottom = -60;
        this.sun.shadow.bias = -0.001;
        this.scene.add(this.sun);

        // Cool fill from opposite side
        this.fill = new THREE.DirectionalLight(0x6688CC, 0.6);
        this.fill.position.set(-30, 10, -20);
        this.scene.add(this.fill);

        // Ground plane
        const groundGeo = new THREE.PlaneGeometry(4000, 4000);
        this.groundMat = new THREE.MeshStandardMaterial({
            color: 0x66BB6A,
            flatShading: true,
            roughness: 0.9,
        });
        this.ground = new THREE.Mesh(groundGeo, this.groundMat);
        this.ground.rotation.x = -Math.PI / 2;
        this.ground.position.y = -0.01;
        this.ground.receiveShadow = true;
        this.scene.add(this.ground);
    }

    setLiberationProgress(pct) {
        this.targetLiberation = pct;
    }

    update(dt, dronePosition) {
        this.liberationProgress = lerp(this.liberationProgress, this.targetLiberation, dt * 2);

        // Move shadow camera to follow drone
        this.sun.position.set(
            dronePosition.x + 40,
            25,
            dronePosition.z + 30
        );
        this.sun.target.position.set(dronePosition.x, 0, dronePosition.z);
        this.sun.target.updateMatrixWorld();
    }
}
