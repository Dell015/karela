import { describe, expect, it } from '@jest/globals';
import { ghostDistanceAt, predictPace, type DecayModel } from '../../services/engines/AdaptiveGhostEngine';

const model: DecayModel = { P_baseline: 2.5, lambda: 0.01, t_fatigue: 600, confidence: 0.6, runCount: 6, lastUpdated: 0 };

describe('AEDFM distance integral using the existing per-minute lambda', () => {
  it('starts at zero and ignores negative elapsed time', () => {
    expect(ghostDistanceAt(0, model)).toBe(0);
    expect(ghostDistanceAt(-30, model)).toBe(0);
  });
  it('is linear before fatigue and continuous at its onset', () => {
    expect(ghostDistanceAt(300, model)).toBeCloseTo(765, 8);
    expect(ghostDistanceAt(600, model)).toBeCloseTo(1530, 8);
    expect(ghostDistanceAt(600.000001, model)).toBeCloseTo(1530, 4);
  });
  it('integrates the exponential after fatigue without changing time units', () => {
    const ratePerSecond = model.lambda / 60;
    const expected = 1.02 * model.P_baseline * (600 + (1 - Math.exp(-ratePerSecond * 600)) / ratePerSecond);
    expect(ghostDistanceAt(1200, model)).toBeCloseTo(expected, 8);
  });
  it.each([0, 1e-14, 1e-10])('has a stable linear limit for lambda=%s', lambda => {
    expect(ghostDistanceAt(3600, { ...model, lambda })).toBeCloseTo(1.02 * 2.5 * 3600, 3);
  });
  it('increases over time across and beyond fatigue onset', () => {
    let previous = 0;
    for (let t = 1; t <= 7200; t += 7) {
      const next = ghostDistanceAt(t, model);
      expect(next).toBeGreaterThan(previous);
      previous = next;
    }
  });
  it.each([100, 600, 900, 1800])('its derivative matches the unchanged forecast at t=%s', t => {
    const h = 0.001;
    const derivative = (ghostDistanceAt(t + h, model) - ghostDistanceAt(t - h, model)) / (2 * h);
    expect(derivative).toBeCloseTo(predictPace(model, t) * 1.02, 5);
  });
  it('handles invalid inputs without NaN or Infinity', () => {
    expect(ghostDistanceAt(NaN, model)).toBe(0);
    expect(ghostDistanceAt(10, { ...model, P_baseline: 0 })).toBe(0);
  });
});
