// Minimap - standard north-up with rotating player arrow

export class Minimap {
    constructor() {
        this.canvas = document.getElementById('minimap');
        this.ctx = this.canvas.getContext('2d');
        this.size = 160;
        this.worldRange = 350; // wider range to see all 5 zones
        this.heading = 0;
    }

    update(dronePosition, droneVelocity, targets, enemies, cameraYaw) {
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

        // Grid
        ctx.strokeStyle = 'rgba(100, 100, 100, 0.3)';
        ctx.lineWidth = 0.5;
        const grid = 40;
        for (let off = -400; off <= 400; off += grid) {
            const gx = cx + (off - (dronePosition.x % grid)) * scale;
            const gy = cy + (off - (dronePosition.z % grid)) * scale;
            ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, s); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(s, gy); ctx.stroke();
        }

        // Target icons
        const pulse = 0.6 + Math.sin(Date.now() * 0.004) * 0.4;
        for (const t of targets) {
            const px = cx + (t.x - dronePosition.x) * scale;
            const py = cy + (t.z - dronePosition.z) * scale;
            if (px < -10 || px > s + 10 || py < -10 || py > s + 10) continue;

            ctx.save();
            ctx.translate(px, py);

            if (t.destroyed) {
                // Green dot for destroyed
                ctx.beginPath();
                ctx.arc(0, 0, 2, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(0, 255, 68, 0.4)';
                ctx.fill();
            } else {
                switch (t.type) {
                    case 'tower':
                        // Large triangle
                        ctx.beginPath();
                        ctx.moveTo(0, -6);
                        ctx.lineTo(-5, 5);
                        ctx.lineTo(5, 5);
                        ctx.closePath();
                        if (t.shielded) {
                            ctx.fillStyle = `rgba(68, 68, 255, ${pulse})`;
                            ctx.fill();
                            ctx.strokeStyle = '#4444ff';
                        } else {
                            const hpRatio = t.hp / t.maxHp;
                            ctx.fillStyle = `rgba(255, ${Math.floor(50 * hpRatio)}, 0, ${pulse})`;
                            ctx.fill();
                            ctx.strokeStyle = '#ff2200';
                        }
                        ctx.lineWidth = 1;
                        ctx.stroke();
                        break;

                    case 'shield':
                        // Diamond
                        ctx.beginPath();
                        ctx.moveTo(0, -4);
                        ctx.lineTo(3, 0);
                        ctx.lineTo(0, 4);
                        ctx.lineTo(-3, 0);
                        ctx.closePath();
                        ctx.fillStyle = `rgba(68, 68, 255, ${pulse * 0.8})`;
                        ctx.fill();
                        break;

                    case 'repeater':
                        // Small triangle
                        ctx.beginPath();
                        ctx.moveTo(0, -3);
                        ctx.lineTo(-3, 3);
                        ctx.lineTo(3, 3);
                        ctx.closePath();
                        ctx.fillStyle = `rgba(0, 170, 255, ${pulse * 0.7})`;
                        ctx.fill();
                        break;

                    case 'camera':
                        // Square
                        ctx.fillStyle = `rgba(255, 100, 0, ${pulse * 0.6})`;
                        ctx.fillRect(-2, -2, 4, 4);
                        break;

                    case 'speaker':
                        // Circle
                        ctx.beginPath();
                        ctx.arc(0, 0, 2, 0, Math.PI * 2);
                        ctx.fillStyle = `rgba(255, 68, 0, ${pulse * 0.5})`;
                        ctx.fill();
                        break;
                }
            }
            ctx.restore();
        }

        // Enemies - red dots
        for (const e of enemies) {
            const px = cx + (e.x - dronePosition.x) * scale;
            const py = cy + (e.z - dronePosition.z) * scale;
            if (px < -10 || px > s + 10 || py < -10 || py > s + 10) continue;
            ctx.beginPath();
            ctx.arc(px, py, 3, 0, Math.PI * 2);
            ctx.fillStyle = e.state === 'chasing' ? '#ff4444' : '#aa3333';
            ctx.fill();
        }

        // Player arrow at center
        const speed = Math.sqrt(droneVelocity.x ** 2 + droneVelocity.z ** 2);
        if (speed > 0.3) {
            const target = Math.atan2(droneVelocity.x, -droneVelocity.z);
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
