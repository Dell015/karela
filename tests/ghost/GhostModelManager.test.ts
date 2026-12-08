import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { HistoricalRun } from '../../services/engines/AdaptiveGhostEngine';

let runs: HistoricalRun[] = [];
jest.doMock('../../services/database/sqlite/database', () => ({ db: {
  getAllSync: () => runs,
  getFirstSync: () => null,
  execSync: () => undefined,
  runSync: () => undefined,
} }));
const { getGhost } = jest.requireActual<typeof import('../../services/engines/GhostModelManager')>('../../services/engines/GhostModelManager');
const savedRun = (id: number): HistoricalRun => ({
  id, date: Date.now(), distance: id * 1000, duration: id * 600, avg_speed: 6,
  path_data: JSON.stringify([{ latitude: 17, longitude: 121, timestamp: 0 }, { latitude: 17.01, longitude: 121, timestamp: id * 600000 }]),
});
beforeEach(() => { runs = []; });

describe('route-free fallback ladder and RQ1 arm', () => {
  it('zero runs produces an active Ani Pacer target', () => {
    expect(getGhost()).toMatchObject({ type: 'ani_pacer', speedMps: 1.4 });
  });
  it.each([1, 2])('%s runs use the longest saved performance without coordinates', count => {
    runs = Array.from({ length: count }, (_, i) => savedRun(i + 1));
    const ghost = getGhost();
    expect(ghost.type).toBe('personal_best');
    if (ghost.type !== 'personal_best') throw Error('Wrong tier');
    expect(ghost.samples[ghost.samples.length - 1].meters).toBe(count * 1000);
    expect(ghost).not.toHaveProperty('waypoints');
  });
  it('three runs produce an adaptive target even without a reference route', () => {
    runs = [1, 2, 3].map(id => ({ ...savedRun(id), path_data: '[]' }));
    expect(getGhost().type).toBe('adaptive');
    expect(getGhost()).not.toHaveProperty('waypoints');
  });
  it('the static RQ1 arm keeps personal best after the third run', () => {
    runs = [1, 2, 3].map(savedRun);
    expect(getGhost({ studyGroup: 'static' }).type).toBe('personal_best');
    expect(getGhost({ studyGroup: 'adaptive' }).type).toBe('adaptive');
  });
});
