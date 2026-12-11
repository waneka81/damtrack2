# Security Specification & Dirty Dozen Payloads

## Data Invariants
1. Dokumen `/appSettings/primarySheet` hanya dapat dibuat, diubah, atau dihapus oleh pengguna terautentikasi dengan email terverifikasi yang memiliki status Admin (`waneka81@gmail.com` atau terdaftar di `/admins/{uid}` dengan `active == true`).
2. Pengguna driver yang terautentikasi & terverifikasi (`email_verified == true`) hanya dapat membaca (`get`) dokumen `/appSettings/primarySheet` dan dilarang melakukan `list`, `create`, `update`, atau `delete`.
3. Tidak ada PII (`email`, `phone`, `address`) yang disimpan di Firestore (`/appSettings` maupun `/admins`).
4. `createdAt` bersifat immutable setelah dibuat; `createdAt` dan `updatedAt` harus menggunakan `request.time`.
5. `updatedByUid` pada `/appSettings/primarySheet` wajib sama dengan `request.auth.uid`.
6. Dokumen `/admins/{adminUid}` hanya dapat ditulis oleh bootstrapped admin (`waneka81@gmail.com`), dengan `uid == adminUid`.

## Dirty Dozen Attack Payloads (All Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/appSettings/primarySheet`.
2. Verified driver (`wans.eka@gmail.com`) attempting `create` on `/appSettings/primarySheet`.
3. Verified driver (`wans.eka@gmail.com`) attempting `update` on `/appSettings/primarySheet`.
4. Unverified email (`email_verified: false`) pretending to be `waneka81@gmail.com` writing `/appSettings/primarySheet`.
5. Admin attempting to write to invalid setting document ID `/appSettings/otherDoc`.
6. Admin sending shadow/ghost field `isSuperUser: true` on `/appSettings/primarySheet` create/update.
7. Admin spoofing `updatedByUid` to another user's UID.
8. Admin forging client-side `createdAt` / `updatedAt` instead of `request.time`.
9. Admin sending oversized `spreadsheetTitle` (>200 chars) or malformed `spreadsheetId` containing spaces/slashes.
10. Admin attempting `list` query on `/appSettings` or `/admins`.
11. Non-admin driver attempting to self-create `/admins/{driverUid}`.
12. Admin trying to mutate immutable `createdAt` on `/appSettings/primarySheet` update.
