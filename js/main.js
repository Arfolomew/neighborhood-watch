// Neighborhood Watch - Main game loop and state machine

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { PlayerDrone } from './drone.js';
import { InputManager } from './input.js';
import { Environment } from './environment.js';
import { EffectsManager } from './effects.js';
import { NeighborhoodManager } from './neighborhood.js';
import { EnemyManager } from './enemies.js';
import { ZoneManager } from './zones.js';
import { ProjectileManager } from './projectiles.js';
import { Minimap } from './minimap.js';
import { LEVELS } from './levels.js';
import { Compound } from './compound.js';
import { CityScape } from './cityscape.js';

// Game states
const STATE = {
    LOADING: 'loading',
    LEVEL_INTRO: 'level_intro',
    COUNTDOWN: 'countdown',
    PLAYING: 'playing',
    LEVEL_COMPLETE: 'level_complete',
    GAMEOVER: 'gameover',
    VICTORY: 'victory'
};

const FIRE_COOLDOWN = 0.2; // seconds between shots
const ALERT_RADIUS = 50; // how far gunfire alerts enemies
const COMBO_WINDOW = 4; // seconds to chain kills
const HEAT_PER_SHOT = 0.08; // heat added per shot
const HEAT_DECAY = 0.15; // heat decay per second
const HEAT_OVERHEAT_THRESHOLD = 1.0;
const HEAT_COOLDOWN_TIME = 2.0; // forced cooldown when overheated

// Reusable vectors — avoid per-frame allocations
const _fireDir = new THREE.Vector3();
const _fireOrigin = new THREE.Vector3();
const _explosionPos = new THREE.Vector3();

class Game {
    constructor() {
        this.state = STATE.LOADING;
        this.currentLevel = 1;
        this.clock = new THREE.Clock();
        this.timeRemaining = LEVELS[1].timeLimit;
        this.countdownValue = 3;
        this.countdownTimer = 0;
        this.introTimer = 0;
        this.completeTimer = 0;
        this.collisionCooldown = 0;
        this.fireCooldown = 0;

        // Scoring
        this.score = 0;
        this.comboCount = 0;
        this.comboMultiplier = 1;
        this.comboTimer = 0;
        this.targetsDestroyed = 0;

        // Leaderboard
        this.playerName = '';

        // Portals (VibeJam webring)
        this.exitPortal = null;
        this.spawnPortal = null;
        this.portalActivateAt = 0;
        this.portalParams = new URLSearchParams(window.location.search);
        this.arrivedViaPortal = this.portalParams.get('portal') === 'true' || this.portalParams.get('portal') === '1';

        // Heat system
        this.heat = 0;
        this.overheated = false;
        this.overheatCooldownTimer = 0;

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
        this.renderer.toneMappingExposure = 1.2;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;

        const container = document.getElementById('game-container');
        container.appendChild(this.renderer.domElement);

        // Second renderer for the drone — unfiltered
        this.droneRenderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance'
        });
        this.droneRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.droneRenderer.setSize(window.innerWidth, window.innerHeight);
        this.droneRenderer.setClearColor(0x000000, 0);
        this.droneRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.droneRenderer.toneMappingExposure = 1.1;
        this.droneRenderer.domElement.style.position = 'absolute';
        this.droneRenderer.domElement.style.top = '0';
        this.droneRenderer.domElement.style.left = '0';
        this.droneRenderer.domElement.style.pointerEvents = 'none';
        this.droneRenderer.domElement.style.zIndex = '1';
        container.appendChild(this.droneRenderer.domElement);

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 800);
        this.camera.position.set(0, 20, 10);
        this.camera.layers.enable(1);

        // Post-processing
        this.composer = new EffectComposer(this.renderer);
        this.composer.addPass(new RenderPass(this.scene, this.camera));

        // Bloom — subtle glow on bright/emissive objects
        const bloomPass = new UnrealBloomPass(
            new THREE.Vector2(window.innerWidth, window.innerHeight),
            0.4,  // strength
            0.6,  // radius
            0.7   // threshold
        );
        this.composer.addPass(bloomPass);

        // FXAA anti-aliasing
        const fxaaPass = new ShaderPass(FXAAShader);
        fxaaPass.uniforms['resolution'].value.set(1 / window.innerWidth, 1 / window.innerHeight);
        this.composer.addPass(fxaaPass);

        this.bloomPass = bloomPass;
        this.fxaaPass = fxaaPass;

        // Systems
        this.input = new InputManager();
        this.environment = new Environment(this.scene);
        this.effects = new EffectsManager();
        this.drone = new PlayerDrone(this.scene, this.camera);
        this.neighborhood = new NeighborhoodManager(this.scene);
        this.compound = new Compound(this.scene);
        this.cityscape = new CityScape(this.scene);
        this.enemies = new EnemyManager(this.scene);
        this.zones = null;
        this.projectiles = new ProjectileManager(this.scene);
        this.minimap = new Minimap();

        // Audio (Howler.js + Web Audio for procedural SFX)
        this.audio = {
            droneBuzz: null,
            alert: null,
            crash: null,
            bgTrack: null
        };
        this.alertPlaying = false;
        this.sfxMuted = false;
        this.musicMuted = false;
        this.sfxVolume = 0.10;
        this.musicVolume = 0.40;
        this.audioCtx = null;
        try { this.audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
        this.initAudio();

        // UI elements
        this.els = {
            loadingScreen: document.getElementById('loading-screen'),
            usernameInput: document.getElementById('username-input'),
            countdownOverlay: document.getElementById('countdown-overlay'),
            countdownNumber: document.getElementById('countdown-number'),
            hud: document.getElementById('hud'),
            timer: document.getElementById('hud-timer'),
            score: document.getElementById('hud-score'),
            prompt: document.getElementById('hud-prompt'),
            timeBonus: document.getElementById('hud-time-bonus'),
            gameoverScreen: document.getElementById('gameover-screen'),
            finalScore: document.getElementById('final-score'),
            scoreBreakdown: document.getElementById('score-breakdown'),
            leaderboard: document.getElementById('leaderboard'),
            minimap: document.getElementById('minimap'),
            levelIntro: document.getElementById('level-intro'),
            levelName: document.getElementById('level-name'),
            levelSubtitle: document.getElementById('level-subtitle'),
            targetCounter: document.getElementById('target-counter'),
            victoryScreen: document.getElementById('victory-screen'),
            crosshair: document.getElementById('crosshair'),
            comboDisplay: document.getElementById('combo-display'),
            heatBar: document.getElementById('heat-bar'),
            heatFill: document.getElementById('heat-fill'),
        };

        this.setupEvents();
        this.restoreUsername();
        this.initPortals();
        this.neighborhood.update(this.drone.position);

        // If arrived via portal, skip loading screen and start immediately
        if (this.arrivedViaPortal) {
            const portalUsername = this.portalParams.get('username');
            if (portalUsername) {
                this.playerName = portalUsername;
                this.els.usernameInput.value = portalUsername;
            }
            if (this.audioCtx && this.audioCtx.state === 'suspended') this.audioCtx.resume();
            this.startLevelIntro();
        }

        this.animate();
    }

    initAudio() {
        if (typeof Howl === 'undefined') return;

        this.audio.droneBuzz = new Howl({
            src: ['sounds/drone-buzz.mp3', 'sounds/drone-buzz.ogg'],
            loop: true, volume: 0, rate: 1.0
        });
        this.audio.alert = new Howl({ src: ['sounds/alert.wav'], volume: this.sfxVolume, loop: true });
        this.audio.crash = new Howl({ src: ['sounds/crash.wav'], volume: this.sfxVolume });
        this.audio.bgTrack = new Howl({ src: ['sounds/Burn-It-Down.mp3'], loop: true, volume: 0.40 });
    }

    // Procedural sound effects via Web Audio API
    playShootSound() {
        if (!this.audioCtx || this.sfxMuted) return;
        const ctx = this.audioCtx;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(800, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(200, ctx.currentTime + 0.08);
        gain.gain.setValueAtTime(0.15 * this.sfxVolume, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
        osc.connect(gain).connect(ctx.destination);
        osc.start(); osc.stop(ctx.currentTime + 0.1);
    }

    playHitSound() {
        if (!this.audioCtx || this.sfxMuted) return;
        const ctx = this.audioCtx;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(400, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(80, ctx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.2 * this.sfxVolume, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
        osc.connect(gain).connect(ctx.destination);
        osc.start(); osc.stop(ctx.currentTime + 0.15);
        // Metal clang noise layer
        const noise = ctx.createOscillator();
        const ng = ctx.createGain();
        noise.type = 'triangle';
        noise.frequency.setValueAtTime(1200, ctx.currentTime);
        noise.frequency.exponentialRampToValueAtTime(300, ctx.currentTime + 0.08);
        ng.gain.setValueAtTime(0.1, ctx.currentTime);
        ng.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
        noise.connect(ng).connect(ctx.destination);
        noise.start(); noise.stop(ctx.currentTime + 0.08);
    }

    playDestroySound() {
        if (!this.audioCtx || this.sfxMuted) return;
        const ctx = this.audioCtx;
        // Low rumble
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(120, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(30, ctx.currentTime + 0.6);
        gain.gain.setValueAtTime(0.3 * this.sfxVolume, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
        osc.connect(gain).connect(ctx.destination);
        osc.start(); osc.stop(ctx.currentTime + 0.6);
        // Crunch layer
        const osc2 = ctx.createOscillator();
        const g2 = ctx.createGain();
        osc2.type = 'square';
        osc2.frequency.setValueAtTime(600, ctx.currentTime);
        osc2.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.3);
        g2.gain.setValueAtTime(0.15 * this.sfxVolume, ctx.currentTime);
        g2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
        osc2.connect(g2).connect(ctx.destination);
        osc2.start(); osc2.stop(ctx.currentTime + 0.3);
    }

    playComboSound(multiplier) {
        if (!this.audioCtx || this.sfxMuted) return;
        const ctx = this.audioCtx;
        // Rising pitch based on multiplier
        const baseFreq = 400 + multiplier * 150;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.5, ctx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.12 * this.sfxVolume, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
        osc.connect(gain).connect(ctx.destination);
        osc.start(); osc.stop(ctx.currentTime + 0.2);
    }

    playOverheatSound() {
        if (this.sfxMuted) return;
        if (!this.audioCtx) return;
        const ctx = this.audioCtx;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(200, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(60, ctx.currentTime + 0.4);
        gain.gain.setValueAtTime(0.2 * this.sfxVolume, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
        osc.connect(gain).connect(ctx.destination);
        osc.start(); osc.stop(ctx.currentTime + 0.4);
    }

    setupEvents() {
        window.addEventListener('resize', () => {
            this.camera.aspect = window.innerWidth / window.innerHeight;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(window.innerWidth, window.innerHeight);
            this.droneRenderer.setSize(window.innerWidth, window.innerHeight);
            this.composer.setSize(window.innerWidth, window.innerHeight);
            this.fxaaPass.uniforms['resolution'].value.set(1 / window.innerWidth, 1 / window.innerHeight);
        });

        document.getElementById('btn-start').addEventListener('click', () => {
            // Get username from input, default to "OPERATIVE"
            const username = (this.els.usernameInput.value || 'OPERATIVE').trim().substring(0, 20);
            this.playerName = username;
            localStorage.setItem('nw_username', username);

            if (this.audioCtx && this.audioCtx.state === 'suspended') this.audioCtx.resume();

            this.startLevelIntro();
        });

        document.getElementById('btn-retry').addEventListener('click', () => {
            this.restart();
        });

        // Audio settings panel
        const settingsBtn = document.getElementById('settings-btn');
        const audioPanel = document.getElementById('audio-panel');
        const musicSlider = document.getElementById('music-vol');
        const musicVal = document.getElementById('music-vol-val');
        const sfxSlider = document.getElementById('sfx-vol');
        const sfxVal = document.getElementById('sfx-vol-val');

        settingsBtn.addEventListener('click', () => {
            audioPanel.classList.toggle('hidden');
            settingsBtn.classList.toggle('active', !audioPanel.classList.contains('hidden'));
        });

        musicSlider.addEventListener('input', (e) => {
            const v = parseInt(e.target.value);
            musicVal.textContent = v;
            this.musicVolume = v / 100;
            this.musicMuted = v === 0;
            if (this.audio.bgTrack) this.audio.bgTrack.volume(this.musicVolume);

            if (this.musicMuted && this.audio.bgTrack) {
                this.audio.bgTrack.pause();
            } else if (!this.musicMuted && this.state === STATE.PLAYING && this.audio.bgTrack && !this.audio.bgTrack.playing()) {
                this.audio.bgTrack.play();
            }
        });

        sfxSlider.addEventListener('input', (e) => {
            const v = parseInt(e.target.value);
            sfxVal.textContent = v;
            this.sfxVolume = v / 100;
            this.sfxMuted = v === 0;
            if (this.audio.droneBuzz) this.audio.droneBuzz.volume(this.sfxVolume);

            if (this.audio.alert) this.audio.alert.volume(this.sfxVolume);
            if (this.audio.crash) this.audio.crash.volume(this.sfxVolume);
        });
    }

    restoreUsername() {
        const saved = localStorage.getItem('nw_username');
        if (saved) {
            this.els.usernameInput.value = saved;
            this.playerName = saved;
        }
    }

    // --- VibeJam Portals ---

    _makePortalMesh(color, position, label) {
        const group = new THREE.Group();
        group.position.set(position.x, position.y, position.z);

        // Torus ring
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(8, 1.2, 16, 48),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 })
        );
        group.add(ring);

        // Inner disc
        const disc = new THREE.Mesh(
            new THREE.CircleGeometry(6.5, 32),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, side: THREE.DoubleSide })
        );
        group.add(disc);

        // Label
        if (label) {
            const canvas = document.createElement('canvas');
            canvas.width = 512;
            canvas.height = 64;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 32px Arial';
            ctx.textAlign = 'center';
            ctx.fillText(label, 256, 42);
            const labelMesh = new THREE.Mesh(
                new THREE.PlaneGeometry(16, 3),
                new THREE.MeshBasicMaterial({
                    map: new THREE.CanvasTexture(canvas),
                    transparent: true,
                    side: THREE.DoubleSide,
                })
            );
            labelMesh.position.y = 12;
            group.add(labelMesh);
        }

        this.scene.add(group);
        return { group, position };
    }

    initPortals() {
        // Exit portal — just outside north gate
        this.exitPortal = this._makePortalMesh(0x00ff00, { x: 0, y: 10, z: -195 }, 'VIBE JAM PORTAL');

        // Spawn portal — only if arrived via portal, outside south gate
        if (this.arrivedViaPortal) {
            const refUrl = this.portalParams.get('ref');
            const label = refUrl ? `RETURN TO ${refUrl.toUpperCase()}` : 'RETURN PORTAL';
            this.spawnPortal = this._makePortalMesh(0xff4400, { x: 0, y: 10, z: 195 }, label);
            this.portalActivateAt = Date.now() + 5000; // 5s grace period
        }
    }

    checkPortals() {
        if (this.state !== STATE.PLAYING) return;
        const pos = this.drone.position;

        // Exit portal — north gate at z=-195
        if (this.exitPortal) {
            const dx = pos.x - this.exitPortal.position.x;
            const dy = pos.y - this.exitPortal.position.y;
            const dz = pos.z - this.exitPortal.position.z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (dist < 10) {
                const params = new URLSearchParams();
                params.set('portal', 'true');
                params.set('ref', window.location.hostname || window.location.host);
                if (this.playerName) params.set('username', this.playerName);
                params.set('speed', '5');
                window.location.href = 'https://vibej.am/portal/2026?' + params.toString();
                return;
            }
        }

        // Spawn portal — south gate at z=195 (return to previous game)
        if (this.spawnPortal && Date.now() > this.portalActivateAt) {
            const dx = pos.x - this.spawnPortal.position.x;
            const dy = pos.y - this.spawnPortal.position.y;
            const dz = pos.z - this.spawnPortal.position.z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (dist < 10) {
                const refUrl = this.portalParams.get('ref');
                if (refUrl) {
                    let url = refUrl;
                    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
                    const fwd = new URLSearchParams(this.portalParams);
                    fwd.delete('ref');
                    const s = fwd.toString();
                    window.location.href = url + (s ? '?' + s : '');
                }
            }
        }
    }

    async submitAndShowLeaderboard() {
        const destroyed = this.zones ? this.zones.totalDestroyed : 0;
        const wave = this.zones ? this.zones.wave : 0;
        const survived = Math.floor(LEVELS[this.currentLevel].timeLimit - this.timeRemaining);

        try {
            const response = await fetch('https://snipdish.com/api/nw-leaderboard', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username: this.playerName,
                    score: this.score,
                    kills: destroyed,
                    wave,
                    survived
                })
            });

            if (!response.ok) throw new Error('Failed to submit score');

            // Fetch top 10
            const listResponse = await fetch('https://snipdish.com/api/nw-leaderboard');
            if (!listResponse.ok) throw new Error('Failed to fetch leaderboard');

            const leaderboard = await listResponse.json();
            this.renderLeaderboard(leaderboard);
        } catch (error) {
            console.error('Leaderboard error:', error);
            // Gracefully degrade — don't break game
            this.els.leaderboard.innerHTML = '<p>Unable to load leaderboard</p>';
        }
    }

    renderLeaderboard(entries) {
        if (!entries || entries.length === 0) {
            this.els.leaderboard.innerHTML = '<p>No scores yet</p>';
            return;
        }

        let html = '<h2>TOP OPERATIVES</h2><table class="leaderboard-table"><thead><tr>' +
            '<th>RANK</th><th>CALLSIGN</th><th>SCORE</th><th>TARGETS</th><th>WAVE</th>' +
            '</tr></thead><tbody>';

        entries.forEach(entry => {
            const isPlayer = entry.username === this.playerName;
            const rowClass = isPlayer ? ' player-row' : '';
            html += `<tr class="${rowClass}">` +
                `<td>${entry.rank}</td>` +
                `<td>${entry.username}</td>` +
                `<td>${entry.score.toLocaleString()}</td>` +
                `<td>${entry.kills}</td>` +
                `<td>${entry.wave}</td>` +
                `</tr>`;
        });

        html += '</tbody></table>';
        this.els.leaderboard.innerHTML = html;
    }

    // --- State Transitions ---

    startLevelIntro() {
        this.state = STATE.LEVEL_INTRO;
        this.els.loadingScreen.classList.add('hidden');
        this.els.gameoverScreen.classList.add('hidden');

        const level = LEVELS[this.currentLevel];
        this.els.levelName.textContent = `LEVEL ${this.currentLevel}: ${level.name}`;
        this.els.levelSubtitle.textContent = level.subtitle;
        this.els.levelIntro.classList.remove('hidden');
        this.introTimer = 0;

        // Initialize zones for this level
        if (this.currentLevel === 1) {
            if (this.zones) this.zones.dispose();
            this.zones = new ZoneManager(this.scene, level);
        }

        this.timeRemaining = level.timeLimit;

        // Configure enemies for this level
        this.enemies.configure(level);
    }

    startCountdown() {
        this.state = STATE.COUNTDOWN;
        this.els.levelIntro.classList.add('hidden');
        this.els.countdownOverlay.classList.remove('hidden');
        this.countdownValue = 3;
        this.countdownTimer = 0;
        this.showCountdownNumber(3);

        if (this.audio.droneBuzz) {
            this.audio.droneBuzz.volume(0.5 * this.sfxVolume);
            this.audio.droneBuzz.play();
        }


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
        if (this.els.crosshair) this.els.crosshair.classList.remove('hidden');
        if (this.els.heatBar) this.els.heatBar.classList.remove('hidden');
        this.updateHUD();

        if (this.audio.bgTrack && !this.musicMuted) this.audio.bgTrack.play();
    }

    levelComplete() {
        this.state = STATE.LEVEL_COMPLETE;
        this.completeTimer = 0;
        this.els.hud.classList.add('hidden');
        this.els.prompt.classList.add('hidden');
        if (this.els.crosshair) this.els.crosshair.classList.add('hidden');
        if (this.els.heatBar) this.els.heatBar.classList.add('hidden');

        // Show level complete message
        this.els.levelName.textContent = 'SIGNAL DESTROYED';
        this.els.levelSubtitle.textContent = 'ALL ZONES LIBERATED \u2014 THE NEIGHBORHOOD AWAKENS';
        this.els.levelIntro.classList.remove('hidden');
    }

    gameOver() {
        this.state = STATE.GAMEOVER;
        this.els.hud.classList.add('hidden');
        this.els.prompt.classList.add('hidden');
        if (this.els.crosshair) this.els.crosshair.classList.add('hidden');
        if (this.els.heatBar) this.els.heatBar.classList.add('hidden');
        this.els.minimap.style.display = 'none';
        this.els.gameoverScreen.classList.remove('hidden');

        const destroyed = this.zones ? this.zones.totalDestroyed : 0;
        const wave = this.zones ? this.zones.wave : 0;
        this.els.finalScore.textContent = this.score.toLocaleString();
        this.els.scoreBreakdown.innerHTML =
            `TARGETS DESTROYED: ${destroyed}<br>` +
            `WAVE REACHED: ${wave}<br>` +
            `SURVIVED: ${Math.floor(LEVELS[this.currentLevel].timeLimit - this.timeRemaining)}s`;

        if (this.audio.droneBuzz) this.audio.droneBuzz.stop();

        if (this.audio.bgTrack) this.audio.bgTrack.stop();
        if (this.audio.alert) this.audio.alert.stop();
        this.alertPlaying = false;

        // Submit score and show leaderboard
        this.submitAndShowLeaderboard();
    }

    victory() {
        this.state = STATE.VICTORY;
        this.els.hud.classList.add('hidden');
        this.els.prompt.classList.add('hidden');
        if (this.els.crosshair) this.els.crosshair.classList.add('hidden');
        if (this.els.heatBar) this.els.heatBar.classList.add('hidden');
        this.els.minimap.style.display = 'none';
        this.els.levelIntro.classList.add('hidden');

        // Update victory screen with score
        const victoryScore = document.getElementById('victory-score');
        if (victoryScore) victoryScore.textContent = this.score.toLocaleString();

        this.els.victoryScreen.classList.remove('hidden');

        // Full liberation
        this.environment.setLiberationProgress(1);

        if (this.audio.droneBuzz) this.audio.droneBuzz.stop();

        if (this.audio.bgTrack) this.audio.bgTrack.stop();
        if (this.audio.alert) this.audio.alert.stop();
        this.alertPlaying = false;
    }

    restart() {
        this.currentLevel = 1;
        this.els.gameoverScreen.classList.add('hidden');
        this.els.victoryScreen.classList.add('hidden');

        // Reset scoring
        this.score = 0;
        this.comboCount = 0;
        this.comboMultiplier = 1;
        this.comboTimer = 0;
        this.targetsDestroyed = 0;
        this.heat = 0;
        this.overheated = false;
        this.overheatCooldownTimer = 0;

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

        // Clear zones + projectiles
        if (this.zones) {
            this.zones.dispose();
            this.zones = null;
        }
        this.projectiles.dispose();

        // Reset environment
        this.environment.setLiberationProgress(0);
        this.environment.liberationProgress = 0;

        // Reset neighborhood tinting
        this.neighborhood.setLiberatedZones([]);
        this.neighborhood.updateTinting();

        this.startLevelIntro();
    }

    // --- Combo System ---

    addComboHit(points, timeBonus, targetType) {
        this.comboCount++;
        this.comboTimer = COMBO_WINDOW;

        // Multiplier ramps: 1x, 2x, 3x, 4x max
        this.comboMultiplier = Math.min(4, 1 + Math.floor(this.comboCount / 2));

        const finalPoints = points * this.comboMultiplier;
        this.score += finalPoints;
        this.targetsDestroyed++;

        // Time bonus
        this.timeRemaining += timeBonus;

        // Show combo display
        if (this.comboMultiplier > 1) {
            this.playComboSound(this.comboMultiplier);
        }
        this.showFloatingText(`+${finalPoints}`, this.comboMultiplier > 1 ? `x${this.comboMultiplier}` : null);
    }

    updateCombo(dt) {
        if (this.comboTimer > 0) {
            this.comboTimer -= dt;
            if (this.comboTimer <= 0) {
                this.comboCount = 0;
                this.comboMultiplier = 1;
            }
        }
    }

    showFloatingText(pointsText, comboText) {
        // Points
        this.els.timeBonus.textContent = pointsText;
        this.els.timeBonus.classList.remove('hidden');
        this.els.timeBonus.style.animation = 'none';
        this.els.timeBonus.offsetHeight;
        this.els.timeBonus.style.animation = 'bonusFloat 1.5s ease-out forwards';
        setTimeout(() => this.els.timeBonus.classList.add('hidden'), 1500);

        // Combo
        if (comboText && this.els.comboDisplay) {
            this.els.comboDisplay.textContent = `COMBO ${comboText}`;
            this.els.comboDisplay.classList.remove('hidden');
            this.els.comboDisplay.style.animation = 'none';
            this.els.comboDisplay.offsetHeight;
            this.els.comboDisplay.style.animation = 'comboPulse 0.3s ease-out';
            clearTimeout(this._comboHideTimeout);
            this._comboHideTimeout = setTimeout(() => {
                if (this.comboMultiplier <= 1) this.els.comboDisplay.classList.add('hidden');
            }, COMBO_WINDOW * 1000);
        }
    }

    // --- Heat System ---

    updateHeat(dt) {
        if (this.overheated) {
            this.overheatCooldownTimer -= dt;
            if (this.overheatCooldownTimer <= 0) {
                this.overheated = false;
                this.heat = 0;
            }
        } else {
            this.heat = Math.max(0, this.heat - HEAT_DECAY * dt);
        }

        // Update heat bar
        if (this.els.heatFill) {
            const pct = this.overheated ? 100 : (this.heat / HEAT_OVERHEAT_THRESHOLD) * 100;
            this.els.heatFill.style.width = `${pct}%`;

            if (this.overheated) {
                this.els.heatFill.style.background = '#ff0000';
                this.els.heatBar.classList.add('overheated');
            } else if (this.heat > 0.7) {
                this.els.heatFill.style.background = '#ff6600';
                this.els.heatBar.classList.remove('overheated');
            } else {
                this.els.heatFill.style.background = '#00ff88';
                this.els.heatBar.classList.remove('overheated');
            }
        }
    }

    // --- HUD ---

    updateHUD() {
        // Timer
        const mins = Math.floor(this.timeRemaining / 60);
        const secs = Math.ceil(this.timeRemaining % 60);
        this.els.timer.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
        if (this.timeRemaining < 30) {
            this.els.timer.classList.add('warning');
        } else {
            this.els.timer.classList.remove('warning');
        }

        // Score
        this.els.score.textContent = this.score.toLocaleString();
        this.els.score.classList.remove('hidden');

        // Target counter
        if (this.zones) {
            this.els.targetCounter.textContent = `DESTROYED: ${this.zones.totalDestroyed}  |  WAVE: ${this.zones.wave}`;
            this.els.targetCounter.classList.remove('hidden');
        }
    }

    updateAudio() {
        if (!this.audio.droneBuzz || !this.audio.droneBuzz.playing()) return;
        const speed = this.drone.getSpeed();
        const rate = 0.8 + (speed / 12) * 0.4;
        this.audio.droneBuzz.rate(rate);
        const baseVol = this.state === STATE.PLAYING ? 0.7 + (speed / 12) * 0.3 : 0.5;
        this.audio.droneBuzz.volume(baseVol * this.sfxVolume);
    }

    // --- Shooting ---

    handleShooting(dt) {
        this.fireCooldown = Math.max(0, this.fireCooldown - dt);

        // Can't fire when overheated
        if (this.overheated) return;

        // Fire on keyboard tap (F/E) or mobile fire hold
        const wantsFire = this.input.consumeFireTap() || this.input.fireHeld;
        if (wantsFire && this.fireCooldown <= 0) {
            this.fireCooldown = FIRE_COOLDOWN;

            // Add heat
            this.heat += HEAT_PER_SHOT;
            if (this.heat >= HEAT_OVERHEAT_THRESHOLD) {
                this.overheated = true;
                this.overheatCooldownTimer = HEAT_COOLDOWN_TIME;
                this.playOverheatSound();
                return;
            }

            // Fire projectile in camera facing direction (mouse-look aim)
            const yaw = this.drone.cameraYaw;
            _fireDir.set(Math.sin(yaw), -0.1, Math.cos(yaw)).normalize();

            _fireOrigin.copy(this.drone.position);
            _fireOrigin.y -= 0.3; // fire from under drone

            this.projectiles.fire(_fireOrigin, _fireDir);

            this.playShootSound();

            // Gunfire alerts nearby enemies
            for (const enemy of this.enemies.enemies) {
                if (enemy.state === 'patrol') {
                    const dist = Math.sqrt(
                        (enemy.position.x - this.drone.position.x) ** 2 +
                        (enemy.position.z - this.drone.position.z) ** 2
                    );
                    if (dist < ALERT_RADIUS) {
                        enemy.state = 'chasing';
                        enemy.chaseTimer = 6;
                    }
                }
            }
        }
    }

    // --- Game Loop ---

    animate() {
        requestAnimationFrame(() => this.animate());

        const dt = Math.min(this.clock.getDelta(), 0.05);
        this.input.update();

        switch (this.state) {
            case STATE.LOADING:
                break;

            case STATE.LEVEL_INTRO:
                this.introTimer += dt;
                this.environment.update(dt, this.drone.position);
                if (this.introTimer >= 3) {
                    this.startCountdown();
                }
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
                
                    }
                }
                this.drone.update(dt, { dx: 0, dz: 0, ascend: false, descend: false });
                this.environment.update(dt, this.drone.position);
                this.neighborhood.update(this.drone.position);
                break;

            case STATE.PLAYING:
                this.updatePlaying(dt);
                break;

            case STATE.LEVEL_COMPLETE:
                this.completeTimer += dt;
                this.drone.update(dt, { dx: 0, dz: 0, ascend: false, descend: false });
                this.environment.update(dt, this.drone.position);

                if (this.completeTimer >= 4) {
                    this.victory();
                }
                break;

            case STATE.GAMEOVER:
                break;

            case STATE.VICTORY:
                this.environment.update(dt, this.drone.position);
                break;
        }

        // Render world (layer 0) with post-processing
        this.camera.layers.set(0);
        this.composer.render();

        // Render drone + projectiles (layer 1) on unfiltered canvas
        const bg = this.scene.background;
        const fog = this.scene.fog;
        this.scene.background = null;
        this.scene.fog = null;
        this.camera.layers.set(1);
        this.droneRenderer.render(this.scene, this.camera);
        this.scene.background = bg;
        this.scene.fog = fog;

        this.camera.layers.enable(0);
        this.camera.layers.enable(1);
    }

    updatePlaying(dt) {
        // Timer
        this.timeRemaining -= dt;
        if (this.timeRemaining <= 0) {
            this.timeRemaining = 0;
            this.gameOver();
            return;
        }

        // Drone
        this.drone.update(dt, this.input);

        // Shooting + Heat
        this.handleShooting(dt);
        this.updateHeat(dt);
        this.updateCombo(dt);

        // World collision
        this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
        const col = this.neighborhood.checkCollision(this.drone.position, 1.0);
        if (col.hit) {
            this.drone.position.x += col.pushX;
            this.drone.position.z += col.pushZ;
            this.drone.mesh.position.copy(this.drone.position);
            this.drone.velocity.x = col.pushX * 8;
            this.drone.velocity.z = col.pushZ * 8;
            if (this.collisionCooldown <= 0) {
                this.timeRemaining = Math.max(0, this.timeRemaining - 5);
                this.effects.shake(0.5);
                this.effects.showVignette();
                if (this.audio.crash) this.audio.crash.play();
                this.collisionCooldown = 1.5;
            }
        }

        // Compound wall clamping — with portal corridors through N/S gates
        const BOUND = 178;
        const PORTAL_BOUND = 210; // extended bound for portal corridors
        const GATE_HALF = 7; // gate gap is ±7 units wide
        const inNorthGate = Math.abs(this.drone.position.x) < GATE_HALF;
        const inSouthGate = Math.abs(this.drone.position.x) < GATE_HALF;

        if (this.drone.position.x > BOUND) { this.drone.position.x = BOUND; this.drone.velocity.x = 0; }
        if (this.drone.position.x < -BOUND) { this.drone.position.x = -BOUND; this.drone.velocity.x = 0; }

        // Z axis — allow corridor through north gate (z < -BOUND) and south gate (z > BOUND)
        if (this.drone.position.z < -BOUND) {
            if (inNorthGate) {
                // In the gate corridor — clamp to portal area
                if (this.drone.position.z < -PORTAL_BOUND) { this.drone.position.z = -PORTAL_BOUND; this.drone.velocity.z = 0; }
                // Keep x within gate corridor while outside walls
                if (this.drone.position.x > GATE_HALF) { this.drone.position.x = GATE_HALF; this.drone.velocity.x = 0; }
                if (this.drone.position.x < -GATE_HALF) { this.drone.position.x = -GATE_HALF; this.drone.velocity.x = 0; }
            } else {
                this.drone.position.z = -BOUND; this.drone.velocity.z = 0;
            }
        }
        if (this.drone.position.z > BOUND) {
            if (inSouthGate && this.arrivedViaPortal) {
                if (this.drone.position.z > PORTAL_BOUND) { this.drone.position.z = PORTAL_BOUND; this.drone.velocity.z = 0; }
                if (this.drone.position.x > GATE_HALF) { this.drone.position.x = GATE_HALF; this.drone.velocity.x = 0; }
                if (this.drone.position.x < -GATE_HALF) { this.drone.position.x = -GATE_HALF; this.drone.velocity.x = 0; }
            } else {
                this.drone.position.z = BOUND; this.drone.velocity.z = 0;
            }
        }

        this.drone.mesh.position.copy(this.drone.position);

        // Portal proximity check
        this.checkPortals();

        // Animate portal rings
        if (this.exitPortal) this.exitPortal.group.rotation.z += dt * 0.5;
        if (this.spawnPortal) this.spawnPortal.group.rotation.z -= dt * 0.5;

        // Neighborhood chunks
        this.neighborhood.update(this.drone.position);

        // --- Projectiles + Zone target hits ---
        if (this.zones) {
            this.zones.update(dt, this.drone.position);

            // Check turret hits on player
            if (this.zones.checkTurretHits()) {
                this.drone.stun();
                this.effects.shake(0.8);
                this.effects.showVignette();
                if (this.audio.crash) this.audio.crash.play();
                this.timeRemaining = Math.max(0, this.timeRemaining - 5);
            }

            // Update projectiles, check enemy hits first, then target hits
            const activeProjectiles = this.projectiles.update(dt);

            // Projectile vs enemy drones — one shot kill
            for (let pi = 0; pi < activeProjectiles.length; pi++) {
                const proj = activeProjectiles[pi];
                if (!proj.active) continue; // already consumed
                for (let ei = this.enemies.enemies.length - 1; ei >= 0; ei--) {
                    const enemy = this.enemies.enemies[ei];
                    const dist = proj.position.distanceTo(enemy.position);
                    if (dist < 2.0) {
                        _explosionPos.copy(enemy.position);
                        this.enemies.spawnExplosion(_explosionPos);
                        this.scene.remove(enemy.mesh);
                        this.enemies.enemies.splice(ei, 1);
                        this.projectiles.removeProjectile(proj);
                        this.playHitSound();
                        this.score += 50 * this.comboMultiplier;
                        break;
                    }
                }
            }

            // Remaining projectiles check zone target hits
            const remainingProjectiles = this.projectiles.getPositions();
            const hits = this.zones.checkHits(remainingProjectiles);

            // Deactivate projectiles that hit targets
            for (let hi = 0; hi < hits.length; hi++) {
                this.projectiles.removeProjectile(hits[hi].projectileSlot);
            }

            // Process hit results
            for (const hit of hits) {
                if (hit.destroyed) {
                    // Target destroyed — combo + scoring + time bonus
                    this.addComboHit(hit.target.points, hit.target.timeBonus, hit.target.type);

                    const isBig = ['station', 'tower', 'checkpoint'].includes(hit.target.type);
                    this.effects.shake(isBig ? 1.5 : 0.5);
                    this.playDestroySound();

                    // Escalate enemies as more targets are destroyed
                    if (this.zones.totalDestroyed % 5 === 0) {
                        const angle = Math.random() * Math.PI * 2;
                        const dist = 30 + Math.random() * 20;
                        this.enemies.spawnEnemy({
                            x: hit.target.x + Math.cos(angle) * dist,
                            y: this.drone.position.y,
                            z: hit.target.z + Math.sin(angle) * dist,
                        });
                        this.enemies.maxEnemies = Math.min(
                            this.enemies.maxEnemies + 1,
                            LEVELS[this.currentLevel].enemyCount.max + Math.floor(this.zones.totalDestroyed / 5)
                        );
                    }
                } else {
                    // Hit but not destroyed
                    this.playHitSound();
                    this.effects.shake(0.3);
                }
            }

            // Prompt hints for nearby targets
            this.updatePrompt();
        }

        // Enemies — escalate aggression based on kills
        const totalKills = this.zones ? this.zones.totalDestroyed : 0;
        this.enemies.updateAggression(totalKills);
        this.enemies.updateExplosions(dt);
        const wasStunned = this.enemies.update(dt, this.drone.position);
        if (wasStunned && !this.drone.isStunned) {
            this.drone.stun();
            this.effects.shake(1.0);
            this.effects.showVignette();
            if (this.audio.crash) this.audio.crash.play();
            this.timeRemaining = Math.max(0, this.timeRemaining - 10);
            if (this.alertPlaying && this.audio.alert) {
                this.audio.alert.stop();
                this.alertPlaying = false;
            }
            this.drone.setAlertMode(true);
            setTimeout(() => this.drone.setAlertMode(false), 2000);
        }

        // Alert sound for chasing enemies
        let chasing = false;
        for (let i = 0; i < this.enemies.enemies.length; i++) {
            if (this.enemies.enemies[i].state === 'chasing') { chasing = true; break; }
        }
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

        // Throttle HUD + minimap to every 3rd frame (they don't need 60fps)
        this._hudFrame = (this._hudFrame || 0) + 1;
        if (this._hudFrame >= 3) {
            this._hudFrame = 0;
            this.updateHUD();
            this.minimap.update(
                this.drone.position,
                this.drone.velocity,
                this.zones ? this.zones.getTargetPositions() : [],
                this.enemies.getEnemyPositions(),
                this.drone.cameraYaw
            );
        }
        this.updateAudio();
    }

    updatePrompt() {
        if (!this.zones) return;

        let closestTarget = null;
        let closestDist = Infinity;

        for (const target of this.zones.targets) {
            if (target.destroyed) continue;
            const d = Math.sqrt((target.x - this.drone.position.x) ** 2 + (target.z - this.drone.position.z) ** 2);
            if (d < 30 && d < closestDist) {
                closestDist = d;
                closestTarget = target;
            }
        }

        if (closestTarget) {
            const hpBar = '\u2588'.repeat(closestTarget.hp) + '\u2591'.repeat(closestTarget.maxHp - closestTarget.hp);
            this.els.prompt.textContent = `${closestTarget.label}: ${hpBar}`;
            this.els.prompt.style.color = '#ffd700';
            this.els.prompt.classList.remove('hidden');
        } else {
            this.els.prompt.classList.add('hidden');
        }
    }
}

// Start
const game = new Game();
