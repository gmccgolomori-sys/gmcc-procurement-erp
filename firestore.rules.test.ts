/**
 * Phase 0 / Phase 5 Security Rules Verification Suite (Dirty Dozen Attack Matrix)
 * Verifies firestore.rules invariants statically and documents expected PERMISSION_DENIED assertions.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface DirtyDozenCase {
  id: number;
  name: string;
  targetPath: string;
  attackPayload: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedByRuleFragment: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unverified Admin Email Spoof',
    targetPath: '/admins/uid1',
    attackPayload: { auth: { email: 'gmccgolomori@gmail.com', email_verified: false } },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: 'request.auth.token.email_verified == true'
  },
  {
    id: 2,
    name: 'Self-Assigned Admin Escalation',
    targetPath: '/admins/attacker_uid',
    attackPayload: { uid: 'attacker_uid', email: 'evil@example.com', displayName: 'Evil', grantedBy: 'attacker_uid' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: 'isAdmin()'
  },
  {
    id: 3,
    name: 'Ghost / Shadow Field Injection',
    targetPath: '/workspaces/gmcc_main/erpDocuments/pr-1',
    attackPayload: { id: 'pr-1', isAdminApproved: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: "data.keys().hasOnly(['id', 'workspaceId', 'collectionType', 'status', 'ownerId', 'memberEmails', 'payload', 'createdAt', 'updatedAt'])"
  },
  {
    id: 4,
    name: 'Identity Spoofing on Create',
    targetPath: '/workspaces/gmcc_main/erpDocuments/pr-2',
    attackPayload: { id: 'pr-2', ownerId: 'other_user_uid' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: 'incoming().ownerId == request.auth.uid'
  },
  {
    id: 5,
    name: 'ID Poisoning (Path Traversal / Oversized ID)',
    targetPath: '/workspaces/gmcc_main/erpDocuments/../../etc/passwd',
    attackPayload: { id: '../../etc/passwd' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: "id.matches('^[a-zA-Z0-9_\\\\-]+$')"
  },
  {
    id: 6,
    name: 'Backdated Client Timestamp Spoofing',
    targetPath: '/workspaces/gmcc_main/erpDocuments/pr-3',
    attackPayload: { createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: 'incoming().createdAt == request.time'
  },
  {
    id: 7,
    name: 'Immutable Field Tampering on Update',
    targetPath: '/workspaces/gmcc_main/erpDocuments/pr-1',
    attackPayload: { ownerId: 'hijacker', collectionType: 'AUDIT_LOG' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: 'incoming().ownerId == existing().ownerId'
  },
  {
    id: 8,
    name: 'Role Escalation via Staff Profile Self-Update',
    targetPath: '/workspaces/gmcc_main/staffProfiles/usr-arya',
    attackPayload: { role: 'ADMIN' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: "incoming().diff(existing()).affectedKeys().hasOnly(['lastLogin', 'signatureUrl', 'avatarUrl', 'updatedAt'])"
  },
  {
    id: 9,
    name: 'PII Blanket Read on Another Staff Credentials',
    targetPath: '/workspaces/gmcc_main/staffProfiles/usr-agus/private/credentials',
    attackPayload: { requesterUid: 'usr-arya-uid', targetProfile: 'usr-agus' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: 'existing().email == request.auth.token.email'
  },
  {
    id: 10,
    name: 'Terminal State Bypass on Locked Document',
    targetPath: '/workspaces/gmcc_main/erpDocuments/doc-locked',
    attackPayload: { status: 'DRAFT' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: "existing().status != 'LOCKED'"
  },
  {
    id: 11,
    name: 'Value Poisoning on Allowed Update Key',
    targetPath: '/workspaces/gmcc_main/erpDocuments/pr-1',
    attackPayload: { status: 'HACKED' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: "isValidErpDocument(incoming(), workspaceId, docId)"
  },
  {
    id: 12,
    name: 'Array Exhaustion (Denial of Wallet)',
    targetPath: '/workspaces/gmcc_main/erpDocuments/pr-1',
    attackPayload: { memberEmails: Array.from({ length: 55 }, (_, i) => `u${i}@gmcc.id`) },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRuleFragment: 'listVal.size() <= 50'
  }
];

export function verifyRulesAgainstDirtyDozen(): void {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');

  if (!rulesText.includes('match /{document=**} {\n      allow read, write: if false;\n    }')) {
    throw new Error('Global default-deny safety net missing from firestore.rules');
  }

  for (const testCase of DIRTY_DOZEN_CASES) {
    if (!rulesText.includes(testCase.enforcedByRuleFragment)) {
      throw new Error(`Dirty Dozen #${testCase.id} (${testCase.name}) gate missing: ${testCase.enforcedByRuleFragment}`);
    }
  }
}

if (typeof process !== 'undefined' && process.argv[1]?.endsWith('firestore.rules.test.ts')) {
  verifyRulesAgainstDirtyDozen();
  console.log(`PASS: All ${DIRTY_DOZEN_CASES.length} Dirty Dozen security gates verified in firestore.rules`);
}
