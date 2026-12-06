# E-TOPUP Platform — Security Specification

## 1. Data Invariants
1. **Strict Ownership & Admin Separation**: Merchant documents under `/users/{userId}` remain strictly owner-scoped. Customer documents (`/clients/{uid}`, `/clients/{uid}/sessions/{sessionId}`, `/clientWallets/{walletId}`, `/clientDeposits/{depositId}`, `/clientOrders/{orderId}`, `/clientLedger/{txId}`, `/clientNotifications/{notifId}`) are readable/writable only by the verified owner (`request.auth.uid == ownerUid && request.auth.token.email_verified == true`) or the verified merchant Admin (`harrysthilaire98@gmail.com`).
2. **Independent Multi-Currency Wallets**: Wallets use deterministic composite IDs `{uid}_{currency}` (`HTG`, `DOP`, `USD`). Clients may initialize a wallet strictly at `balance == 0` and can never self-credit money outside validated loyalty-point conversion batches.
3. **Immutable Financial Ledger**: `/clientLedger/{txId}` forbids both `update` and `delete` for everyone (including Admin). Every deposit, purchase, refund, fee, loyalty conversion, referral bonus, and admin adjustment produces an append-only ledger entry with `balanceBefore`, `balanceAfter`, and `createdAt == request.time`.
4. **Atomic Wallet-Order Coupling**: Creating a `/clientOrders/{orderId}` requires `get()` verification against published `/publicCatalog/{itemId}` pricing (and active `/promoCodes/{codeId}` if applied) plus `getAfter()` verification that the exact `totalAmount` is deducted from `/clientWallets/{uid}_{saleCurrency}` in the same `writeBatch`.
5. **No Wholesale Price Leakage**: `/publicCatalog/{itemId}` and `/publicPlatforms/{platformKey}` strictly forbid supplier wholesale cost fields (`supplierPurchasePrice`, `supplierPriceUsd`, `sku`). Only client retail prices (`priceUsd`, `priceDop`, `priceHtg`) are exposed publicly. Confidential HEXZ wholesale pricing, SKUs, and supplier sync timestamps live exclusively in `/adminHexzCatalog/{productId}` (`allow read, write: if isAdmin()`).
6. **Manual Deposit & Refund Integrity**: Clients can create `/clientDeposits` only with `status == 'EN_ATTENTE'`, and request order refunds only from `refundStatus == 'AUCUN'` to `'DEMANDE'`. Only verified Admin can approve/reject deposits or issue refunds.
7. **Promo, 1% Multi-Currency Loyalty & Referral Integrity**: `/promoCodes` disallow public `list` to prevent enumeration; single-code `get` requires verified sign-in and minimum payable floor (`>= 0.01 USD` or `1 DOP/HTG`). Loyalty points earn `1%` strictly per currency (`loyaltyPointsUsd`, `loyaltyPointsDop`, `loyaltyPointsHtg`, where `100 pts = 1.00 unit` in that matching currency only — no cross-currency conversion). Referrals resolve via non-PII `/referralCodes/{code}`, disallow self-referral, and award the sponsor exactly `$0.10 USD` (`10` USD pts) once per referred user on an order strictly `> $10 USD` placed within `7` days of signup.

## 2. Adversarial "Dirty Dozen" Protections
1. Unauthenticated read/write to `/clientWallets`, `/clientDeposits`, `/clientOrders`, `/clientLedger`, `/clients`, or `/users`.
2. Non-owner `userB` reading or listing `userA`'s wallets, orders, deposits, notifications, or sessions.
3. Unverified email account purchasing or requesting a deposit.
4. Client creating `/clientWallets/userB_USD` with `balance: 5000` (blocked: client creation requires `balance == 0`).
5. Client updating `/clientWallets/userA_USD` directly to increase `balance` without an admin approval or verified loyalty point deduction.
6. Client mutating or deleting a `/clientLedger/{txId}` historical transaction (blocked by `allow update, delete: if false`).
7. Client creating `/clientOrders/{orderId}` for `totalAmount: 0.01` on a `$15` catalog item (blocked via `get(/publicCatalog/{id})` price check).
8. Client applying an inactive/expired promo code or forging `discountAmount > promoMaxDiscount`.
9. Client setting their own deposit `status: 'APPROUVE'` or order `refundStatus: 'APPROUVE'`.
10. Client scraping all active promo codes via `list` on `/promoCodes` (blocked: `allow list: if isAdmin()`).
11. Unauthenticated or non-admin write to `/storeSettings`, `/depositMethods`, or `/publicCatalog`.
12. Shadow field injection (`isAdmin: true`, `supplierPurchasePrice`) or invalid ID/string overflow on any entity.
