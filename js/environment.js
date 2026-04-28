// Environment - lighting, sky, fog, ground

import * as THREE from 'three';

export class Environment {
    constructor(scene) {
        this.scene = scene;
        this.setup();
    }

    setup() {
        // Sky color
        this.scene.background = new THREE.Color(0x87CEEB);

        // Fog to hide chunk edges
        this.scene.fog = new THREE.Fog(0x87CEEB, 80, 200);

        // Hemisphere light (sky + ground bounce)
        const hemi = new THREE.HemisphereLight(0x87CEEB, 0x3E5E14, 0.6);
        this.scene.add(hemi);

        // Overdriven directional sun
        this.sun = new THREE.DirectionalLight(0xFFF4D6, 1.5);
        this.sun.position.set(50, 30, 30);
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

        // Ambient fill
        const ambient = new THREE.AmbientLight(0xffffff, 0.3);
        this.scene.add(ambient);

        // Ground plane (follows drone so it never runs out)
        const groundGeo = new THREE.PlaneGeometry(2000, 2000);
        const groundMat = new THREE.MeshLambertMaterial({ color: 0x4a8c3f, fog: false });
        this.ground = new THREE.Mesh(groundGeo, groundMat);
        this.ground.rotation.x = -Math.PI / 2;
        this.ground.position.y = -0.01;
        this.ground.receiveShadow = true;
        this.scene.add(this.ground);
    }

    update(dt, dronePosition) {
        // Move shadow camera to follow drone
        this.sun.position.set(
            dronePosition.x + 50,
            30,
            dronePosition.z + 30
        );
        this.sun.target.position.set(dronePosition.x, 0, dronePosition.z);
        this.sun.target.updateMatrixWorld();

        // Keep ground centered under drone
        this.ground.position.x = dronePosition.x;
        this.ground.position.z = dronePosition.z;
    }
}
