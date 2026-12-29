import { describe, expect, it } from "vitest";
import {
  exactQuoteAmount,
  exactTokenQuantity,
  getWalletTokenBalanceDeltas,
  hasUnsupportedMultiAssetChanges,
  USDC_MINT,
} from "../src/modules/ingestion/balance-deltas";

const WALLET = "Wallet111111111111111111111111111111111111";

function tokenBalance(mint: string, amount: string, decimals: number) {
  return { owner: WALLET, mint, uiTokenAmount: { amount, decimals } };
}

describe("precision-safe Helius balance deltas", () => {
  it("reconstructs token quantity from raw integer balances beyond Number precision", () => {
    const tx = {
      meta: {
        preTokenBalances: [tokenBalance("MEME", "900719925474099312345", 6)],
        postTokenBalances: [tokenBalance("MEME", "900719925474100546912", 6)],
      },
    };
    const deltas = getWalletTokenBalanceDeltas(tx, WALLET);
    expect(deltas.invalid).toBe(false);
    expect(exactTokenQuantity(deltas, "MEME", "buy")).toBe("1.234567");
  });

  it("keeps stablecoin quote legs separate from the traded token", () => {
    const tx = {
      meta: {
        preTokenBalances: [
          tokenBalance("MEME", "1000000", 6),
          tokenBalance(USDC_MINT, "90000000", 6),
        ],
        postTokenBalances: [
          tokenBalance("MEME", "2500000", 6),
          tokenBalance(USDC_MINT, "88000000", 6),
        ],
      },
    };
    const deltas = getWalletTokenBalanceDeltas(tx, WALLET);
    expect(hasUnsupportedMultiAssetChanges(deltas)).toBe(false);
    expect(exactTokenQuantity(deltas, "MEME", "buy")).toBe("1.5");
    expect(exactQuoteAmount(tx, deltas, WALLET, "USD", "buy")).toBe("2");
  });

  it("withholds multi-token swaps that cannot be safely represented as one leg", () => {
    const tx = {
      meta: {
        preTokenBalances: [
          tokenBalance("MEME", "0", 6),
          tokenBalance("OTHER", "1000000", 6),
        ],
        postTokenBalances: [
          tokenBalance("MEME", "2000000", 6),
          tokenBalance("OTHER", "0", 6),
        ],
      },
    };
    const deltas = getWalletTokenBalanceDeltas(tx, WALLET);
    expect(hasUnsupportedMultiAssetChanges(deltas)).toBe(true);
  });

  it("reconstructs SOL quote quantity from integer lamport balances and fee", () => {
    const tx = {
      transaction: { message: { accountKeys: [WALLET, "Other111111111111111111111111111111111"] } },
      meta: {
        preBalances: [1000000000, 0],
        postBalances: [800000000, 0],
        fee: 5000,
        preTokenBalances: [],
        postTokenBalances: [],
      },
    };
    const deltas = getWalletTokenBalanceDeltas(tx, WALLET);
    expect(exactQuoteAmount(tx, deltas, WALLET, "SOL", "buy")).toBe("0.199995");
  });
});
