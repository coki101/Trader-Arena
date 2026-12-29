const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isSolanaAddress(value: unknown): value is string {
  return typeof value === "string" && BASE58.test(value);
}

export function shortenAddress(value: string): string {
  return value.length > 12 ? `${value.slice(0, 5)}…${value.slice(-5)}` : value;
}
