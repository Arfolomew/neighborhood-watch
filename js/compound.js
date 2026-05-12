// Walled compound — stone walls, barbed wire, guard towers, locked gates
import * as THREE from 'three';

const HALF = 180; // compound extends ±180 from origin (8×8 chunks at 45 each)
const WALL_HEIGHT = 8;
const WALL_THICK = 2;
const GATE_HALF = 7; // gate gap ±7 (14 units wide)
const TOWER_SIZE = 6;
const TOWER_HEIGHT = 12;

const _tLoader = new THREE.TextureLoader();

// Shared materials — created once, reused everywhere
const _wallMat = new THREE.MeshStandardMaterial({ color: 0x777777, flatShading: true, roughness: 0.9, metalness: 0.1 });
const _wireMat = new THREE.MeshStandardMaterial({ color: 0x333333, flatShading: true, roughness: 0.4, metalness: 0.6 });
const _darkMat = new THREE.MeshStandardMaterial({ color: 0x444444, flatShading: true, roughness: 0.8, metalness: 0.2 });
const _darkMat2 = new THREE.MeshStandardMaterial({ color: 0x555555, flatShading: true, roughness: 0.8, metalness: 0.2 });

function wallMat() { return _wallMat; }
function wireMat() { return _wireMat; }
function darkMat(color = 0x444444) { return color === 0x555555 ? _darkMat2 : _darkMat; }

export class Compound {
    constructor(scene) {
        this.group = new THREE.Group();
        this.buildWalls();
        this.buildBarbedWire();
        this.buildGuardTowers();
        this.buildGates();
        scene.add(this.group);
    }

    buildWalls() {
        const segLen = HALF - GATE_HALF; // length of each wall segment

        // North wall (z = -HALF): runs along X, thin in Z
        this.addWallSeg(-(GATE_HALF + segLen / 2), -HALF, segLen, WALL_THICK);
        this.addWallSeg((GATE_HALF + segLen / 2), -HALF, segLen, WALL_THICK);

        // South wall (z = +HALF): runs along X, thin in Z
        this.addWallSeg(-(GATE_HALF + segLen / 2), HALF, segLen, WALL_THICK);
        this.addWallSeg((GATE_HALF + segLen / 2), HALF, segLen, WALL_THICK);

        // West wall (x = -HALF): thin in X, runs along Z
        this.addWallSeg(-HALF, -(GATE_HALF + segLen / 2), WALL_THICK, segLen);
        this.addWallSeg(-HALF, (GATE_HALF + segLen / 2), WALL_THICK, segLen);

        // East wall (x = +HALF): thin in X, runs along Z
        this.addWallSeg(HALF, -(GATE_HALF + segLen / 2), WALL_THICK, segLen);
        this.addWallSeg(HALF, (GATE_HALF + segLen / 2), WALL_THICK, segLen);
    }

    addWallSeg(x, z, sizeX, sizeZ) {
        const geo = new THREE.BoxGeometry(sizeX, WALL_HEIGHT, sizeZ);
        const mesh = new THREE.Mesh(geo, wallMat());
        mesh.position.set(x, WALL_HEIGHT / 2, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
    }

    buildBarbedWire() {
        const wMat = wireMat();
        const wireGeo = new THREE.CylinderGeometry(0.04, 0.04, 1, 4);
        wireGeo.rotateZ(Math.PI / 2);
        const crossGeo = new THREE.BoxGeometry(0.04, 0.7, 0.04);
        const segLen = HALF - GATE_HALF;
        const wireStrandGeo = new THREE.CylinderGeometry(0.03, 0.03, segLen, 4); // shared for all wire strands

        const sides = [
            { start: [-HALF, -HALF], end: [HALF, -HALF], axis: 'x' }, // North
            { start: [-HALF, HALF], end: [HALF, HALF], axis: 'x' },   // South
            { start: [-HALF, -HALF], end: [-HALF, HALF], axis: 'z' }, // West
            { start: [HALF, -HALF], end: [HALF, HALF], axis: 'z' },   // East
        ];

        for (const side of sides) {
            const isX = side.axis === 'x';
            const len = isX ? (side.end[0] - side.start[0]) : (side.end[1] - side.start[1]);
            const steps = Math.floor(Math.abs(len) / 8);

            for (let row = 0; row < 3; row++) {
                const y = WALL_HEIGHT + 0.3 + row * 0.35;

                for (let i = 0; i <= steps; i++) {
                    const t = i / steps;
                    const px = isX ? side.start[0] + t * len : side.start[0];
                    const pz = isX ? side.start[1] : side.start[1] + t * len;

                    // Skip gate gap area
                    if (isX && Math.abs(px) < GATE_HALF + 1) continue;
                    if (!isX && Math.abs(pz) < GATE_HALF + 1) continue;

                    // X-cross supports
                    if (row === 1) {
                        const c1 = new THREE.Mesh(crossGeo, wMat);
                        c1.position.set(px, y, pz);
                        c1.rotation.set(isX ? Math.PI / 4 : 0, 0, isX ? 0 : Math.PI / 4);
                        this.group.add(c1);

                        const c2 = new THREE.Mesh(crossGeo, wMat);
                        c2.position.set(px, y, pz);
                        c2.rotation.set(isX ? -Math.PI / 4 : 0, 0, isX ? 0 : -Math.PI / 4);
                        this.group.add(c2);
                    }
                }

                // Wire strands — long cylinders per segment (shared geo)
                const wireL = new THREE.Mesh(wireStrandGeo, wMat);
                if (isX) {
                    wireL.rotation.z = Math.PI / 2;
                    wireL.position.set(-(GATE_HALF + segLen / 2), y, side.start[1]);
                } else {
                    wireL.rotation.x = Math.PI / 2;
                    wireL.position.set(side.start[0], y, -(GATE_HALF + segLen / 2));
                }
                this.group.add(wireL);

                // Right segment
                const wireR = new THREE.Mesh(wireStrandGeo, wMat);
                if (isX) {
                    wireR.rotation.z = Math.PI / 2;
                    wireR.position.set((GATE_HALF + segLen / 2), y, side.start[1]);
                } else {
                    wireR.rotation.x = Math.PI / 2;
                    wireR.position.set(side.start[0], y, (GATE_HALF + segLen / 2));
                }
                this.group.add(wireR);
            }
        }
    }

    buildGuardTowers() {
        const corners = [
            [-HALF, -HALF], [HALF, -HALF],
            [-HALF, HALF], [HALF, HALF]
        ];
        const wm = wallMat();
        const dm = darkMat();

        for (const [cx, cz] of corners) {
            const tower = new THREE.Group();
            tower.position.set(cx, 0, cz);

            // Base
            const base = new THREE.Mesh(new THREE.BoxGeometry(TOWER_SIZE, TOWER_HEIGHT, TOWER_SIZE), wm);
            base.position.y = TOWER_HEIGHT / 2;
            base.castShadow = true;
            tower.add(base);

            // Platform overhang
            const platform = new THREE.Mesh(new THREE.BoxGeometry(TOWER_SIZE + 2, 0.4, TOWER_SIZE + 2), dm);
            platform.position.y = TOWER_HEIGHT;
            tower.add(platform);

            // Guard booth (glass-ish)
            const booth = new THREE.Mesh(
                new THREE.BoxGeometry(TOWER_SIZE - 1, 3, TOWER_SIZE - 1),
                new THREE.MeshStandardMaterial({ color: 0x556666, flatShading: true, roughness: 0.3, metalness: 0.4, transparent: true, opacity: 0.7 })
            );
            booth.position.y = TOWER_HEIGHT + 1.5;
            tower.add(booth);

            // Roof
            const roof = new THREE.Mesh(new THREE.ConeGeometry(4.5, 2.5, 4), dm);
            roof.position.y = TOWER_HEIGHT + 3.5;
            roof.rotation.y = Math.PI / 4;
            tower.add(roof);

            // Searchlight beam — cone pointing inward toward center
            const beamGeo = new THREE.ConeGeometry(3, 20, 8, 1, true);
            const beamMat = new THREE.MeshBasicMaterial({
                color: 0xFFDD44, transparent: true, opacity: 0.08,
                side: THREE.DoubleSide, depthWrite: false
            });
            const beam = new THREE.Mesh(beamGeo, beamMat);
            beam.position.y = TOWER_HEIGHT + 1;

            // Angle beam toward center
            const angleX = cz > 0 ? -0.6 : 0.6;
            const angleZ = cx > 0 ? 0.6 : -0.6;
            beam.rotation.x = angleX;
            beam.rotation.z = angleZ;
            tower.add(beam);

            // Searchlight bulb
            const bulb = new THREE.Mesh(
                new THREE.SphereGeometry(0.3, 6, 6),
                new THREE.MeshBasicMaterial({ color: 0xFFDD44 })
            );
            bulb.position.y = TOWER_HEIGHT + 2;
            tower.add(bulb);

            // Point light for glow
            const light = new THREE.PointLight(0xFFDD44, 1, 30);
            light.position.y = TOWER_HEIGHT + 2;
            tower.add(light);

            // Window slits
            const slitGeo = new THREE.BoxGeometry(2, 0.4, 0.3);
            const slitMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
            for (let face = 0; face < 4; face++) {
                for (let s = 0; s < 2; s++) {
                    const slit = new THREE.Mesh(slitGeo, slitMat);
                    const h = TOWER_HEIGHT * 0.4 + s * 3;
                    const offset = TOWER_SIZE / 2 + 0.05;
                    if (face === 0) { slit.position.set(0, h, offset); }
                    else if (face === 1) { slit.position.set(0, h, -offset); }
                    else if (face === 2) { slit.position.set(offset, h, 0); slit.rotation.y = Math.PI / 2; }
                    else { slit.position.set(-offset, h, 0); slit.rotation.y = Math.PI / 2; }
                    tower.add(slit);
                }
            }

            this.group.add(tower);
        }
    }

    buildGates() {
        // AI-generated sprite — same style as billboard (navy bg, white eye, white text)
        const signTex = _tLoader.load('sprites/gate_restricted_area.png');
        signTex.colorSpace = THREE.SRGBColorSpace;

        // Navy backing board (matches sign bg)
        const backingGeo = new THREE.BoxGeometry(6.6, 6.6, 0.25);
        const backingMat = new THREE.MeshStandardMaterial({ color: 0x1b3d6f, roughness: 0.9 });

        // Square sign face (image is 1024×1024)
        const signGeo = new THREE.PlaneGeometry(6, 6);
        const signMat = new THREE.MeshBasicMaterial({
            map: signTex,
            side: THREE.DoubleSide,
        });

        const gateMat = darkMat(0x555555);
        const pillarGeo = new THREE.BoxGeometry(2, 10, 2);
        const barGeo = new THREE.CylinderGeometry(0.06, 0.06, 9, 4);

        const gates = [
            { x: 0, z: -HALF, rotY: 0 },       // North
            { x: 0, z: HALF, rotY: Math.PI },   // South
            { x: -HALF, z: 0, rotY: Math.PI / 2 },  // West
            { x: HALF, z: 0, rotY: -Math.PI / 2 },  // East
        ];

        for (const g of gates) {
            const gateGroup = new THREE.Group();
            gateGroup.position.set(g.x, 0, g.z);
            gateGroup.rotation.y = g.rotY;

            // Pillars on each side of gap
            const pillarL = new THREE.Mesh(pillarGeo, wallMat());
            pillarL.position.set(-GATE_HALF - 1, 5, 0);
            pillarL.castShadow = true;
            gateGroup.add(pillarL);

            const pillarR = new THREE.Mesh(pillarGeo, wallMat());
            pillarR.position.set(GATE_HALF + 1, 5, 0);
            pillarR.castShadow = true;
            gateGroup.add(pillarR);

            // Top crossbar
            const crossbar = new THREE.Mesh(
                new THREE.BoxGeometry(GATE_HALF * 2 + 4, 1, 1.5),
                wallMat()
            );
            crossbar.position.set(0, 10, 0);
            gateGroup.add(crossbar);

            // Gate bars
            const barCount = Math.floor((GATE_HALF * 2) / 0.8);
            for (let i = 0; i <= barCount; i++) {
                const bar = new THREE.Mesh(barGeo, gateMat);
                bar.position.set(-GATE_HALF + i * 0.8, 4.5, 0);
                gateGroup.add(bar);
            }

            // Horizontal bars across gate
            for (let h = 2; h <= 8; h += 3) {
                const hbar = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.05, 0.05, GATE_HALF * 2, 4),
                    gateMat
                );
                hbar.rotation.z = Math.PI / 2;
                hbar.position.set(0, h, 0);
                gateGroup.add(hbar);
            }

            // Fixed sign above gate — locked to gate orientation, not camera-facing
            const backing = new THREE.Mesh(backingGeo, backingMat);
            backing.position.set(0, 13, 0);
            gateGroup.add(backing);

            const signFace = new THREE.Mesh(signGeo, signMat);
            signFace.position.set(0, 13, 0.15);
            gateGroup.add(signFace);

            this.group.add(gateGroup);
        }
    }
}
