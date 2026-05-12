// Input manager - keyboard + mobile touch controls

export class InputManager {
    constructor() {
        this.dx = 0; // -1 to 1 horizontal (left/right turn)
        this.dz = 0; // -1 to 1 forward/back
        this.ascend = false;
        this.descend = false;
        this.fireHeld = false; // true while fire button is held
        this.fireTap = false;  // true for one frame on F/E keydown
        this.isMobile = this.detectMobile();

        this.keys = {};
        this.boost = false;
        this._boostTimer = 0;

        // Steer zone state (mobile)
        this._steerActive = false;
        this._steerStartX = 0;
        this._steerStartY = 0;
        this._steerDx = 0; // -1 to 1 (left/right turn from drag)
        this._steerDy = 0; // -1 to 1 (up/down altitude from drag)

        this.setupKeyboard();
        if (this.isMobile) {
            this.setupMobile();
        }
    }

    detectMobile() {
        return ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || window.innerWidth < 768;
    }

    setupKeyboard() {
        this._lastUpArrowTap = 0;

        document.addEventListener('keydown', (e) => {
            this.keys[e.code] = true;
            // Single-tap fire on F or E (not repeat)
            if (!e.repeat && (e.code === 'KeyF' || e.code === 'KeyE')) {
                this.fireTap = true;
            }
            // Double-tap up arrow = boost (easter egg)
            if (!e.repeat && e.code === 'ArrowUp') {
                const now = performance.now();
                if (now - this._lastUpArrowTap < 300) {
                    this.boost = true;
                    this._boostTimer = 1.5;
                }
                this._lastUpArrowTap = now;
            }
        });
        document.addEventListener('keyup', (e) => {
            this.keys[e.code] = false;
        });

        // Mouse fire disabled — keyboard only (F key)
    }

    setupMobile() {
        document.getElementById('mobile-controls').classList.remove('hidden');

        // Show mobile instructions, hide desktop
        const mobileInstr = document.getElementById('mobile-instructions');
        const desktopInstr = document.getElementById('instructions');
        if (mobileInstr) {
            mobileInstr.style.display = 'block';
        }
        if (desktopInstr) {
            desktopInstr.style.display = 'none';
        }

        // Fullscreen button — use touchend so it works while other fingers are down
        const fsBtn = document.getElementById('fullscreen-btn');
        if (fsBtn) {
            // Hide on iPhone (Safari doesn't support Fullscreen API on iPhone)
            const isIPhone = /iPhone/.test(navigator.userAgent) && !window.MSStream;
            if (isIPhone) {
                fsBtn.style.display = 'none';
            } else {
                fsBtn.classList.remove('hidden');
                fsBtn.addEventListener('touchend', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const el = document.documentElement;
                    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
                        (el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen).call(el);
                    } else {
                        (document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen).call(document);
                    }
                });
            }
        }

        // Orientation check — show prompt in portrait
        this._checkOrientation();
        window.addEventListener('resize', () => this._checkOrientation());
        if (screen.orientation) {
            screen.orientation.addEventListener('change', () => this._checkOrientation());
        }
        window.addEventListener('orientationchange', () => this._checkOrientation());

        // Move zone (left dpad) — drag up/down = forward/back, left/right = strafe
        const moveZone = document.getElementById('move-zone');
        const moveIndicator = document.getElementById('move-indicator');
        this._moveActive = false;
        this._moveTouchId = null;
        this._moveStartX = 0;
        this._moveStartY = 0;
        this._moveDx = 0; // -1 to 1 (left/right strafe)
        this._moveDz = 0; // -1 to 1 (forward/back)

        if (moveZone) {
            moveZone.addEventListener('touchstart', (e) => {
                e.preventDefault();
                const touch = e.changedTouches[0];
                this._moveActive = true;
                this._moveTouchId = touch.identifier;
                this._moveStartX = touch.clientX;
                this._moveStartY = touch.clientY;
                this._moveDx = 0;
                this._moveDz = 0;
                if (moveIndicator) {
                    moveIndicator.style.opacity = '1';
                    moveIndicator.style.transform = 'translate(0px, 0px)';
                }
            });

            moveZone.addEventListener('touchmove', (e) => {
                e.preventDefault();
                if (!this._moveActive) return;
                let touch = null;
                for (let i = 0; i < e.touches.length; i++) {
                    if (e.touches[i].identifier === this._moveTouchId) {
                        touch = e.touches[i]; break;
                    }
                }
                if (!touch) return;

                const maxDrag = 45;
                const rawDx = touch.clientX - this._moveStartX;
                const rawDy = touch.clientY - this._moveStartY;
                this._moveDx = Math.max(-1, Math.min(1, rawDx / maxDrag));
                this._moveDz = Math.max(-1, Math.min(1, rawDy / maxDrag));

                if (moveIndicator) {
                    const ix = Math.max(-maxDrag, Math.min(maxDrag, rawDx));
                    const iy = Math.max(-maxDrag, Math.min(maxDrag, rawDy));
                    moveIndicator.style.transform = `translate(${ix}px, ${iy}px)`;
                }
            });

            const endMove = (e) => {
                e.preventDefault();
                let found = false;
                for (let i = 0; i < e.changedTouches.length; i++) {
                    if (e.changedTouches[i].identifier === this._moveTouchId) {
                        found = true; break;
                    }
                }
                if (!found) return;
                this._moveActive = false;
                this._moveDx = 0;
                this._moveDz = 0;
                if (moveIndicator) {
                    moveIndicator.style.opacity = '0.4';
                    moveIndicator.style.transform = 'translate(0px, 0px)';
                }
            };

            moveZone.addEventListener('touchend', endMove);
            moveZone.addEventListener('touchcancel', endMove);
        }

        // Fire button
        const btnFire = document.getElementById('btn-fire');
        if (btnFire) {
            btnFire.addEventListener('touchstart', (e) => {
                e.preventDefault();
                this.fireHeld = true;
                this.fireTap = true;
            });
            btnFire.addEventListener('touchend', (e) => {
                e.preventDefault();
                this.fireHeld = false;
            });
            btnFire.addEventListener('touchcancel', () => {
                this.fireHeld = false;
            });
        }

        // D-pad zone — drag for steer + altitude, double-tap for boost
        const dpadZone = document.getElementById('dpad-zone');
        const dpadIndicator = document.getElementById('dpad-indicator');
        this._lastDpadTap = 0;
        this.boost = false;
        this._boostTimer = 0;

        if (dpadZone) {
            dpadZone.addEventListener('touchstart', (e) => {
                // Double-tap detection — easter egg boost
                const now = performance.now();
                if (now - this._lastDpadTap < 300) {
                    this.boost = true;
                    this._boostTimer = 1.5; // 1.5 second boost
                }
                this._lastDpadTap = now;
                e.preventDefault();
                // Use changedTouches to get the NEW touch (not an existing one from another finger)
                const touch = e.changedTouches[0];
                this._steerActive = true;
                this._steerTouchId = touch.identifier;
                this._steerStartX = touch.clientX;
                this._steerStartY = touch.clientY;
                this._steerDx = 0;
                this._steerDy = 0;
                if (dpadIndicator) {
                    dpadIndicator.style.opacity = '1';
                    dpadIndicator.style.transform = 'translate(0px, 0px)';
                }
            });

            dpadZone.addEventListener('touchmove', (e) => {
                e.preventDefault();
                if (!this._steerActive) return;
                let touch = null;
                for (let i = 0; i < e.touches.length; i++) {
                    if (e.touches[i].identifier === this._steerTouchId) {
                        touch = e.touches[i];
                        break;
                    }
                }
                if (!touch) return;

                const maxDrag = 50; // pixels for full deflection
                const rawDx = touch.clientX - this._steerStartX;
                const rawDy = touch.clientY - this._steerStartY;
                this._steerDx = Math.max(-1, Math.min(1, rawDx / maxDrag));
                this._steerDy = Math.max(-1, Math.min(1, rawDy / maxDrag));

                // Move indicator dot
                if (dpadIndicator) {
                    const clampPx = maxDrag;
                    const ix = Math.max(-clampPx, Math.min(clampPx, rawDx));
                    const iy = Math.max(-clampPx, Math.min(clampPx, rawDy));
                    dpadIndicator.style.transform = `translate(${ix}px, ${iy}px)`;
                }
            });

            const endDpad = (e) => {
                e.preventDefault();
                let found = false;
                for (let i = 0; i < e.changedTouches.length; i++) {
                    if (e.changedTouches[i].identifier === this._steerTouchId) {
                        found = true;
                        break;
                    }
                }
                if (!found) return;
                this._steerActive = false;
                this._steerDx = 0;
                this._steerDy = 0;
                if (dpadIndicator) {
                    dpadIndicator.style.opacity = '0.4';
                    dpadIndicator.style.transform = 'translate(0px, 0px)';
                }
            };

            dpadZone.addEventListener('touchend', endDpad);
            dpadZone.addEventListener('touchcancel', endDpad);
        }

    }

    _checkOrientation() {
        const rotatePrompt = document.getElementById('rotate-prompt');
        if (!rotatePrompt) return;
        const isPortrait = window.innerHeight > window.innerWidth;
        if (isPortrait) {
            rotatePrompt.classList.remove('hidden');
        } else {
            rotatePrompt.classList.add('hidden');
        }
    }

    update() {
        if (!this.isMobile) {
            // Keyboard input
            this.dx = 0;
            this.dz = 0;
            if (this.keys['KeyA'] || this.keys['ArrowLeft']) this.dx = -1;
            if (this.keys['KeyD'] || this.keys['ArrowRight']) this.dx = 1;
            if (this.keys['KeyW'] || this.keys['Space']) this.dz = -1;
            if (this.keys['KeyS'] || this.keys['ShiftLeft'] || this.keys['ShiftRight']) this.dz = 1;
            this.ascend = this.keys['ArrowUp'] || false;
            this.descend = this.keys['ArrowDown'] || false;
        } else {
            // Left pad: move (up=forward, down=back, left/right=strafe)
            this.dz = this._moveDz; // drag down = positive dz = backward
            // Combine left pad strafe + right pad turn into dx
            this.dx = this._moveDx + this._steerDx;
            this.dx = Math.max(-1, Math.min(1, this.dx));

            // Right pad: drag up/down = altitude
            this.ascend = this._steerDy < -0.2;
            this.descend = this._steerDy > 0.2;
        }

        // Boost timer countdown
        if (this._boostTimer > 0) {
            this._boostTimer -= 1 / 60; // approx dt
            if (this._boostTimer <= 0) {
                this.boost = false;
            }
        }
    }

    // Call after processing fire input each frame to consume the tap
    consumeFireTap() {
        const tapped = this.fireTap;
        this.fireTap = false;
        return tapped;
    }
}
