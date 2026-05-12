// Level configuration

export const LEVELS = {
    1: {
        name: 'SIGNAL',
        subtitle: 'DESTROY ALL SURVEILLANCE INFRASTRUCTURE',
        zoneCount: 5,
        zoneRadius: 60,
        enemyCount: { initial: 1, max: 3 },
        enemyPatrolSpeed: 5,
        enemyChaseSpeed: 9,
        timeLimit: 180,
    },
    2: {
        name: 'BLACKOUT',
        subtitle: 'DESTROY THE REGIME INFRASTRUCTURE',
        cameraCount: 6,
        chargingStationCount: 2,
        empCharges: 5,
        enemyCount: { initial: 4, max: 8 },
        enemyPatrolSpeed: 6,
        enemyChaseSpeed: 12,
        timeLimit: 180,
    }
};
