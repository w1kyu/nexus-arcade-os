import { describe, it, expect } from 'vitest';
import {
  MAPS,
  TOWER_TYPES,
  CREEP_TYPES,
  createGameState,
  canPlaceTower,
  placeTower,
  upgradeTower,
  sellTower,
  startNextWave,
  stepSimulation,
  isRoadTile,
  isObstacleTile,
  generateWaves,
  getUpgradeCost,
} from '../../src/apps/griddefense/logic.js';

describe('Grid Defense Logic', () => {
  it('defines 10+ distinct playable maps with valid paths', () => {
    expect(MAPS.length).toBeGreaterThanOrEqual(10);
    for (const map of MAPS) {
      expect(map.id).toBeDefined();
      expect(map.name).toBeDefined();
      expect(map.paths.length).toBeGreaterThanOrEqual(1);
      for (const path of map.paths) {
        expect(path.length).toBeGreaterThanOrEqual(2);
        for (const wp of path) {
          expect(wp.x).toBeGreaterThanOrEqual(0);
          expect(wp.x).toBeLessThan(16);
          expect(wp.y).toBeGreaterThanOrEqual(0);
          expect(wp.y).toBeLessThan(12);
        }
      }
    }
  });

  it('defines 6 tower types with distinct characteristics', () => {
    const keys = Object.keys(TOWER_TYPES);
    expect(keys.length).toBe(6);
    expect(keys).toContain('pulse');
    expect(keys).toContain('plasma');
    expect(keys).toContain('frost');
    expect(keys).toContain('tesla');
    expect(keys).toContain('railgun');
    expect(keys).toContain('disruptor');

    for (const key of keys) {
      const t = TOWER_TYPES[key];
      expect(t.cost).toBeGreaterThan(0);
      expect(t.range).toBeGreaterThan(50);
      expect(t.damage).toBeGreaterThan(0);
      expect(t.fireRate).toBeGreaterThan(0);
    }
  });

  it('defines creep varieties including boss and armored creeps', () => {
    expect(CREEP_TYPES.scout).toBeDefined();
    expect(CREEP_TYPES.runner).toBeDefined();
    expect(CREEP_TYPES.tank).toBeDefined();
    expect(CREEP_TYPES.regen).toBeDefined();
    expect(CREEP_TYPES.shielded).toBeDefined();
    expect(CREEP_TYPES.boss).toBeDefined();

    expect(CREEP_TYPES.tank.armor).toBeGreaterThan(0);
    expect(CREEP_TYPES.boss.isBoss).toBe(true);
    expect(CREEP_TYPES.boss.baseHp).toBeGreaterThan(CREEP_TYPES.scout.baseHp);
  });

  it('generates scaled waves with boss encounters every 5 waves', () => {
    const waves = generateWaves(20);
    expect(waves.length).toBe(20);
    expect(waves[4].groups.some((g) => g.type === 'boss')).toBe(true);
    expect(waves[9].groups.some((g) => g.type === 'boss')).toBe(true);
    expect(waves[14].groups.some((g) => g.type === 'boss')).toBe(true);
    expect(waves[19].groups.some((g) => g.type === 'boss')).toBe(true);
  });

  it('enforces road and obstacle placement constraints', () => {
    const state = createGameState(0, 500, 20);
    // On Map 0, path has (0, 3) to (5, 3)
    expect(isRoadTile(state.mapDef, 2, 3)).toBe(true);
    expect(canPlaceTower(state, 2, 3, 'pulse')).toBe(false);

    // Obstacle check
    if (state.mapDef.obstacles?.length) {
      const [ox, oy] = state.mapDef.obstacles[0];
      expect(isObstacleTile(state.mapDef, ox, oy)).toBe(true);
      expect(canPlaceTower(state, ox, oy, 'pulse')).toBe(false);
    }

    // Buildable tile check
    const emptyGx = 1;
    const emptyGy = 1;
    expect(isRoadTile(state.mapDef, emptyGx, emptyGy)).toBe(false);
    expect(canPlaceTower(state, emptyGx, emptyGy, 'pulse')).toBe(true);
  });

  it('handles tower purchasing, upgrading and selling properly', () => {
    const state = createGameState(0, 500, 20);
    const initialCredits = state.credits;
    const tower = placeTower(state, 1, 1, 'pulse');
    expect(tower).not.toBeNull();
    expect(state.towers.length).toBe(1);
    expect(state.credits).toBe(initialCredits - TOWER_TYPES.pulse.cost);

    // Tower stats at level 1
    expect(tower.level).toBe(1);
    const costLvl2 = getUpgradeCost(tower);
    expect(costLvl2).toBeGreaterThan(0);

    // Upgrade to level 2
    const upgraded = upgradeTower(state, 0);
    expect(upgraded).toBe(true);
    expect(tower.level).toBe(2);
    expect(tower.damage).toBeGreaterThan(TOWER_TYPES.pulse.damage);

    // Sell tower
    const refund = sellTower(state, 0);
    expect(refund).toBeGreaterThan(0);
    expect(state.towers.length).toBe(0);
  });

  it('progresses wave spawning and simulation steps', () => {
    const state = createGameState(0, 1000, 20);
    placeTower(state, 1, 4, 'pulse'); // placed right next to road y=3

    const started = startNextWave(state);
    expect(started).toBe(true);
    expect(state.waveInProgress).toBe(true);
    expect(state.spawnQueue.length).toBeGreaterThan(0);

    // Step simulation 2.0 seconds
    for (let i = 0; i < 20; i++) {
      stepSimulation(state, 0.1);
    }
    // Should have spawned creeps and they should have moved
    expect(state.creeps.length).toBeGreaterThan(0);
    expect(state.creeps[0].x).toBeGreaterThan(0);
  });

  it('counts a boss that is killed, not one that gets through', () => {
    const state = createGameState(0, 5000);
    const boss = (/** @type {object} */ more) => ({
      ...{ id: 9, type: 'boss', isBoss: true, x: 100, y: 100, speed: 0, pathIndex: 0, waypointIndex: 1 },
      ...{ hp: 1, maxHp: 1, shieldHp: 0, maxShieldHp: 0, bounty: 1, score: 1, size: 9, distanceTraveled: 0 },
      ...{ slowTimer: 0, slowFactor: 1, dotTimer: 0, dotDamage: 0 },
      ...more,
    });
    state.creeps.push(/** @type {any} */ (boss({ waypointIndex: 99 })));
    stepSimulation(state, 0.01);
    expect([state.creeps.length, state.bossesKilled]).toEqual([0, 0]);
    state.creeps.push(/** @type {any} */ (boss({ hp: 0 })));
    stepSimulation(state, 0.01);
    expect([state.creeps.length, state.bossesKilled]).toEqual([0, 1]);
  });

  it('a splash hit also reaches the creeps after one that it kills', () => {
    const state = createGameState(0, 500, 20);
    const creep = () => ({
      type: 'scout',
      x: 100,
      y: 100,
      hp: 1,
      shieldHp: 0,
      speed: 0,
      bounty: 5,
      score: 10,
      pathIndex: 0,
      waypointIndex: 1,
    });
    state.creeps = /** @type {any} */ ([creep(), creep(), creep()]);
    state.projectiles = /** @type {any} */ ([
      { x: 100, y: 100, targetX: 100, targetY: 100, speed: 400, damage: 40, splashRadius: 65, life: 1 },
    ]);
    stepSimulation(state, 0.001);
    expect(state.score).toBe(30);
    expect(state.lives).toBe(20);
  });
});
