# Security Specification & Invariants

## 1. Data Invariants
1. All PC reports, live status records, and feedback documents MUST have strictly bounded field sets (`keys().hasAll` + `keys().hasOnly`), validated `isValidId()` document IDs (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and bounded string lengths.
2. Star ratings in `user_feedbacks` MUST be integers in `[1, 5]`.
3. Server timestamps (`createdAt` / `updatedAt`) MUST equal `request.time`.
4. Read, list, and delete access to `/installed_pcs`, `/pc_reports`, and `/user_feedbacks` is strictly restricted to verified Admin (`email.lower() == 'rakeshkumardhawan123@gmail.com'` with `email_verified == true` or `/admins/{uid}` document), preventing unauthorized scraping or PII exposure.
5. Client-side role self-escalation on `/admins/{uid}` is forbidden (`allow write: if false`).

## 2. Adversarial "Dirty Dozen" Payloads (All Must Fail)
1. Shadow field injection (`isAdmin: true`) on `installed_pcs` create -> Rejected by `hasOnly`.
2. Oversized 1MB `officeLocation` string -> Rejected by `.size() <= 200`.
3. Invalid document ID containing `/` or spaces or >128 chars -> Rejected by `isValidId`.
4. Forged `updatedAt` client timestamp != `request.time` -> Rejected by `data.updatedAt == request.time`.
5. Rating out of bounds (`rating: 99` or `rating: 0` or `rating: "5"`) -> Rejected by `is int && rating >= 1 && rating <= 5`.
6. Unauthenticated read/list on `installed_pcs` -> Rejected by `isAdmin()`.
7. Non-admin authenticated user with unverified admin email reading `user_feedbacks` -> Rejected by `isAdmin()`.
8. Email spoofing (`email.lower() == 'rakeshkumardhawan123@gmail.com'` with `email_verified == false`) -> Rejected by `email_verified == true`.
9. Deleting `pc_reports` without admin auth -> Rejected by `isAdmin()`.
10. Creating a document in `/admins/{uid}` to escalate privilege -> Rejected by `allow write: if false`.
11. Modifying `pcId` on `installed_pcs` update -> Rejected by `incoming().pcId == existing().pcId`.
12. Mutating immutable `pc_reports` or `user_feedbacks` after creation -> Rejected by `allow update: if isAdmin()`.
13. Non-admin client trying to toggle `/app_settings/licensing` or create/activate `/pc_licenses/{pcId}` -> Rejected by `isAdmin()`.
14. Attempting to list all `/pc_licenses` documents without Admin auth -> Rejected by `allow list: if isAdmin()`.
15. Injecting negative price or arbitrary `mode` in `/app_settings/licensing` -> Rejected by `isValidLicensePolicy`.
16. Reusing/updating an existing `/payment_claims/UTR-{utr}` document as non-admin -> Rejected (`allow update: if isAdmin()` + immutable `create` with server-enforced `exists == false` atomic precondition).
17. Submitting a `payment_claims` doc with pre-set `status: 'APPROVED'` on create -> Rejected by `incoming().status == 'PENDING'`.
18. Attempting to list `/payment_claims` without Admin auth -> Rejected by `allow list: if isAdmin()`.
19. Non-admin client attempting to create, edit, or delete `/admin_posts/{postId}` -> Rejected by `isAdmin()`.
20. Shadow field injection (`pinnedByHacker: true`) or oversized >12KB content in `/admin_posts/{postId}` -> Rejected by `isValidAdminPost`.
21. Mutating `postId` during `/admin_posts/{postId}` update -> Rejected by `incoming().postId == existing().postId` and `affectedKeys().hasOnly(...)`.
22. Injecting >6 poll options or oversized comment >1000 chars in `/post_engagements/{engagementId}` -> Rejected by `isValidAdminPost` / `isValidPostEngagement`.
23. Non-admin attempting to delete another user's comment or poll vote in `/post_engagements/{engagementId}` -> Rejected by `allow delete: if isAdmin()`.
24. Non-admin attempting to list `/support_chats` to read other operators' support tickets -> Rejected by `allow list: if isAdmin()`.
25. Non-admin spoofing `senderRole: 'ADMIN'` or `'SYSTEM'` when creating a message in `/support_chats/{chatId}/messages/{messageId}` -> Rejected by `(isAdmin() || incoming().senderRole == 'USER')`.
26. Mutating a `RESOLVED` support chat or posting a new message to a `RESOLVED` chat as non-admin -> Rejected by Terminal State Lock (`existing().status != 'RESOLVED'`).
27. Creating an orphaned message under a non-existent `/support_chats/{chatId}` parent -> Rejected by Master Gate `exists(/databases/$(database)/documents/support_chats/$(chatId))`.
28. Injecting oversized >1500 char message text or shadow fields into `/support_chats/{chatId}/messages/{messageId}` -> Rejected by `isValidSupportMessage`.
29. Overwriting an existing v2-bound `/installed_pcs/{pcId}` record without matching its immutable 64-char `deviceAuthHash` (or trying to downgrade/swap `deviceAuthHash`) -> Rejected by `isAuthorizedDevicePcUpdate`.
30. Submitting a forged `/pc_reports/{reportId}` for a v2-bound PC with a wrong or missing `deviceAuthHash` -> Rejected by `isAuthorizedDeviceReportCreate`.
31. Submitting an orphaned `/pc_reports/{reportId}` for a non-existent `pcId` (not in `/installed_pcs`) -> Rejected by `existsAfter(/databases/$(database)/documents/installed_pcs/$(data.pcId))`.
32. Injecting malformed `deviceAuthHash` (non-hex or != 64 chars) or mismatched `authVersion` -> Rejected by `isValidDeviceAuthHash` and `isValidInstalledPc` / `isValidPcReportEvent`.



