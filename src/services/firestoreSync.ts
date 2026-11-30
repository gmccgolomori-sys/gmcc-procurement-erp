import {
  User as FirebaseUser,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import {
  AuditLog,
  ChartOfAccount,
  CostCenter,
  Department,
  FoodFlashRecord,
  GoodsReceipt,
  MasterItem,
  PettyCashBillingFile,
  PettyCashSettlementPeriod,
  PurchaseOrder,
  PurchaseRequisition,
  RecipeCostRecord,
  UserAccount,
  UserRole,
  Vendor
} from '../types/procurement';
import { SequenceRegistry } from '../utils/documentNumbering';
import { normalizeUserAccount } from '../utils/procurementStorage';
import { deduplicateReceiptProofCopies, estimateJsonByteSize, repairSvgDataUrl } from '../utils/imageOptimizer';
import { auth, cloudGoogleProvider, db, handleFirestoreError, OperationType } from '../firebase';

export const WORKSPACE_ID = 'gmcc_main';
export const BOOTSTRAP_ADMIN_EMAIL = 'gmccgolomori@gmail.com';
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ErpCollectionType =
  | 'DEPARTMENT'
  | 'COST_CENTER'
  | 'COA'
  | 'VENDOR'
  | 'ITEM'
  | 'PR'
  | 'PO'
  | 'GRN'
  | 'FOOD_FLASH'
  | 'RECIPE'
  | 'PETTY_CASH'
  | 'BILLING_FILE'
  | 'AUDIT_LOG'
  | 'DOC_SEQUENCE';

export type ErpDocStatus =
  | 'ACTIVE'
  | 'DRAFT'
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'ARCHIVED'
  | 'LOCKED';

export interface CloudErpSnapshot {
  departments?: Department[];
  costCenters?: CostCenter[];
  coas?: ChartOfAccount[];
  vendors?: Vendor[];
  items?: MasterItem[];
  prs?: PurchaseRequisition[];
  pos?: PurchaseOrder[];
  grns?: GoodsReceipt[];
  foodFlash?: FoodFlashRecord[];
  recipes?: RecipeCostRecord[];
  pettyCashPeriods?: PettyCashSettlementPeriod[];
  billingFiles?: PettyCashBillingFile[];
  auditLogs?: AuditLog[];
  docSequences?: SequenceRegistry;
}

export interface LocalErpBundle {
  users: UserAccount[];
  departments: Department[];
  costCenters: CostCenter[];
  coas: ChartOfAccount[];
  vendors: Vendor[];
  items: MasterItem[];
  prs: PurchaseRequisition[];
  pos: PurchaseOrder[];
  grns: GoodsReceipt[];
  foodFlash: FoodFlashRecord[];
  recipes: RecipeCostRecord[];
  pettyCashPeriods: PettyCashSettlementPeriod[];
  billingFiles: PettyCashBillingFile[];
  auditLogs: AuditLog[];
  docSequences: SequenceRegistry;
}

// ============================================================================
// Defensive Sanitization & Blueprint Synchronicity Helpers
// ============================================================================
export function sanitizeFirestoreId(raw: string, prefix = 'doc'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  if (cleaned.length >= 1 && VALID_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}_${Date.now()}`;
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const raw = val === null || val === undefined ? '' : String(val).trim();
  const s = raw.length > 0 ? raw : String(fallback).trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function sanitizeEmail(val: unknown, fallback = 'staff@golomori.id'): string {
  const raw = String(val ?? '').trim().toLowerCase().slice(0, 160);
  return VALID_EMAIL_REGEX.test(raw) ? raw : fallback;
}

function sanitizeRole(role: unknown): UserRole {
  const allowed: UserRole[] = [
    'ADMIN',
    'REQUESTOR',
    'PURCHASING',
    'DEPT_HEAD',
    'GM',
    'RECEIVING',
    'MICE_OP',
    'NUKA_OP'
  ];
  return allowed.includes(role as UserRole) ? (role as UserRole) : 'REQUESTOR';
}

function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (value instanceof Timestamp) return value;
  if (Array.isArray(value)) {
    return value
      .filter(v => v !== undefined)
      .map(v => stripUndefinedDeep(v)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

const FIRESTORE_SAFE_PAYLOAD_BYTES = 820_000;

/**
 * Ensures ERP document payloads stay safely under Firestore's 1MB document limit
 * by deduplicating redundant image copies first, and only trimming secondary multi-photo
 * arrays if the single document still exceeds ~820KB (primary sharp proofImageUrl stays intact).
 */
function prepareErpPayloadForFirestore(
  collectionType: ErpCollectionType,
  rawPayload: Record<string, unknown>
): Record<string, unknown> {
  const clean = stripUndefinedDeep(rawPayload);

  if (collectionType === 'PETTY_CASH' || collectionType === 'BILLING_FILE') {
    const items = Array.isArray(clean.items) ? deduplicateReceiptProofCopies(clean.items as any[]) : clean.items;
    const deduped: Record<string, unknown> = { ...clean, items };
    if (estimateJsonByteSize(deduped) <= FIRESTORE_SAFE_PAYLOAD_BYTES) {
      return deduped;
    }

    // Step 2: Strip secondary photo arrays while keeping primary proofImageUrl intact
    if (Array.isArray(items)) {
      const leanItems = items.map((it: any) => {
        const copy = { ...it };
        delete copy.proofImages;
        delete copy.receiptProofItems;
        return copy;
      });
      const leanPayload: Record<string, unknown> = { ...deduped, items: leanItems };
      if (estimateJsonByteSize(leanPayload) <= FIRESTORE_SAFE_PAYLOAD_BYTES) {
        return leanPayload;
      }

      // Step 3: If still over limit (e.g. 20+ large receipts in one doc), trim oversized raster strings >120KB
      // so the transaction rows themselves ALWAYS save to Firestore without failing the entire doc write!
      const ultraLeanItems = leanItems.map((it: any) => {
        if (typeof it.proofImageUrl === 'string' && it.proofImageUrl.length > 120_000 && !it.proofImageUrl.startsWith('data:image/svg+xml')) {
          const copy = { ...it };
          delete copy.proofImageUrl;
          return copy;
        }
        return it;
      });
      return { ...deduped, items: ultraLeanItems };
    }
    return deduped;
  }

  if (collectionType === 'GRN') {
    const copy: Record<string, unknown> = { ...clean };
    if (typeof copy.receiptProofImage === 'string') {
      copy.receiptProofImage = repairSvgDataUrl(copy.receiptProofImage);
    }
    if (estimateJsonByteSize(copy) <= FIRESTORE_SAFE_PAYLOAD_BYTES) {
      return copy;
    }
    // Deduplicate secondary copies if GRN exceeds 820KB
    delete copy.receiptProofImages;
    if (Array.isArray(copy.receiptProofItems) && copy.receiptProofItems.length === 1) {
      delete copy.receiptProofItems;
    }
    return copy;
  }

  return clean;
}

export function buildBoundedMemberEmails(users: UserAccount[], extraEmail?: string | null): string[] {
  const emailSet = new Set<string>([BOOTSTRAP_ADMIN_EMAIL]);
  if (extraEmail) {
    const cleanExtra = sanitizeEmail(extraEmail, '');
    if (cleanExtra) emailSet.add(cleanExtra);
  }
  for (const u of users) {
    if (u.status === 'INACTIVE') continue;
    const clean = sanitizeEmail(u.email, '');
    if (clean) emailSet.add(clean);
    if (emailSet.size >= 50) break;
  }
  return Array.from(emailSet).slice(0, 50);
}

// ============================================================================
// Salted SHA-256 Staff Password Hashing (Zero Plaintext Passwords in Cloud)
// ============================================================================
function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateSalt(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `gmcc_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 10)}`;
}

export async function hashStaffPassword(password: string, existingSalt?: string): Promise<{ salt: string; hash: string }> {
  const cleanPass = String(password ?? '').trim();
  const salt = existingSalt && existingSalt.length >= 8 ? existingSalt.slice(0, 64) : generateSalt();
  const input = new TextEncoder().encode(`${salt}:${cleanPass}`);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', input);
    return { salt, hash: toHex(digest) };
  }

  // Deterministic fallback hash only if subtle crypto is unavailable in a non-secure test environment
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const text = `${salt}:${cleanPass}`;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const fallbackHex =
    ((h1 >>> 0).toString(16).padStart(8, '0') +
      (h2 >>> 0).toString(16).padStart(8, '0') +
      ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0') +
      ((h1 + h2) >>> 0).toString(16).padStart(8, '0')).slice(0, 64);
  return { salt, hash: fallbackHex };
}

export async function verifyStaffPasswordHash(
  rawPassword: string,
  salt?: string,
  expectedHash?: string
): Promise<boolean> {
  if (!salt || !expectedHash) return false;
  const trimmed = String(rawPassword ?? '').trim();
  const rawRes = await hashStaffPassword(rawPassword, salt);
  if (rawRes.hash === expectedHash) return true;
  if (trimmed !== rawPassword) {
    const trimmedRes = await hashStaffPassword(trimmed, salt);
    if (trimmedRes.hash === expectedHash) return true;
  }
  return false;
}

// ============================================================================
// Firebase Auth Helpers (Google Sign-In via signInWithPopup)
// ============================================================================
export function isBootstrapAdminUser(user: FirebaseUser | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      String(user.email || '').trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL
  );
}

export async function signInCloudWithGoogle(): Promise<FirebaseUser> {
  const result = await signInWithPopup(auth, cloudGoogleProvider);
  return result.user;
}

export async function signOutCloud(): Promise<void> {
  await signOut(auth);
}

export function subscribeCloudAuth(cb: (user: FirebaseUser | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

// ============================================================================
// Workspace Bootstrap & Verified Staff Auto-Enrollment
// ============================================================================
export async function checkIsCloudAdmin(user: FirebaseUser): Promise<boolean> {
  if (isBootstrapAdminUser(user)) return true;
  if (!user.emailVerified) return false;
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function ensureCloudWorkspaceReady(
  fbUser: FirebaseUser,
  localBundle: LocalErpBundle
): Promise<{
  ready: boolean;
  isAdmin: boolean;
  linkedStaffProfileId?: string;
  seededInitialData: boolean;
  syncedLocalUsersCount?: number;
  message?: string;
}> {
  if (!fbUser.emailVerified || !fbUser.email) {
    return {
      ready: false,
      isAdmin: false,
      seededInitialData: false,
      message: 'Email akun Google belum terverifikasi.'
    };
  }

  const userEmail = fbUser.email.trim().toLowerCase();
  const isAdmin = await checkIsCloudAdmin(fbUser);
  const wsPath = `workspaces/${WORKSPACE_ID}`;
  const wsRef = doc(db, 'workspaces', WORKSPACE_ID);
  const memberEmails = buildBoundedMemberEmails(localBundle.users, userEmail);

  if (isAdmin) {
    // 1. Ensure root workspace document exists
    let wsExists = false;
    try {
      const wsSnap = await getDoc(wsRef);
      wsExists = wsSnap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, wsPath);
    }

    if (!wsExists) {
      try {
        await setDoc(wsRef, {
          id: WORKSPACE_ID,
          name: 'Golo Mori Convention Center — Procurement ERP',
          ownerId: sanitizeFirestoreId(fbUser.uid, 'uid'),
          memberEmails,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, wsPath);
      }
    }

    // 2. Ensure admin's own workspace member gate document exists
    const memberPath = `workspaces/${WORKSPACE_ID}/members/${fbUser.uid}`;
    const memberRef = doc(db, 'workspaces', WORKSPACE_ID, 'members', fbUser.uid);
    try {
      const mSnap = await getDoc(memberRef);
      if (!mSnap.exists()) {
        const adminStaff =
          localBundle.users.find(u => u.role === 'ADMIN') || localBundle.users[0];
        await setDoc(memberRef, {
          uid: fbUser.uid,
          workspaceId: WORKSPACE_ID,
          email: userEmail,
          staffProfileId: sanitizeFirestoreId(adminStaff?.id || 'usr-admin', 'usr'),
          role: 'ADMIN',
          status: 'ACTIVE',
          ownerId: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, memberPath);
    }

    // 3. Check existing cloud staffProfiles -> seed if empty, OR auto-upload any local-only accounts (e.g. Arya/Agus created offline)
    const staffColPath = `workspaces/${WORKSPACE_ID}/staffProfiles`;
    let existingCloudProfiles = 0;
    const cloudProfileIds = new Set<string>();
    const cloudUsernames = new Set<string>();
    const cloudMemberEmailSet = new Set<string>([BOOTSTRAP_ADMIN_EMAIL, userEmail]);

    try {
      const existingStaff = await getDocs(collection(db, 'workspaces', WORKSPACE_ID, 'staffProfiles'));
      existingCloudProfiles = existingStaff.size;
      existingStaff.forEach(d => {
        cloudProfileIds.add(d.id);
        const data = d.data();
        if (data.username) cloudUsernames.add(String(data.username).trim().toLowerCase());
        if (Array.isArray(data.memberEmails)) {
          data.memberEmails.forEach((em: unknown) => {
            const clean = sanitizeEmail(em, '');
            if (clean) cloudMemberEmailSet.add(clean);
          });
        }
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, staffColPath);
    }

    if (existingCloudProfiles === 0) {
      await pushFullLocalBundleToCloud(fbUser, localBundle);
      return {
        ready: true,
        isAdmin: true,
        seededInitialData: true,
        syncedLocalUsersCount: localBundle.users.length
      };
    }

    // Find any local-only users created before connecting Cloud and upload them automatically
    const localOnlyUsers = localBundle.users.filter(u => {
      const norm = normalizeUserAccount(u);
      const pid = sanitizeFirestoreId(norm.id, 'usr');
      const uname = String(norm.username || '').trim().toLowerCase();
      return !cloudProfileIds.has(pid) && (!uname || !cloudUsernames.has(uname));
    });

    // Combine all known emails so propagation never drops existing cloud staff emails
    const combinedUsersForEmails: UserAccount[] = [
      ...localBundle.users,
      ...Array.from(cloudMemberEmailSet).map((em, idx) => ({
        id: `cloud-em-${idx}`,
        username: `cloud_${idx}`,
        name: em,
        role: 'REQUESTOR' as UserRole,
        department: 'General',
        password: '',
        email: em,
        status: 'ACTIVE' as const
      }))
    ];

    if (localOnlyUsers.length > 0) {
      for (const localUser of localOnlyUsers) {
        await syncStaffUserToCloud(localUser, combinedUsersForEmails, { skipPropagate: true });
      }
      await propagateMemberEmailsToWorkspace(fbUser, combinedUsersForEmails);
      return {
        ready: true,
        isAdmin: true,
        seededInitialData: false,
        syncedLocalUsersCount: localOnlyUsers.length
      };
    }

    // Ensure root workspace & docs have any newly added local emails propagated
    const desiredEmails = buildBoundedMemberEmails(combinedUsersForEmails, userEmail);
    const hasNewEmail = desiredEmails.some(em => !cloudMemberEmailSet.has(em));
    if (hasNewEmail) {
      await propagateMemberEmailsToWorkspace(fbUser, combinedUsersForEmails);
    }

    return { ready: true, isAdmin: true, seededInitialData: false, syncedLocalUsersCount: 0 };
  }

  // Non-admin verified Google user: check membership or auto-enroll via Admin-authored StaffProfile email
  const memberPath = `workspaces/${WORKSPACE_ID}/members/${fbUser.uid}`;
  const memberRef = doc(db, 'workspaces', WORKSPACE_ID, 'members', fbUser.uid);
  try {
    const mSnap = await getDoc(memberRef);
    if (mSnap.exists() && mSnap.data()?.status === 'ACTIVE') {
      return {
        ready: true,
        isAdmin: false,
        linkedStaffProfileId: String(mSnap.data()?.staffProfileId || ''),
        seededInitialData: false
      };
    }
  } catch {
    // Proceed to check staff directory
  }

  // Query staffProfiles allowed for this email
  const staffColPath = `workspaces/${WORKSPACE_ID}/staffProfiles`;
  try {
    const q = query(
      collection(db, 'workspaces', WORKSPACE_ID, 'staffProfiles'),
      where('memberEmails', 'array-contains', userEmail)
    );
    const snap = await getDocs(q);
    for (const profileDoc of snap.docs) {
      const pData = profileDoc.data();
      if (pData.status !== 'ACTIVE') continue;
      const credRef = doc(
        db,
        'workspaces',
        WORKSPACE_ID,
        'staffProfiles',
        profileDoc.id,
        'private',
        'credentials'
      );
      try {
        const credSnap = await getDoc(credRef);
        if (credSnap.exists() && String(credSnap.data()?.email || '').toLowerCase() === userEmail) {
          // Self-enroll strictly matching Admin-authored role & active profile
          await setDoc(memberRef, {
            uid: fbUser.uid,
            workspaceId: WORKSPACE_ID,
            email: userEmail,
            staffProfileId: profileDoc.id,
            role: sanitizeRole(pData.role),
            status: 'ACTIVE',
            ownerId: fbUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          // Link auth UID on private credentials
          await updateDoc(credRef, {
            linkedAuthUid: fbUser.uid,
            updatedAt: serverTimestamp()
          });
          return {
            ready: true,
            isAdmin: false,
            linkedStaffProfileId: profileDoc.id,
            seededInitialData: false
          };
        }
      } catch {
        // Not this staff profile's credentials; continue scanning
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, staffColPath);
  }

  return {
    ready: false,
    isAdmin: false,
    seededInitialData: false,
    message: `Email Google "${userEmail}" belum terdaftar di menu System Admin GMCC. Minta Admin mendaftarkan email ini atau gunakan akun Admin (${BOOTSTRAP_ADMIN_EMAIL}).`
  };
}

// ============================================================================
// Staff Profile + Isolated Private Credentials Sync (Atomic Batch - Pillar 7)
// ============================================================================
export async function propagateMemberEmailsToWorkspace(
  fbUser: FirebaseUser,
  allUsers: UserAccount[]
): Promise<void> {
  if (!fbUser.emailVerified) return;
  const isAdmin = await checkIsCloudAdmin(fbUser);
  if (!isAdmin) return;

  const memberEmails = buildBoundedMemberEmails(allUsers, fbUser.email);
  const refsToUpdate: ReturnType<typeof doc>[] = [doc(db, 'workspaces', WORKSPACE_ID)];

  try {
    const staffSnap = await getDocs(collection(db, 'workspaces', WORKSPACE_ID, 'staffProfiles'));
    staffSnap.forEach(d => {
      const existingList = Array.isArray(d.data()?.memberEmails) ? (d.data().memberEmails as string[]) : [];
      if (existingList.length !== memberEmails.length || memberEmails.some(em => !existingList.includes(em))) {
        refsToUpdate.push(d.ref);
      }
    });
  } catch (err) {
    console.warn('Propagate memberEmails staffProfiles scan skipped:', err);
  }

  try {
    const erpSnap = await getDocs(collection(db, 'workspaces', WORKSPACE_ID, 'erpDocuments'));
    erpSnap.forEach(d => {
      const existingList = Array.isArray(d.data()?.memberEmails) ? (d.data().memberEmails as string[]) : [];
      if (existingList.length !== memberEmails.length || memberEmails.some(em => !existingList.includes(em))) {
        refsToUpdate.push(d.ref);
      }
    });
  } catch (err) {
    console.warn('Propagate memberEmails erpDocuments scan skipped:', err);
  }

  const CHUNK_SIZE = 180;
  for (let i = 0; i < refsToUpdate.length; i += CHUNK_SIZE) {
    const chunk = refsToUpdate.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const ref of chunk) {
      batch.update(ref, {
        memberEmails,
        updatedAt: serverTimestamp()
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      console.warn('Propagate memberEmails batch commit warning:', err);
    }
  }
}

export async function syncStaffUserToCloud(
  user: UserAccount,
  allUsers: UserAccount[],
  options?: { skipPropagate?: boolean }
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return;

  const norm = normalizeUserAccount(user);
  const profileId = sanitizeFirestoreId(norm.id, 'usr');
  const memberEmails = buildBoundedMemberEmails(allUsers, fbUser.email);
  const isAdmin = await checkIsCloudAdmin(fbUser);

  const profilePath = `workspaces/${WORKSPACE_ID}/staffProfiles/${profileId}`;
  const credPath = `${profilePath}/private/credentials`;
  const profileRef = doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId);
  const credRef = doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId, 'private', 'credentials');

  try {
    const existingProfile = await getDoc(profileRef);
    const existingCred = await getDoc(credRef);

    // Compute salted SHA-256 hash whenever password is set or no hash exists yet
    let passwordSalt =
      norm.passwordSalt || (existingCred.exists() ? String(existingCred.data()?.passwordSalt || '') : '');
    let passwordHash =
      norm.passwordHash || (existingCred.exists() ? String(existingCred.data()?.passwordHash || '') : '');
    if (norm.password && norm.password.trim().length > 0) {
      const hashed = await hashStaffPassword(norm.password.trim());
      passwordSalt = hashed.salt;
      passwordHash = hashed.hash;
    } else if (!passwordSalt || !passwordHash) {
      const hashed = await hashStaffPassword('gmcc123');
      passwordSalt = hashed.salt;
      passwordHash = hashed.hash;
    }

    // Non-admin staff Tier 2 self-update path (strictly respects firestore.rules Tier 2 affectedKeys)
    if (!isAdmin) {
      if (existingCred.exists()) {
        const oldCred = existingCred.data();
        const isOwnCred =
          oldCred.linkedAuthUid === fbUser.uid ||
          String(oldCred.email || '').toLowerCase() === String(fbUser.email || '').toLowerCase();
        if (isOwnCred && passwordSalt && passwordHash) {
          await updateDoc(credRef, {
            passwordSalt: clampString(passwordSalt, 64, generateSalt()),
            passwordHash: clampString(passwordHash, 128),
            linkedAuthUid: fbUser.uid,
            updatedAt: serverTimestamp()
          });
        }
      }
      if (existingProfile.exists() && existingProfile.data()?.linkedAuthUid === fbUser.uid) {
        const selfProfilePatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (norm.signatureUrl && norm.signatureUrl.length <= 120000) selfProfilePatch.signatureUrl = norm.signatureUrl;
        if (norm.avatarUrl && norm.avatarUrl.length <= 60000) selfProfilePatch.avatarUrl = norm.avatarUrl;
        if (norm.lastLogin) selfProfilePatch.lastLogin = clampString(norm.lastLogin, 80);
        if (Object.keys(selfProfilePatch).length > 1) {
          await updateDoc(profileRef, selfProfilePatch);
        }
      }
      return;
    }

    // Guarantee username >= 2 chars for Firestore rules (isValidStaffProfile)
    let safeUsername = clampString(norm.username, 64, 'user');
    if (safeUsername.length < 2) {
      safeUsername = `${safeUsername || 'u'}_gmcc`;
    }

    const preservedLinkedUid =
      norm.linkedAuthUid ||
      (existingProfile.exists() && existingProfile.data()?.linkedAuthUid
        ? String(existingProfile.data().linkedAuthUid)
        : undefined) ||
      (existingCred.exists() && existingCred.data()?.linkedAuthUid
        ? String(existingCred.data().linkedAuthUid)
        : undefined);

    const batch = writeBatch(db);

    const profilePayload: Record<string, unknown> = {
      id: profileId,
      workspaceId: WORKSPACE_ID,
      username: safeUsername,
      name: clampString(norm.name, 120, 'Staff GMCC'),
      role: sanitizeRole(norm.role),
      department: clampString(norm.department, 120, 'General'),
      status: norm.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      memberEmails,
      updatedAt: serverTimestamp()
    };

    if (norm.jobTitle && norm.jobTitle.trim()) profilePayload.jobTitle = clampString(norm.jobTitle, 120);
    if (norm.avatarUrl && norm.avatarUrl.length <= 60000) profilePayload.avatarUrl = norm.avatarUrl;
    if (norm.signatureUrl && norm.signatureUrl.length <= 120000) profilePayload.signatureUrl = norm.signatureUrl;
    if (norm.lastLogin && norm.lastLogin.trim()) profilePayload.lastLogin = clampString(norm.lastLogin, 80);
    if (preservedLinkedUid) profilePayload.linkedAuthUid = clampString(preservedLinkedUid, 128);

    if (existingProfile.exists()) {
      const oldData = existingProfile.data();
      profilePayload.ownerId = oldData.ownerId;
      profilePayload.createdAt = oldData.createdAt;
      batch.set(profileRef, profilePayload);
    } else {
      profilePayload.ownerId = fbUser.uid;
      profilePayload.createdAt = serverTimestamp();
      batch.set(profileRef, profilePayload);
    }

    const credPayload: Record<string, unknown> = {
      profileId,
      workspaceId: WORKSPACE_ID,
      email: sanitizeEmail(norm.email, `${profileId}@golomori.id`),
      passwordSalt: clampString(passwordSalt, 64),
      passwordHash: clampString(passwordHash, 128),
      updatedAt: serverTimestamp()
    };
    if (norm.phone && norm.phone.trim()) credPayload.phone = clampString(norm.phone, 40);
    if (preservedLinkedUid) credPayload.linkedAuthUid = clampString(preservedLinkedUid, 128);

    if (existingCred.exists()) {
      const oldCred = existingCred.data();
      credPayload.ownerId = oldCred.ownerId;
      credPayload.createdAt = oldCred.createdAt;
      batch.set(credRef, credPayload);
    } else {
      credPayload.ownerId = fbUser.uid;
      credPayload.createdAt = serverTimestamp();
      batch.set(credRef, credPayload);
    }

    // Keep root workspace memberEmails updated when Admin modifies users
    const wsRef = doc(db, 'workspaces', WORKSPACE_ID);
    batch.update(wsRef, {
      memberEmails,
      updatedAt: serverTimestamp()
    });

    await batch.commit();

    // Propagate updated memberEmails across all staffProfiles & erpDocuments so newly added Gmail staff see everything
    if (!options?.skipPropagate) {
      await propagateMemberEmailsToWorkspace(fbUser, allUsers);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, credPath);
  }
}

export async function deleteStaffUserFromCloud(
  userId: string,
  remainingUsers: UserAccount[]
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return;

  const profileId = sanitizeFirestoreId(userId, 'usr');
  const profilePath = `workspaces/${WORKSPACE_ID}/staffProfiles/${profileId}`;
  const profileRef = doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId);
  const credRef = doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId, 'private', 'credentials');

  try {
    const batch = writeBatch(db);
    batch.delete(credRef);
    batch.delete(profileRef);
    const isAdmin = await checkIsCloudAdmin(fbUser);
    if (isAdmin) {
      batch.update(doc(db, 'workspaces', WORKSPACE_ID), {
        memberEmails: buildBoundedMemberEmails(remainingUsers, fbUser.email),
        updatedAt: serverTimestamp()
      });
    }
    await batch.commit();

    if (isAdmin) {
      await propagateMemberEmailsToWorkspace(fbUser, remainingUsers);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, profilePath);
  }
}

// ============================================================================
// Operational ERP Documents Sync (Native Firestore Maps — Zero JSON.stringify)
// ============================================================================
function buildErpDocId(collectionType: ErpCollectionType, rawId: string): string {
  const prefix = collectionType.toLowerCase();
  const safeRaw = sanitizeFirestoreId(rawId, prefix);
  return sanitizeFirestoreId(`${prefix}__${safeRaw}`, prefix);
}

export async function syncErpRecordToCloud(
  collectionType: ErpCollectionType,
  recordId: string,
  payload: Record<string, unknown>,
  allUsers: UserAccount[],
  status: ErpDocStatus = 'ACTIVE'
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return;

  const docId = buildErpDocId(collectionType, recordId);
  const docPath = `workspaces/${WORKSPACE_ID}/erpDocuments/${docId}`;
  const docRef = doc(db, 'workspaces', WORKSPACE_ID, 'erpDocuments', docId);
  const memberEmails = buildBoundedMemberEmails(allUsers, fbUser.email);
  const cleanPayload = prepareErpPayloadForFirestore(collectionType, payload);

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const isAdmin = await checkIsCloudAdmin(fbUser);
      const updateFields: Record<string, unknown> = {
        payload: cleanPayload,
        status,
        updatedAt: serverTimestamp()
      };
      if (isAdmin) {
        updateFields.memberEmails = memberEmails;
      }
      await updateDoc(docRef, updateFields);
    } else {
      await setDoc(docRef, {
        id: docId,
        workspaceId: WORKSPACE_ID,
        collectionType,
        status,
        ownerId: fbUser.uid,
        memberEmails,
        payload: cleanPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
}

export async function deleteErpRecordFromCloud(
  collectionType: ErpCollectionType,
  recordId: string
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return;

  const docId = buildErpDocId(collectionType, recordId);
  const docPath = `workspaces/${WORKSPACE_ID}/erpDocuments/${docId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', WORKSPACE_ID, 'erpDocuments', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function syncSequenceRegistryToCloud(
  registry: SequenceRegistry,
  allUsers: UserAccount[]
): Promise<void> {
  await syncErpRecordToCloud(
    'DOC_SEQUENCE',
    'registry_main',
    { registry } as Record<string, unknown>,
    allUsers,
    'ACTIVE'
  );
}

// ============================================================================
// Full Local -> Cloud Sync (Batched safely under Firestore 500-write limit)
// ============================================================================
export async function pushFullLocalBundleToCloud(
  fbUser: FirebaseUser,
  bundle: LocalErpBundle
): Promise<{ syncedUsers: number; syncedRecords: number }> {
  if (!fbUser.emailVerified) {
    throw new Error('Email akun Google belum terverifikasi.');
  }

  const memberEmails = buildBoundedMemberEmails(bundle.users, fbUser.email);

  // 1. Sync all staff accounts atomically (profile + isolated private/credentials)
  for (const u of bundle.users) {
    await syncStaffUserToCloud(u, bundle.users, { skipPropagate: true });
  }
  await propagateMemberEmailsToWorkspace(fbUser, bundle.users);

  // 2. Collect all ERP records into chunks of <= 180 writes per batch
  type PendingRecord = {
    collectionType: ErpCollectionType;
    id: string;
    payload: Record<string, unknown>;
  };

  const pending: PendingRecord[] = [
    ...bundle.departments.map(d => ({ collectionType: 'DEPARTMENT' as const, id: d.id, payload: d as unknown as Record<string, unknown> })),
    ...bundle.costCenters.map(c => ({ collectionType: 'COST_CENTER' as const, id: c.id, payload: c as unknown as Record<string, unknown> })),
    ...bundle.coas.map(c => ({ collectionType: 'COA' as const, id: c.id, payload: c as unknown as Record<string, unknown> })),
    ...bundle.vendors.map(v => ({ collectionType: 'VENDOR' as const, id: v.id, payload: v as unknown as Record<string, unknown> })),
    ...bundle.items.map(i => ({ collectionType: 'ITEM' as const, id: i.id, payload: i as unknown as Record<string, unknown> })),
    ...bundle.prs.map(p => ({ collectionType: 'PR' as const, id: p.id, payload: p as unknown as Record<string, unknown> })),
    ...bundle.pos.map(p => ({ collectionType: 'PO' as const, id: p.id, payload: p as unknown as Record<string, unknown> })),
    ...bundle.grns.map(g => ({ collectionType: 'GRN' as const, id: g.id, payload: g as unknown as Record<string, unknown> })),
    ...bundle.foodFlash.map(f => ({ collectionType: 'FOOD_FLASH' as const, id: f.id, payload: f as unknown as Record<string, unknown> })),
    ...bundle.recipes.map(r => ({ collectionType: 'RECIPE' as const, id: r.id, payload: r as unknown as Record<string, unknown> })),
    ...bundle.pettyCashPeriods.map(p => ({ collectionType: 'PETTY_CASH' as const, id: p.id, payload: p as unknown as Record<string, unknown> })),
    ...bundle.billingFiles.map(b => ({ collectionType: 'BILLING_FILE' as const, id: b.id, payload: b as unknown as Record<string, unknown> })),
    ...bundle.auditLogs.slice(0, 100).map(a => ({ collectionType: 'AUDIT_LOG' as const, id: a.id, payload: a as unknown as Record<string, unknown> })),
    {
      collectionType: 'DOC_SEQUENCE' as const,
      id: 'registry_main',
      payload: { registry: bundle.docSequences || {} }
    }
  ];

  // Read existing doc IDs once so we preserve immutable ownerId & createdAt on updates
  const existingMap = new Map<string, { ownerId: string; createdAt: unknown }>();
  const erpColPath = `workspaces/${WORKSPACE_ID}/erpDocuments`;
  try {
    const existingSnap = await getDocs(collection(db, 'workspaces', WORKSPACE_ID, 'erpDocuments'));
    existingSnap.forEach(d => {
      const data = d.data();
      existingMap.set(d.id, { ownerId: String(data.ownerId || fbUser.uid), createdAt: data.createdAt });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, erpColPath);
  }

  const CHUNK_SIZE = 180;
  for (let i = 0; i < pending.length; i += CHUNK_SIZE) {
    const chunk = pending.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const rec of chunk) {
      const docId = buildErpDocId(rec.collectionType, rec.id);
      const docRef = doc(db, 'workspaces', WORKSPACE_ID, 'erpDocuments', docId);
      const existingMeta = existingMap.get(docId);
      const safePayload = prepareErpPayloadForFirestore(rec.collectionType, rec.payload);
      if (existingMeta) {
        batch.update(docRef, {
          payload: safePayload,
          status: 'ACTIVE',
          memberEmails,
          updatedAt: serverTimestamp()
        });
      } else {
        batch.set(docRef, {
          id: docId,
          workspaceId: WORKSPACE_ID,
          collectionType: rec.collectionType,
          status: 'ACTIVE',
          ownerId: fbUser.uid,
          memberEmails,
          payload: safePayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, erpColPath);
    }
  }

  return { syncedUsers: bundle.users.length, syncedRecords: pending.length };
}

// ============================================================================
// Real-Time Multi-Device Listeners (onSnapshot)
// ============================================================================
export function subscribeCloudStaffUsers(
  fbUser: FirebaseUser,
  onUpdate: (users: UserAccount[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = `workspaces/${WORKSPACE_ID}/staffProfiles`;
  const userEmail = String(fbUser.email || '').trim().toLowerCase();
  const q = isBootstrapAdminUser(fbUser)
    ? collection(db, 'workspaces', WORKSPACE_ID, 'staffProfiles')
    : query(
        collection(db, 'workspaces', WORKSPACE_ID, 'staffProfiles'),
        where('memberEmails', 'array-contains', userEmail)
      );

  return onSnapshot(
    q,
    async snapshot => {
      if (snapshot.empty) return;
      const hydrated: UserAccount[] = await Promise.all(
        snapshot.docs.map(async profileDoc => {
          const p = profileDoc.data();
          let email = `${p.username || profileDoc.id}@golomori.id`;
          let phone: string | undefined;
          let passwordSalt: string | undefined;
          let passwordHash: string | undefined;
          let linkedAuthUid: string | undefined = p.linkedAuthUid ? String(p.linkedAuthUid) : undefined;

          try {
            const credSnap = await getDoc(
              doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileDoc.id, 'private', 'credentials')
            );
            if (credSnap.exists()) {
              const c = credSnap.data();
              if (c.email) email = String(c.email);
              if (c.phone) phone = String(c.phone);
              if (c.passwordSalt) passwordSalt = String(c.passwordSalt);
              if (c.passwordHash) passwordHash = String(c.passwordHash);
              if (c.linkedAuthUid) linkedAuthUid = String(c.linkedAuthUid);
            }
          } catch {
            // Non-owner staff cannot read other staff members' private PII (Pillar 6)
          }

          return normalizeUserAccount({
            id: String(p.id || profileDoc.id),
            username: String(p.username || profileDoc.id),
            name: String(p.name || 'Pengguna GMCC'),
            role: sanitizeRole(p.role),
            department: String(p.department || 'General'),
            jobTitle: p.jobTitle ? String(p.jobTitle) : undefined,
            phone,
            status: p.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
            password: '', // Never store plaintext password in cloud
            passwordSalt,
            passwordHash,
            linkedAuthUid,
            email,
            avatarUrl: p.avatarUrl ? String(p.avatarUrl) : undefined,
            signatureUrl: p.signatureUrl ? String(p.signatureUrl) : undefined,
            lastLogin: p.lastLogin ? String(p.lastLogin) : undefined
          });
        })
      );

      onUpdate(hydrated);
    },
    error => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export function subscribeCloudErpDocuments(
  fbUser: FirebaseUser,
  onUpdate: (snapshotData: CloudErpSnapshot) => void,
  onError?: (err: Error) => void
): () => void {
  const path = `workspaces/${WORKSPACE_ID}/erpDocuments`;
  const userEmail = String(fbUser.email || '').trim().toLowerCase();
  const q = isBootstrapAdminUser(fbUser)
    ? collection(db, 'workspaces', WORKSPACE_ID, 'erpDocuments')
    : query(
        collection(db, 'workspaces', WORKSPACE_ID, 'erpDocuments'),
        where('memberEmails', 'array-contains', userEmail)
      );

  return onSnapshot(
    q,
    snapshot => {
      if (snapshot.empty) return;

      const grouped: Record<ErpCollectionType, Record<string, unknown>[]> = {
        DEPARTMENT: [],
        COST_CENTER: [],
        COA: [],
        VENDOR: [],
        ITEM: [],
        PR: [],
        PO: [],
        GRN: [],
        FOOD_FLASH: [],
        RECIPE: [],
        PETTY_CASH: [],
        BILLING_FILE: [],
        AUDIT_LOG: [],
        DOC_SEQUENCE: []
      };

      snapshot.docs.forEach(d => {
        const data = d.data();
        const type = data.collectionType as ErpCollectionType;
        if (type && grouped[type] && data.payload && typeof data.payload === 'object') {
          grouped[type].push(data.payload as Record<string, unknown>);
        }
      });

      const result: CloudErpSnapshot = {};
      if (grouped.DEPARTMENT.length > 0) result.departments = grouped.DEPARTMENT as unknown as Department[];
      if (grouped.COST_CENTER.length > 0) result.costCenters = grouped.COST_CENTER as unknown as CostCenter[];
      if (grouped.COA.length > 0) result.coas = grouped.COA as unknown as ChartOfAccount[];
      if (grouped.VENDOR.length > 0) result.vendors = grouped.VENDOR as unknown as Vendor[];
      if (grouped.ITEM.length > 0) result.items = grouped.ITEM as unknown as MasterItem[];
      if (grouped.PR.length > 0) result.prs = grouped.PR as unknown as PurchaseRequisition[];
      if (grouped.PO.length > 0) result.pos = grouped.PO as unknown as PurchaseOrder[];
      if (grouped.GRN.length > 0) result.grns = grouped.GRN as unknown as GoodsReceipt[];
      if (grouped.FOOD_FLASH.length > 0) result.foodFlash = grouped.FOOD_FLASH as unknown as FoodFlashRecord[];
      if (grouped.RECIPE.length > 0) result.recipes = grouped.RECIPE as unknown as RecipeCostRecord[];
      if (grouped.PETTY_CASH.length > 0) result.pettyCashPeriods = grouped.PETTY_CASH as unknown as PettyCashSettlementPeriod[];
      if (grouped.BILLING_FILE.length > 0) result.billingFiles = grouped.BILLING_FILE as unknown as PettyCashBillingFile[];
      if (grouped.AUDIT_LOG.length > 0) result.auditLogs = grouped.AUDIT_LOG as unknown as AuditLog[];
      if (grouped.DOC_SEQUENCE.length > 0) {
        const mergedReg: SequenceRegistry = {};
        for (const entry of grouped.DOC_SEQUENCE) {
          const reg = (entry.registry || {}) as SequenceRegistry;
          for (const [scope, bucket] of Object.entries(reg)) {
            if (!bucket) continue;
            const prev = mergedReg[scope] || { lastSeq: 0, usedNumbers: [] };
            const usedSet = new Set([...(prev.usedNumbers || []), ...(bucket.usedNumbers || [])]);
            mergedReg[scope] = {
              lastSeq: Math.max(prev.lastSeq || 0, bucket.lastSeq || 0),
              usedNumbers: Array.from(usedSet)
            };
          }
        }
        result.docSequences = mergedReg;
      }

      onUpdate(result);
    },
    error => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}
