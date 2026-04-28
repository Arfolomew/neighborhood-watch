// Effects - particles, screen shake, flash

export class EffectsManager {
    constructor() {
        this.shakeIntensity = 0;
        this.shakeDecay = 5;
    }

    shake(intensity = 0.5) {
        this.shakeIntensity = intensity;
    }

    flash() {
        const el = document.getElementById('white-flash');
        el.classList.remove('hidden');
        requestAnimationFrame(() => {
            el.style.animation = 'none';
            requestAnimationFrame(() => {
                el.style.animation = 'flashFade 0.3s ease-out forwards';
                setTimeout(() => el.classList.add('hidden'), 300);
            });
        });
    }

    showVignette() {
        const el = document.getElementById('red-vignette');
        el.classList.remove('hidden');
        requestAnimationFrame(() => {
            el.style.animation = 'none';
            requestAnimationFrame(() => {
                el.style.animation = 'vignettePulse 0.5s ease-in-out';
                setTimeout(() => el.classList.add('hidden'), 500);
            });
        });
    }

    update(dt, camera) {
        if (this.shakeIntensity > 0) {
            camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
            camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.5;
            camera.position.z += (Math.random() - 0.5) * this.shakeIntensity;
            this.shakeIntensity *= Math.exp(-this.shakeDecay * dt);
            if (this.shakeIntensity < 0.01) this.shakeIntensity = 0;
        }
    }
}
