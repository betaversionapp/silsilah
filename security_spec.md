# Security Specification & TDD (KeluargaKita)

## Data Invariants
1. Private PII (`email`, `phone`) is strictly isolated in `/users/{userId}` and readable/writable only by the owning UID (`request.auth.uid == userId`) or an admin (`opixspy@gmail.com`).
2. Shared family collections (`/family_members`, `/family_posts`, `/family_chats`, `/family_events`, `/family_statuses`, `/family_custom_groups`, `/family_meta`, `/family_donations`, `/family_donation_entries`) require verified Firebase authentication (`email_verified == true`, `phone_number != null`, or password-provider account scoped exclusively to `@keluargakita.local` which never grants admin privileges) and enforce strict field allowlists, size bounds, and `visibility == 'family'`.
3. `ownerUid` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must match `request.time`.
4. Document IDs must match `^[a-zA-Z0-9_-]+$` and be <= 128 chars.
5. Passwords for per-user login are never stored in Firestore or client storage; they are hashed server-side with per-user salt via `crypto.scryptSync` and verified via `crypto.timingSafeEqual`.
6. Donation contribution entries (`/family_donation_entries`) must reference an existing `/family_donations/{donationId}` document (`exists()`), enforce minimum amount (`>= 1000`), and are immutable after creation (`update: false`).
7. Role-Based Access Control (RBAC): only the Super Admin (`opixspy@gmail.com` / `/admins/{uid}`) may add/edit/delete arbitrary `/family_members` records, verify accounts (`verified: true`), or mutate shared `/family_meta` menu visibility settings. Regular users may only update their own owned profile fields without modifying `verified` or `verificationMethod`.
8. Chat read receipts (`/family_chats`): verified family members may only append read receipts (`readBy`, `updatedAtMs`, `updatedAt`) on existing messages; `ownerUid`, `channelType`, `targetId`, `senderId`, `text`, and `createdAt` remain immutable, and `readBy` is bounded to `<= 200` string entries.

## Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/uid1`.
2. Authenticated non-owner read/write to `/users/otherUid` (PII leak attempt).
3. `list` query on `/users` collection.
4. Spoofed `ownerUid` on `/family_posts` create (`ownerUid != request.auth.uid`).
5. Shadow/ghost field injection (`isAdmin: true`) on `/family_members` create or update, or self-escalation of `verified: true` by a non-admin.
6. Unverified email account (`email_verified: false`) writing to `/family_posts`.
7. Mutating `ownerUid` or `createdAt` during `/family_posts` or `/family_members` update, or non-admin editing/deleting another user's `/family_members/{id}`.
8. Non-admin updating `/family_meta/{docId}` shared menu configuration.
9. Client-forged `createdAt` timestamp (not equal to `request.time`).
10. Oversized string (`name` > 100 chars or `text` > 2000 chars) on `/family_chats`.
11. Unbounded array (`memberIds` > 100 items on `/family_custom_groups`, `wallets` > 15 items on `/family_donations`, `readBy` > 200 items on `/family_chats`).
12. Invalid `deceasedTitle` (`"Wafat"` instead of `""`, `"Almarhum"`, `"Almarhumah"`) or invalid `gender` (`"Unknown"` instead of `""`, `"Laki-laki"`, `"Perempuan"`) on `/family_members/{id}`.
13. Orphaned `/family_donation_entries` referencing a non-existent `donationId`, or non-owner deleting another user's `/family_posts` or `/family_donations`.
14. Non-admin mutating `text` or `senderId` on `/family_chats/{chatId}` during a `readBy` update, or supplying non-string element in `readBy`.
