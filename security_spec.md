# Security Specification — SLIDE MAKER

## 1. Data Invariants
1. **User Profile Isolation (PII Protection):** `users/{userId}` stores email addresses and profile metadata. Only the authenticated owner (`request.auth.uid == userId`) or a verified Admin (`isAdmin()`) can `get` or `update` a profile. Collection `list` queries on `users` are permitted solely for verified Admins. Normal users cannot set or mutate `status`.
2. **Deck Ownership & Moderation:** Every document in `decks/{deckId}` must have a valid `ownerId` matching `request.auth.uid` on create. Verified owners or verified Admins can read, update, or delete decks; `ownerId` and `createdAt` remain strictly immutable after creation.
3. **Admin Privileges & Audit Trail:** `admins/{adminUid}` and `auditLogs/{logId}` are gated exclusively to verified Admins (`request.auth.token.email_verified == true` matching the primary admin email or an entry in `/admins/{uid}`). Audit logs are append-only (`update` and `delete` denied).
4. **Strict Payload Boundaries:** Unknown/shadow fields are rejected via `keys().hasAll(...)` + `keys().hasOnly(...)` on create and `diff(existing()).affectedKeys().hasOnly(...)` on update. All strings have explicit `.size()` bounds and IDs match `^[a-zA-Z0-9_\-]+$`.
5. **Admin Passcode Session Security:** Admin passcode verification runs exclusively on `/api/admin/*` with `scrypt` hashing (`claimed` mode) or timing-safe comparison against `process.env.ADMIN_PASSCODE`, IP brute-force rate limiting, and in-memory signed Bearer tokens.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Unauthenticated Deck Read:** Anonymous client attempts `get /decks/demo_1` -> `PERMISSION_DENIED`.
2. **Cross-Tenant Deck Read:** Non-admin User B attempts `get /decks/userA_deck1` -> `PERMISSION_DENIED`.
3. **Unscoped List Query:** Non-admin User attempts `list /decks` without `where('ownerId', '==', uid)` -> `PERMISSION_DENIED`.
4. **PII Enumeration:** Non-admin User B attempts `list /users` or `get /users/userA` -> `PERMISSION_DENIED`.
5. **Identity Spoofing on Create:** User B creates `/decks/d1` with `ownerId: "userA"` -> `PERMISSION_DENIED`.
6. **Self-Assigned Admin Privilege:** Normal User attempts `create /admins/userB` -> `PERMISSION_DENIED`.
7. **Self-Status Tampering:** Normal User updates `/users/userA` setting `status: "active"` after suspension -> `PERMISSION_DENIED`.
8. **Shadow Field Injection on Update:** User A updates `/decks/d1` adding `role: "admin"` -> `PERMISSION_DENIED`.
9. **Immutable Field Tampering:** User A updates `/decks/d1` changing `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
10. **Audit Log Tampering:** Even an Admin attempts `update` or `delete` on `/auditLogs/log1` -> `PERMISSION_DENIED`.
11. **Array & Size Overflow:** User A creates `/decks/d1` with `slides` size > 50 or `title` > 160 chars -> `PERMISSION_DENIED`.
12. **Unverified Email Spoof:** User with `email_verified: false` (even matching admin email) attempts admin read/write -> `PERMISSION_DENIED`.
