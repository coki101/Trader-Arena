import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@blixtrade/solana-wallet-tracker"],
};

export default nextConfig;
