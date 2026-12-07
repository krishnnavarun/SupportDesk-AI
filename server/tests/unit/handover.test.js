import { describe, expect, it } from "vitest";
import { assertValidTransition } from "../../src/services/handover.service.js";

describe("Phase 7 Unit: Handover Finite State Machine", () => {
  it("allows valid transitions across ai, waiting_human, human, and resolved", () => {
    expect(() => assertValidTransition("ai", "waiting_human")).not.toThrow();
    expect(() => assertValidTransition("waiting_human", "human")).not.toThrow();
    expect(() => assertValidTransition("human", "ai")).not.toThrow();
    expect(() => assertValidTransition("human", "resolved")).not.toThrow();
    expect(() => assertValidTransition("resolved", "ai")).not.toThrow();
  });

  it("rejects invalid state transitions", () => {
    expect(() => assertValidTransition("resolved", "human")).toThrow(/Invalid conversation transition/);
    expect(() => assertValidTransition("resolved", "waiting_human")).toThrow(
      /Invalid conversation transition/
    );
  });
});
