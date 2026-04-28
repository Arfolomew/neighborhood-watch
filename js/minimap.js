// Minimap - standard north-up with rotating player arrow

export class Minimap {
    constructor() {
        this.canvas = document.getElementById('minimap');
        this.ctx = this.canvas.getContext('2d');
        this.size = 160;
        this.worldRange = 120;
        this.heading = 0; // current arrow angle on canvas
    }

    update(dronePosition, droneVelocity, violations, enemies, cameraYaw) {
        const ctx = this.ctx;
        const s = this.size;
        const cx = s / 2;
        const cy = s / 2;
        const scale = s / this.worldRange;

        ctx.clearRect(0, 0, s, s);

        // Circle clip + background
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, s / 2 - 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = 'rgba(10, 15, 30, 0.85)';
        ctx.fillRect(0, 0, s, s);

        // Grid (world-aligned, scrolls with drone)
        ctx.strokeStyle = 'rgba(100, 100, 100, 0.3)';
        ctx.lineWidth = 0.5;
        const grid = 40;
        for (let off = -200; off <= 200; off += grid) {
            const gx = cx + (off - (dronePosition.x % grid)) * scale;
            const gy = cy + (off - (dronePosition.z % grid)) * scale;
            ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, s); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(s, gy); ctx.stroke();
        }

        // Violations - yellow pulsing dots
        const pulse = 0.6 + Math.sin(Date.now() * 0.004) * 0.4;
        violations.forEach(v => {
            const px = cx + (v.x - dronePosition.x) * scale;
            const py = cy + (v.z - dronePosition.z) * scale;
            if (px < -10 || px > s + 10 || py < -10 || py > s + 10) return;
            ctx.beginPath();
            ctx.arc(px, py, 4, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 200, 0, ${pulse})`;
            ctx.fill();
        });

        // Enemies - red dots
        enemies.forEach(e => {
            const px = cx + (e.x - dronePosition.x) * scale;
            const py = cy + (e.z - dronePosition.z) * scale;
            if (px < -10 || px > s + 10 || py < -10 || py > s + 10) return;
            ctx.beginPath();
            ctx.arc(px, py, 3, 0, Math.PI * 2);
            ctx.fillStyle = e.state === 'chasing' ? '#ff4444' : '#aa3333';
            ctx.fill();
        });

        // Player arrow at center - rotates to face movement direction
        // Canvas: +x = right, +y = down. Arrow at rotation 0 points UP (-y).
        // atan2(vx, -vz) converts world velocity to canvas rotation.
        const speed = Math.sqrt(droneVelocity.x ** 2 + droneVelocity.z ** 2);
        if (speed > 0.3) {
            const target = Math.atan2(droneVelocity.x, -droneVelocity.z);
            // Smooth rotation
            let diff = target - this.heading;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            this.heading += diff * 0.15;
        }

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(this.heading);
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(-4, 5);
        ctx.lineTo(0, 2);
        ctx.lineTo(4, 5);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#00ff00';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();

        // Border
        ctx.restore();
        ctx.beginPath();
        ctx.arc(cx, cy, s / 2 - 2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 2;
        ctx.stroke();
    }
}
