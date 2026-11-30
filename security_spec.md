# GMCC Procurement ERP — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Master Gate**: No subcollection record (`members`, `staffProfiles`, `staffProfiles/*/private`, `erpDocuments`) can exist or be accessed unless its parent `/workspaces/{workspaceId}` exists and the caller is either a verified Administrator or an `ACTIVE` member in `/workspaces/{workspaceId}/members/{uid}`.
2. **PII Isolation**: Staff PII (`email`, `phone`) and credential hashes (`passwordSalt`, `passwordHash`) MUST reside exclusively in `/workspaces/{workspaceId}/staffProfiles/{profileId}/private/credentials` and are readable/writable ONLY by verified Admins or the exact linked staff owner.
3. **Zero Plaintext Passwords**: No plaintext password field is permitted in any Firestore collection.
4. **Immutable Ownership & Timestamps**: `ownerId`, `workspaceId`, `id`, and `createdAt` cannot be modified after creation. `createdAt` on create and `updatedAt` on create/update must strictly equal `request.time`.
5. **Terminal State Locking**: Once an `erpDocument` reaches `status == 'ARCHIVED'` or `status == 'LOCKED'`, non-admin updates are strictly rejected.
6. **Zero Blanket List Queries**: Every `allow list` rule evaluates `resource.data` against `request.auth.uid` / `request.auth.token.email` without `get()` or `exists()` lookups.
7. **Atomicity**: Creating `/workspaces/{workspaceId}/staffProfiles/{profileId}/private/{docId}` requires `existsAfter()` verification that the parent `staffProfile` exists in the same atomic batch.

## 2. The "Dirty Dozen" Adversarial Attack Payloads
1. **Unverified Admin Email Spoof**: Caller claims `email: 'gmccgolomori@gmail.com'` with `email_verified: false` attempting to read `/admins/uid1` -> **MUST DENY**.
2. **Self-Assigned Admin Escalation**: Non-admin user attempts `create` on `/admins/{request.auth.uid}` -> **MUST DENY**.
3. **Ghost / Shadow Field Injection**: Authenticated member attempts `create` on `erpDocuments/pr-1` with extra field `isAdminApproved: true` -> **MUST DENY**.
4. **Identity Spoofing on Create**: Member (`uid: userA`) creates `erpDocuments/pr-2` with `ownerId: 'userB'` -> **MUST DENY**.
5. **ID Poisoning (1.5KB Document ID)**: Member attempts `create` with a 1500-char or invalid-character `docId` (`../../etc/passwd`) -> **MUST DENY**.
6. **Timestamp Spoofing**: Member creates `erpDocuments/pr-3` with backdated client `createdAt` instead of `request.time` -> **MUST DENY**.
7. **Immutable Field Tampering**: Member updates `erpDocuments/pr-1` attempting to alter `ownerId` or `createdAt` or `collectionType` -> **MUST DENY**.
8. **Role Escalation via Self Profile Update**: Staff member updates own `staffProfiles/{id}` attempting to change `role: 'ADMIN'` -> **MUST DENY**.
9. **PII Blanket Read**: Non-owner authenticated staff member attempts `get` on another staff's `staffProfiles/{otherId}/private/credentials` -> **MUST DENY**.
10. **Terminal State Bypass**: Non-admin member attempts `update` on `erpDocuments/doc-locked` where `existing().status == 'LOCKED'` -> **MUST DENY**.
11. **Value Poisoning on Allowed Update Key**: Non-admin updates allowed key `status` on `erpDocuments/pr-1` with invalid type (`status: true`) or invalid enum (`status: 'HACKED'`) -> **MUST DENY**.
12. **Array Exhaustion (Denial of Wallet)**: Caller attempts to write `memberEmails` array with 51+ entries or non-string first element (`[12345]`) -> **MUST DENY**.
