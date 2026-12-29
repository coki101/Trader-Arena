# Third-party notices

## Adapted source code and runtime dependency

### Solana Foundation — community/supabase-auth

- Repository: https://github.com/solana-foundation/templates/tree/main/community/supabase-auth
- Inspected revision: f4db6e9e48f07d09ae03b90ab11d53269015f752
- License: MIT
- Original copyright: Copyright (c) 2022-2025
- Adapted components: SIWS message construction, serialized Supabase wallet auth flow and connected identity matching in src/modules/auth/wallet-auth.ts and src/components/providers/auth-provider.tsx.
- Modifications: adapted to Trader Arena route layout and wallet UI; no seed phrase/private key handling; custom session state; source attribution comment is present in the adapted wallet auth module.

### Blixtrade — solana-wallet-tracker

- Repository: https://github.com/blixtrade/solana-wallet-tracker
- Pinned revision: 6b3b2955623b9b09f3c99890d4cf87941c7c6d94
- License: MIT
- Original copyright: Copyright (c) 2026 Blix Trade
- Usage: runtime Git dependency used for the raw transaction balance-delta parser and wallet helper exports. It is not vendored into this repository.

## Reference-only source repositories

These repositories were inspected for algorithms, data contracts, tests or architecture. Their implementation source is not currently vendored as production modules:

| Project | Revision | License | Use |
|---|---|---|---|
| Solana Foundation Trading Portfolio | f0454d60839bdead1a421f9f874f75171777599d | Apache-2.0 | Swap normalization and coverage reference |
| Blixtrade Solana PnL Tracker | cb6a0f5ff966018a08009107a3a9a83ec2565fcd | MIT | PnL regression reference |
| DoradoDevs Solana Wallet PnL Tracker | 1aaeda86199f8d39f3249f1818683e487154e4aa | MIT | Parser/indexer/FIFO architecture reference |
| Blixtrade Pump.fun Tracker | b4d617dde0f8bbc0bf123e8de0e042e3be07a2f8 | MIT | Deferred launch/migration discovery |
| Helius TypeScript SDK | f443c39689a058e742939a11645cb8eae611e121 | MIT | RPC method and provider documentation reference |

## MIT license text

The following MIT license notice applies to MIT-licensed components listed above. Preserve the relevant copyright notice when redistributing copies or substantial portions of the corresponding upstream software.

MIT License

Copyright (c) 2022-2025 Solana Foundation template contributors
Copyright (c) 2026 Blix Trade

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

The reference-only Apache-2.0 source is not copied into Trader Arena. If it is later incorporated, retain its Apache license, copyright and NOTICE content as applicable.
