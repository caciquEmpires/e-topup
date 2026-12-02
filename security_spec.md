# E-TOPUP Gift Card Receipt — Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}`, `/users/{userId}/catalogItems/{itemId}`, and `/users/{userId}/orders/{orderId}` belongs exclusively to `userId`. Only an authenticated user with `request.auth.uid == userId` and `request.auth.token.email_verified == true` may read or write these documents.
2. **Identity Integrity**: `uid` (on `UserProfile`) and `ownerId` (on `CatalogItem` and `GiftCardOrder`) must equal `request.auth.uid` on creation and remain immutable on update.
3. **No Shadow Fields**: Every `create` enforces `keys().hasAll(...) && keys().hasOnly(...)` and every `update` enforces `affectedKeys().hasOnly(...)`.
4. **Type & Boundary Safety**: Every string field has strict `.size()` bounds; numeric quantities (`quantity >= 1`), prices (`>= 0`), and enum values (`paymentMethod`, `paymentStatus`) are validated on both `create` and `update`.
5. **Temporal Integrity**: `createdAt` and `updatedAt` are strictly validated against `request.time`; `createdAt` is immutable on update.
6. **PII Isolation**: Customer WhatsApp numbers and merchant email addresses reside strictly inside owner-only `/users/{userId}` paths with zero blanket `isSignedIn()` read/list access.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated read/write to `/users/userA/orders/ord1`.
2. Authenticated non-owner (`userB`) reading `/users/userA/orders/ord1`.
3. Unverified email (`email_verified: false`) creating an order under `/users/userA/orders/ord1`.
4. Identity spoofing: `userB` creating `/users/userB/orders/ord1` with `ownerId: "userA"`.
5. Shadow field injection: `userA` creating an order with extra `isAdmin: true` ghost field.
6. Invalid document ID poisoning: `userA` creating `/users/userA/orders/bad$id` or 500-char ID.
7. Terminal state bypass: attempting to mutate `totalAmount` or `receiptNumber` of an `ANNULÉ` or `REMBOURSÉ` order without allowed status correction keys, or mutating `ownerId`/`createdAt` on update.
8. Negative price/quantity poisoning: `quantity: 0` or `unitSellingPrice: -10`.
9. Invalid enum poisoning: `paymentStatus: "FREE"` or `paymentMethod: "Crypto"`.
10. String overflow / Denial-of-Wallet: `note` > 500 chars or `customerName` > 120 chars.
11. Timestamp forgery: client passing `createdAt` != `request.time`.
12. Blanket query scraping: `list` on `/users/{userId}/orders` by non-owner `userB`.
