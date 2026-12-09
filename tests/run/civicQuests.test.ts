import { describe, expect, it } from '@jest/globals';
import { nextQuestOffer, passingQuest, PASS_RADIUS_M } from '../../services/civicQuests';

/** A point `north` m north and `east` m east of 17.6, 121.7. */
const at = (north: number, east = 0) => ({ latitude: 17.6 + north / 111195, longitude: 121.7 + east / (111195 * Math.cos(17.6 * Math.PI / 180)) });
const node = (id: string, status: string, north: number, east = 0) => ({ id, status, category: 'drain_blockage', ...at(north, east) });
const me = at(0);
const none = new Set<string>();

describe('nextQuestOffer', () => {
  const route = [at(0), at(1000)];
  it('offers the nearest verified hazard along the planned route', () => {
    const nodes = [node('far', 'verified', 800, 50), node('near', 'verified', 300, 60), node('off', 'verified', 200, 400)];
    expect(nextQuestOffer(nodes, me, route, none)?.id).toBe('near');
  });
  it('never offers pending or expired hazards', () => {
    expect(nextQuestOffer([node('p', 'pending', 200), node('x', 'expired', 300)], me, route, none)).toBeNull();
  });
  it('offers aging hazards (they need a check most)', () => {
    expect(nextQuestOffer([node('a', 'aging', 200)], me, route, none)?.id).toBe('a');
  });
  it('skips hazards already accepted or declined', () => {
    expect(nextQuestOffer([node('n', 'verified', 300)], me, route, new Set(['n']))).toBeNull();
  });
  it('without flags, offers hazards within 300 m of the runner', () => {
    expect(nextQuestOffer([node('n', 'verified', 250)], me, [], none)?.id).toBe('n');
    expect(nextQuestOffer([node('n', 'verified', 400)], me, [], none)).toBeNull();
  });
  it("doesn't offer one the runner is already at", () => {
    expect(nextQuestOffer([node('n', 'verified', 10)], me, route, none)).toBeNull();
  });
  it('needs a location', () => {
    expect(nextQuestOffer([node('n', 'verified', 100)], null, route, none)).toBeNull();
  });
});

describe('passingQuest', () => {
  it(`asks "Still there?" within ${PASS_RADIUS_M} m`, () => {
    expect(passingQuest([node('n', 'verified', 20)], me, none)?.id).toBe('n');
    expect(passingQuest([node('n', 'verified', 40)], me, none)).toBeNull();
  });
  it('asks once per hazard', () => {
    expect(passingQuest([node('n', 'aging', 5)], me, new Set(['n']))).toBeNull();
  });
  it('ignores pending hazards (they need reports, not checks)', () => {
    expect(passingQuest([node('n', 'pending', 5)], me, none)).toBeNull();
  });
});
