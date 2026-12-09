import { describe, expect, it } from "@jest/globals";
import { MEET_HOURS, meetAt, nextDays } from "../../services/cleanupTimes";

describe("cleanup day and time pickers", () => {
  it("offers the next days starting tomorrow, at local midnight", () => {
    const days = nextDays(7, new Date(2026, 11, 30, 21, 15));
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual(new Date(2026, 11, 31));
    expect(days[1]).toEqual(new Date(2027, 0, 1)); // crosses the year
    days.forEach((d) => expect(d.getHours()).toBe(0));
  });

  it("builds the meeting time on the picked day", () => {
    expect(meetAt(new Date(2026, 11, 12), 6)).toEqual(new Date(2026, 11, 12, 6, 0, 0, 0));
  });

  it("every choice is at least an hour ahead, as the server requires", () => {
    const now = new Date(2026, 11, 9, 23, 30);
    for (const d of nextDays(7, now)) for (const h of MEET_HOURS) {
      expect(meetAt(d, h).getTime() - now.getTime()).toBeGreaterThanOrEqual(60 * 60 * 1000);
    }
  });

  it("no choice is more than 30 days ahead", () => {
    const now = new Date(2026, 11, 9, 0, 1);
    const last = nextDays(7, now).at(-1)!;
    expect(meetAt(last, Math.max(...MEET_HOURS)).getTime() - now.getTime()).toBeLessThan(30 * 86400 * 1000);
  });
});
