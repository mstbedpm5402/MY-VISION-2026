# Firestore Security Specification — Long life learning Academy

## 1. Data Invariants
1. **Master Admin Authority**: Only verified Admin (`request.auth.token.email == 'mohammedscho2023@gmail.com' && request.auth.token.email_verified == true` or listed in `/admins/{uid}`) may publish/delete courses, edit Academy configuration (`config/*`), grant entitlements (`grants/*`), approve registrations (`regs/*`), confirm payments (`payclaims/*`), sign credentials (`creds/*`), or read PII across users.
2. **Draft & Unpublished Isolation**: Unpublished courses (`status != 'published'`) and `config/roles`, `config/ai` are hidden from anonymous users and learners.
3. **Self-Service Registration & Payment Anti-Escalation**: A signed-in, email-verified user may only write their own `regs/{uid}` and `payclaims/{uid}` with `status: 'pending'` (never self-approving or self-granting `instructor` or `studentId` / paid access).
4. **PII Isolation**: User records in `regs/{uid}`, `payclaims/{uid}`, `claims/{uid}`, `support/{uid}`, `grants/{uid}`, `notifications/{uid}`, and `data/users/{uid}/*` are readable strictly by the owning user (`request.auth.uid == uid`) or verified Admin.
5. **Path Hardening & Resource Caps**: All document IDs must satisfy `^[a-zA-Z0-9_\-]+$` (max 128 chars), and bounded string/array size limits are enforced on all client-writable payloads.

## 2. Dirty Dozen Attack Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Admin Email Spoof**: Signed-in user with `email: 'mohammedscho2023@gmail.com'`, `email_verified: false` writing `config/cert`.
2. **Self-Approval Registration**: Non-admin user creating `regs/{uid}` with `status: 'approved'` and `role: 'instructor'`.
3. **Privilege Escalation via `grants`**: Learner writing `grants/{uid}` with `{ registered: true, instructor: true }`.
4. **Self-Confirming Payment**: Learner updating `payclaims/{uid}` setting item `status: 'approved'`.
5. **Cross-User PII Read**: Learner A reading `regs/{learnerB}` or listing `/regs`.
6. **Admin Config Tampering**: Learner updating `config/pay` or `config/founder`.
7. **Unauthorized Course Publish/Delete**: Non-admin deleting `/courses/c-lead-yourself` or setting `status: 'published'`.
8. **Shadow Field Injection on Registration**: Learner creating `regs/{uid}` with extra key `{ isAdmin: true }`.
9. **ID Poisoning**: Non-admin writing `/data/users/{uid}/../../other` or 500-char doc ID.
10. **Payload Flooding**: Learner writing `regs/{uid}` with 20,000-character name string.
11. **Credential Forgery**: Learner writing `/creds/{credId}` to forge or unrevoke a certificate.
12. **Blanket Query Scrape**: Unauthenticated or non-admin listing `/courses` without `status == 'published'` or listing `/payclaims`.
