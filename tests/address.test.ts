import { describe, expect, it } from "vitest";
import { isSolanaAddress, shortenAddress } from "../src/modules/wallets/address";

describe("Solana address validation", () => {
  it("accepts a valid base58 public key", () => {
    expect(isSolanaAddress("11111111111111111111111111111111")).toBe(true);
  });

  it("rejects invalid lengths and non-base58 characters", () => {
    expect(isSolanaAddress("short")).toBe(false);
    expect(isSolanaAddress("0".repeat(32))).toBe(false);
    expect(isSolanaAddress("1".repeat(45))).toBe(false);
    expect(isSolanaAddress(null)).toBe(false);
  });

  it("shortens long addresses for display", () => {
    expect(shortenAddress("11111111111111111111111111111111")).toBe("11111…11111");
  });
});
