import { describe, expect, it } from "@jest/globals";
import { FIRST_WAIT_MS, FREE_TRIES, lockoutMs, MAX_WAIT_MS, waitLabel } from "../../services/loginThrottleMath";

describe("login lockout", () => {
  it("lets the first five wrong tries through", () => {
    for (let n = 0; n < FREE_TRIES; n++) expect(lockoutMs(n)).toBe(0);
  });
  it("waits 30 s after the fifth, then doubles", () => {
    expect(lockoutMs(5)).toBe(FIRST_WAIT_MS);
    expect(lockoutMs(6)).toBe(60_000);
    expect(lockoutMs(7)).toBe(120_000);
  });
  it("never waits more than 5 minutes", () => {
    expect(lockoutMs(50)).toBe(MAX_WAIT_MS);
  });
  it("says the wait in plain words", () => {
    expect(waitLabel(30_000)).toBe("30 seconds");
    expect(waitLabel(1_000)).toBe("1 second");
    expect(waitLabel(61_000)).toBe("2 minutes");
    expect(waitLabel(60_000)).toBe("1 minute");
  });
});
