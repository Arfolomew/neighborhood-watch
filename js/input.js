// Input manager - keyboard + mobile touch controls

export class InputManager {
    constructor() {
        this.dx = 0; // -1 to 1 horizontal (left/right)
        this.dz = 0; // -1 to 1 forward/back
        this.ascend = false;
        this.descend = false;
        this.photoPressed = false;
        this.photoConsumed = false;
        this.isMobile = this.detectMobile();

        this.keys = {};
        this.joystickActive = false;
        this.joystickStartX = 0;
        this.joystickStartY = 0;

        this.setupKeyboard();
        if (this.isMobile) {
            this.setupMobile();
        }
    }

    detectMobile() {
        return ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || window.innerWidth < 768;
    }

    setupKeyboard() {
        document.addEventListener('keydown', (e) => {
            this.keys[e.code] = true;
        });
        document.addEventListener('keyup', (e) => {
            this.keys[e.code] = false;
        });

        // Click/tap for photo
        document.addEventListener('mousedown', (e) => {
            if (e.target.closest('#loading-screen, #gameover-screen, .mobile-btn, #btn-start, #btn-retry')) return;
            this.photoPressed = true;
            this.photoConsumed = false;
        });
    }

    setupMobile() {
        document.getElementById('mobile-controls').classList.remove('hidden');

        const joystickZone = document.getElementById('joystick-zone');

        joystickZone.addEventListener('touchstart', (e) => {
            e.preventDefault();
            const touch = e.touches[0];
            const rect = joystickZone.getBoundingClientRect();
            this.joystickStartX = rect.left + rect.width / 2;
            this.joystickStartY = rect.top + rect.height / 2;
            this.joystickActive = true;
        });

        joystickZone.addEventListener('touchmove', (e) => {
            e.preventDefault();
            if (!this.joystickActive) return;
            const touch = e.touches[0];
            const maxDist = 60;
            const rawDx = touch.clientX - this.joystickStartX;
            const rawDz = touch.clientY - this.joystickStartY;
            this.dx = Math.max(-1, Math.min(1, rawDx / maxDist));
            this.dz = Math.max(-1, Math.min(1, rawDz / maxDist));
        });

        joystickZone.addEventListener('touchend', (e) => {
            e.preventDefault();
            this.joystickActive = false;
            this.dx = 0;
            this.dz = 0;
        });

        // Altitude buttons
        const btnUp = document.getElementById('btn-up');
        const btnDown = document.getElementById('btn-down');
        const btnPhoto = document.getElementById('btn-photo');

        btnUp.addEventListener('touchstart', (e) => { e.preventDefault(); this.ascend = true; });
        btnUp.addEventListener('touchend', (e) => { e.preventDefault(); this.ascend = false; });
        btnDown.addEventListener('touchstart', (e) => { e.preventDefault(); this.descend = true; });
        btnDown.addEventListener('touchend', (e) => { e.preventDefault(); this.descend = false; });
        btnPhoto.addEventListener('touchstart', (e) => {
            e.preventDefault();
            this.photoPressed = true;
            this.photoConsumed = false;
        });
    }

    update() {
        if (!this.isMobile) {
            // Keyboard input
            this.dx = 0;
            this.dz = 0;
            if (this.keys['KeyA'] || this.keys['ArrowLeft']) this.dx = -1;
            if (this.keys['KeyD'] || this.keys['ArrowRight']) this.dx = 1;
            if (this.keys['KeyW'] || this.keys['ArrowUp']) this.dz = -1;
            if (this.keys['KeyS'] || this.keys['ArrowDown']) this.dz = 1;
            this.ascend = this.keys['Space'] || false;
            this.descend = this.keys['ShiftLeft'] || this.keys['ShiftRight'] || false;
        }
    }

    consumePhoto() {
        if (this.photoPressed && !this.photoConsumed) {
            this.photoConsumed = true;
            this.photoPressed = false;
            return true;
        }
        return false;
    }

    resetPhoto() {
        this.photoPressed = false;
        this.photoConsumed = false;
    }
}
