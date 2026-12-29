import { describe, expect, it } from "vitest";
import { isSuccessfulHeliusTransaction } from "../src/providers/helius";

describe("Helius transaction status", () => {
  it("marks transactions with null meta.err as successful", () => {
    expect(isSuccessfulHeliusTransaction({ meta: { err: null } })).toBe(true);
  });

  it("marks transactions with an execution error as failed", () => {
    expect(isSuccessfulHeliusTransaction({ meta: { err: { InstructionError: [0, "Custom"] } } })).toBe(false);
  });

  it("treats missing metadata as success only when no error is present", () => {
    expect(isSuccessfulHeliusTransaction({})).toBe(true);
  });
});
