// Neighborhood Watch - Main game loop and state machine

import * as THREE from 'three';
import { PlayerDrone } from './drone.js';
import { InputManager } from './input.js';
import { Environment } from './environment.js';
import { EffectsManager } from './effects.js';
import { NeighborhoodManager } from './neighborhood.js';
import { ViolationManager } from './violations.js';
import { EnemyManager } from './enemies.js';
import { Minimap } from './minimap.js';

// Game states
const STATE = {
    LOADING: 'loading',
    COUNTDOWN: 'countdown',
    PLAYING: 'playing',
    PHOTO: 'photo',
    GAMEOVER: 'gameover'
};

class Game {
    constructor() {
        this.state = STATE.LOADING;
        this.clock = new THREE.Clock();
        this.score = 0;
        this.timeRemaining = 60;
        this.countdownValue = 3;
        this.countdownTimer = 0;
        this.photoTimer = 0;
        this.currentPhoto = null;
        this.collisionCooldown = 0;

        // Three.js setup
        this.renderer = new THREE.WebGLRenderer({
            antialias: true,
            powerPreference: 'high-performance'
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.1;

        const container = document.getElementById('game-container');
        container.appendChild(this.renderer.domElement);

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 300);
        this.camera.position.set(0, 20, 10);

        // Systems
        this.input = new InputManager();
        this.environment = new Environment(this.scene);
        this.effects = new EffectsManager();
        this.drone = new PlayerDrone(this.scene, this.camera);
        this.neighborhood = new NeighborhoodManager(this.scene);
        this.violations = new ViolationManager(this.scene);
        this.enemies = new EnemyManager(this.scene);
        this.minimap = new Minimap();

        // Audio (Howler.js - loaded from global)
        this.audio = {
            droneBuzz: null,
            shutter: null,
            beep: null,
            alert: null,
            crash: null,
            timeBonus: null,
            music: null
        };
        this.initAudio();

        // UI elements
        this.els = {
            loadingScreen: document.getElementById('loading-screen'),
            countdownOverlay: document.getElementById('countdown-overlay'),
            countdownNumber: document.getElementById('countdown-number'),
            hud: document.getElementById('hud'),
            timer: document.getElementById('hud-timer'),
            score: document.getElementById('hud-score'),
            prompt: document.getElementById('hud-prompt'),
            timeBonus: document.getElementById('hud-time-bonus'),
            photoOverlay: document.getElementById('photo-overlay'),
            photoImage: document.getElementById('photo-image'),
            photoLabel: document.getElementById('photo-label'),
            gameoverScreen: document.getElementById('gameover-screen'),
            finalScore: document.getElementById('final-score'),
            scoreBreakdown: document.getElementById('score-breakdown'),
            minimap: document.getElementById('minimap'),
        };

        this.setupEvents();

        // Generate initial neighborhood
        this.neighborhood.update(this.drone.position);

        this.animate();
    }

    initAudio() {
        // Only init if Howl is available
        if (typeof Howl === 'undefined') return;

        this.audio.droneBuzz = new Howl({
            src: ['sounds/drone-buzz.wav', 'sounds/drone-buzz.ogg', 'sounds/drone-buzz.mp3'],
            loop: true,
            volume: 0,
            rate: 1.0
        });

        this.audio.shutter = new Howl({
            src: ['sounds/camera-shutter.mp3'],
            volume: 0.7
        });

        this.audio.beep = new Howl({
            src: ['sounds/countdown-beep.mp3'],
            volume: 0.5
        });

        this.audio.alert = new Howl({
            src: ['sounds/alert.wav'],
            volume: 0.7,
            loop: true
        });
        this.alertPlaying = false;

        this.audio.crash = new Howl({
            src: ['sounds/crash.wav', 'sounds/crash.mp3'],
            volume: 0.9
        });

        this.audio.timeBonus = new Howl({
            src: ['sounds/time-bonus.mp3'],
            volume: 0.5
        });

        this.audio.music = new Howl({
            src: ['sounds/music.mp3'],
            loop: true,
            volume: 0.25
        });
    }



    setupEvents() {
        window.addEventListener('resize', () => {
            this.camera.aspect = window.innerWidth / window.innerHeight;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(window.innerWidth, window.innerHeight);
        });

        document.getElementById('btn-start').addEventListener('click', () => {
            this.startCountdown();
        });

        document.getElementById('btn-retry').addEventListener('click', () => {
            this.restart();
        });
    }

    startCountdown() {
        this.state = STATE.COUNTDOWN;
        this.els.loadingScreen.classList.add('hidden');
        this.els.countdownOverlay.classList.remove('hidden');
        this.countdownValue = 3;
        this.countdownTimer = 0;
        this.showCountdownNumber(3);

        // Start drone buzz
        if (this.audio.droneBuzz) {
            this.audio.droneBuzz.volume(0.7);
            this.audio.droneBuzz.play();
        }
        if (this.audio.beep) this.audio.beep.play();

        // Start liftoff
        this.drone.startLiftoff();
    }

    showCountdownNumber(num) {
        const el = this.els.countdownNumber;
        el.textContent = num === 0 ? 'GO!' : num;
        el.style.animation = 'none';
        el.offsetHeight;
        el.style.animation = 'countPulse 0.8s ease-out';
    }

    startPlaying() {
        this.state = STATE.PLAYING;
        this.els.countdownOverlay.classList.add('hidden');
        this.els.hud.classList.remove('hidden');
        this.els.minimap.style.display = 'block';
        this.timeRemaining = 60;
        this.score = 0;
        this.updateHUD();

        // Start music
        if (this.audio.music) this.audio.music.play();
    }

    captureViolation(violationType) {
        // Flash effect + camera shutter
        this.effects.flash();
        if (this.audio.shutter) this.audio.shutter.play();

        // Score + time bonus
        this.score++;
        this.timeRemaining += 5;
        this.showTimeBonus();

        // Quick photo flash — show for 1 second without pausing gameplay
        this.els.photoOverlay.classList.remove('hidden');
        this.els.photoImage.src = `images/violations/${violationType.id}.png`;
        this.els.photoImage.onerror = () => {
            this.els.photoImage.style.background = '#2a4a2a';
            this.els.photoImage.src = '';
        };
        this.els.photoLabel.textContent = violationType.label;

        // Auto-dismiss after 1 second
        clearTimeout(this._photoDismissTimer);
        this._photoDismissTimer = setTimeout(() => {
            this.els.photoOverlay.classList.add('hidden');
            if (this.audio.timeBonus) this.audio.timeBonus.play();
        }, 1000);
    }

    gameOver() {
        this.state = STATE.GAMEOVER;
        this.els.hud.classList.add('hidden');
        this.els.prompt.classList.add('hidden');
        this.els.minimap.style.display = 'none';
        this.els.gameoverScreen.classList.remove('hidden');

        const total = this.score * 100;
        this.els.finalScore.textContent = `${this.score} VIOLATIONS DOCUMENTED`;
        this.els.scoreBreakdown.innerHTML = `Score: ${total} points`;

        // Stop audio
        if (this.audio.droneBuzz) this.audio.droneBuzz.stop();
        if (this.audio.music) this.audio.music.stop();
    }

    restart() {
        this.els.gameoverScreen.classList.add('hidden');
        this.score = 0;
        this.timeRemaining = 60;

        // Reset drone
        this.drone.position.set(0, 0.5, 0);
        this.drone.velocity.set(0, 0, 0);
        this.drone.mesh.position.copy(this.drone.position);
        this.drone.cameraYaw = 0;
        this.drone.stunTimer = 0;

        // Clear enemies
        this.enemies.enemies.forEach(e => this.scene.remove(e.mesh));
        this.enemies.enemies = [];
        this.enemies.elapsedTime = 0;

        // Clear violations
        this.violations.activeViolations.forEach(v => this.scene.remove(v.group));
        this.violations.activeViolations = [];
        this.violations.totalPhotographed = 0;

        this.startCountdown();
    }

    updateHUD() {
        const mins = Math.floor(this.timeRemaining / 60);
        const secs = Math.ceil(this.timeRemaining % 60);
        this.els.timer.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;

        if (this.timeRemaining < 10) {
            this.els.timer.classList.add('warning');
        } else {
            this.els.timer.classList.remove('warning');
        }

        this.els.score.textContent = `VIOLATIONS: ${this.score}`;
    }

    showTimeBonus() {
        const el = this.els.timeBonus;
        el.classList.remove('hidden');
        el.style.animation = 'none';
        el.offsetHeight;
        el.style.animation = 'bonusFloat 1.5s ease-out forwards';
        setTimeout(() => el.classList.add('hidden'), 1500);
    }

    updateAudio() {
        if (!this.audio.droneBuzz || !this.audio.droneBuzz.playing()) return;

        const speed = this.drone.getSpeed();
        const rate = 0.8 + (speed / 12) * 0.4;
        this.audio.droneBuzz.rate(rate);

        const vol = this.state === STATE.PLAYING ? 0.7 + (speed / 12) * 0.3 : 0.5;
        this.audio.droneBuzz.volume(vol);
    }

    animate() {
        requestAnimationFrame(() => this.animate());

        const dt = Math.min(this.clock.getDelta(), 0.05);
        this.input.update();

        switch (this.state) {
            case STATE.LOADING:
                break;

            case STATE.COUNTDOWN:
                this.countdownTimer += dt;
                if (this.countdownTimer >= 0.8) {
                    this.countdownTimer = 0;
                    this.countdownValue--;
                    if (this.countdownValue < 0) {
                        this.startPlaying();
                    } else {
                        this.showCountdownNumber(this.countdownValue);
                        if (this.audio.beep) this.audio.beep.play();
                    }
                }
                this.drone.update(dt, { dx: 0, dz: 0, ascend: false, descend: false });
                this.environment.update(dt, this.drone.position);
                this.neighborhood.update(this.drone.position);
                break;

            case STATE.PLAYING:
                // Timer
                this.timeRemaining -= dt;
                if (this.timeRemaining <= 0) {
                    this.timeRemaining = 0;
                    this.gameOver();
                    break;
                }

                // Drone
                this.drone.update(dt, this.input);

                // World collision check
                this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
                const col = this.neighborhood.checkCollision(this.drone.position, 1.0);
                if (col.hit) {
                    // Push drone out of object
                    this.drone.position.x += col.pushX;
                    this.drone.position.z += col.pushZ;
                    this.drone.mesh.position.copy(this.drone.position);
                    // Bounce velocity away from object
                    this.drone.velocity.x = col.pushX * 8;
                    this.drone.velocity.z = col.pushZ * 8;
                    // Penalty (with cooldown so it doesn't spam)
                    if (this.collisionCooldown <= 0) {
                        this.timeRemaining = Math.max(0, this.timeRemaining - 5);
                        this.effects.shake(0.5);
                        this.effects.showVignette();
                        if (this.audio.crash) this.audio.crash.play();
                        this.collisionCooldown = 1.5; // 1.5s between penalties
                    }
                }

                // Neighborhood chunks
                this.neighborhood.update(this.drone.position);

                // Violations — fly over + click/tap to photograph
                const capturedType = this.violations.update(dt, this.drone.position, this.neighborhood, this.input);
                if (capturedType) {
                    this.captureViolation(capturedType);
                }

                // Show prompt when over a violation
                if (this.violations.hasViolationInRange()) {
                    this.els.prompt.textContent = this.input.isMobile ? 'TAP 📷 TO PHOTOGRAPH' : 'CLICK TO PHOTOGRAPH';
                    this.els.prompt.classList.remove('hidden');
                } else {
                    this.els.prompt.classList.add('hidden');
                }

                // Enemies
                this.enemies.updateExplosions(dt);
                const wasStunned = this.enemies.update(dt, this.drone.position);
                if (wasStunned && !this.drone.isStunned) {
                    this.drone.stun();
                    this.effects.shake(1.0);
                    this.effects.showVignette();
                    if (this.audio.crash) this.audio.crash.play();
                    // Stop alert beep on hit — enemy is destroyed
                    if (this.alertPlaying && this.audio.alert) {
                        this.audio.alert.stop();
                        this.alertPlaying = false;
                    }
                    this.drone.setAlertMode(true);
                    setTimeout(() => this.drone.setAlertMode(false), 2000);
                }

                // Check if any enemy is chasing — toggle alert light + sound
                const chasing = this.enemies.enemies.some(e => e.state === 'chasing');
                if (chasing) {
                    this.drone.setAlertMode(true);
                    if (!this.alertPlaying && this.audio.alert) {
                        this.audio.alert.play();
                        this.alertPlaying = true;
                    }
                } else if (!this.drone.isStunned) {
                    this.drone.setAlertMode(false);
                    if (this.alertPlaying && this.audio.alert) {
                        this.audio.alert.stop();
                        this.alertPlaying = false;
                    }
                }

                // Environment + effects
                this.environment.update(dt, this.drone.position);
                this.effects.update(dt, this.camera);
                this.updateHUD();
                this.updateAudio();

                // Minimap
                this.minimap.update(
                    this.drone.position,
                    this.drone.velocity,
                    this.violations.activeViolations,
                    this.enemies.getEnemyPositions(),
                    this.drone.cameraYaw
                );
                break;

            case STATE.GAMEOVER:
                break;
        }

        this.renderer.render(this.scene, this.camera);
    }
}

// Start
const game = new Game();
