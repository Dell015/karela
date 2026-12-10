import { describe, expect, it } from '@jest/globals';
import { gapText, summarizeGhost } from '../../services/ghostSummary';

describe('ghost summary', () => {
  it('says you won and weights "ahead" by time', () => {
    const s = summarizeGhost({ samples: [[0, 0], [10, -5], [20, 10], [40, 30]], finalLead: 30, ghostSeconds: 200 }, 'adaptive');
    expect(s.result).toBe('won');
    expect(s.headline).toBe('You beat your adaptive ghost by 30 m');
    expect(s.aheadPct).toBe(50); // ahead from 20 s to 40 s of 40 s
    expect(s.bestLead).toBe(30);
    expect(s.worstGap).toBe(5);
  });
  it('says the ghost won, and calls a tiny gap even', () => {
    expect(summarizeGhost({ samples: [[0, 0], [60, -1200]], finalLead: -1200, ghostSeconds: 10 }, 'ani_pacer').headline)
      .toBe('Ani Pacer finished 1.2 km ahead');
    expect(summarizeGhost({ samples: [[0, 0]], finalLead: 3, ghostSeconds: null }, 'personal_best').result).toBe('even');
  });
  it('formats gaps', () => {
    expect(gapText(-35.4)).toBe('35 m');
    expect(gapText(1540)).toBe('1.5 km');
  });
});
