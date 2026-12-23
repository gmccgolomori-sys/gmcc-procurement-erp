import {
  EmailAuthProvider,
  User as FirebaseUser,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword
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
  ApAgingEntry,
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
import { SequenceRegistry, resetTransactionDocumentSequences } from '../utils/documentNumbering';
import { isUserDeleted, normalizeUserAccount } from '../utils/procurementStorage';
import { createFreshEmptyPettyCashPeriod } from '../data/pettyCashMock';
import { deduplicateReceiptProofCopies, estimateJsonByteSize, repairSvgDataUrl } from '../utils/imageOptimizer';
import {
  auth,
  cloudGoogleProvider,
  db,
  getProvisionerAuth,
  handleFirestoreError,
  OperationType
} from '../firebase';

export const WORKSPACE_ID = 'gmcc_main';
export const BOOTSTRAP_ADMIN_EMAIL = 'gmccgolomori@gmail.com';
export const STAFF_AUTH_DOMAIN = 'staff.golomori.id';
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
  | 'AP_ENTRY'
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
  fromCache?: boolean;
  hasPendingWrites?: boolean;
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
  apEntries?: ApAgingEntry[];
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
  apEntries: ApAgingEntry[];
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

      // Step 3: Trim oversized raster strings >120KB so the billing file NEVER fails Firestore 1MB write limit
      const ultraLeanItems = leanItems.map((it: any) => {
        if (typeof it.proofImageUrl === 'string' && it.proofImageUrl.length > 120_000 && !it.proofImageUrl.startsWith('data:image/svg+xml')) {
          const copy = { ...it };
          delete copy.proofImageUrl;
          return copy;
        }
        return it;
      });
      const ultraPayload: Record<string, unknown> = { ...deduped, items: ultraLeanItems };
      if (estimateJsonByteSize(ultraPayload) <= FIRESTORE_SAFE_PAYLOAD_BYTES) {
        return ultraPayload;
      }

      // Step 4: Last resort if still over limit, strip remaining inline raster proofImageUrl strings while preserving all transaction data
      const minimalItems = ultraLeanItems.map((it: any) => {
        if (typeof it.proofImageUrl === 'string' && it.proofImageUrl.length > 12_000) {
          const copy = { ...it };
          delete copy.proofImageUrl;
          return copy;
        }
        return it;
      });
      return { ...deduped, items: minimalItems };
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

  if (collectionType === 'AP_ENTRY') {
    const copy: Record<string, unknown> = { ...clean };
    if (typeof copy.proofImage === 'string') {
      copy.proofImage = repairSvgDataUrl(copy.proofImage);
    }
    if (typeof copy.settlementProofImage === 'string') {
      copy.settlementProofImage = repairSvgDataUrl(copy.settlementProofImage);
    }
    if (estimateJsonByteSize(copy) <= FIRESTORE_SAFE_PAYLOAD_BYTES) {
      return copy;
    }
    if (typeof copy.settlementProofImage === 'string' && copy.settlementProofImage.length > 250_000) {
      delete copy.settlementProofImage;
    }
    if (estimateJsonByteSize(copy) > FIRESTORE_SAFE_PAYLOAD_BYTES && typeof copy.proofImage === 'string' && copy.proofImage.length > 250_000) {
      delete copy.proofImage;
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

export function buildBoundedMemberUids(
  users: UserAccount[],
  extraUids: Array<string | null | undefined> = []
): string[] {
  const uidSet = new Set<string>();
  for (const raw of extraUids) {
    const clean = String(raw || '').trim();
    if (clean && VALID_ID_REGEX.test(clean) && clean.length <= 128) {
      uidSet.add(clean);
    }
  }
  for (const u of users) {
    if (u.status === 'INACTIVE') continue;
    const clean = String(u.linkedAuthUid || '').trim();
    if (clean && VALID_ID_REGEX.test(clean) && clean.length <= 128) {
      uidSet.add(clean);
    }
    if (uidSet.size >= 50) break;
  }
  return Array.from(uidSet).slice(0, 50);
}

const STAFF_AUTH_MAX_VERSION = 8;

export function buildStaffAuthEmail(username: string, version = 1): string {
  const clean = String(username || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  const safeLocal = clean.length >= 2 ? clean : `${clean || 'u'}gmcc`;
  return version <= 1
    ? `${safeLocal}@${STAFF_AUTH_DOMAIN}`
    : `${safeLocal}.v${version}@${STAFF_AUTH_DOMAIN}`;
}

export function toFirebaseAuthPassword(rawPassword: string): string {
  const clean = String(rawPassword ?? '').trim();
  return clean.length >= 6 ? clean : `${clean}#gmcc`;
}

const WORKSPACE_MEMBER_CACHE_TTL_MS = 60_000;
let cachedWorkspaceMembers: {
  memberEmails: string[];
  memberUids: string[];
  fetchedAt: number;
} = {
  memberEmails: [BOOTSTRAP_ADMIN_EMAIL],
  memberUids: [],
  fetchedAt: 0
};

function recordKnownWorkspaceMembers(
  emails?: unknown,
  uids?: unknown,
  markFresh = false
): void {
  const emailSet = new Set<string>(cachedWorkspaceMembers.memberEmails);
  emailSet.add(BOOTSTRAP_ADMIN_EMAIL);
  if (Array.isArray(emails)) {
    for (const raw of emails) {
      const clean = sanitizeEmail(raw, '');
      if (clean) emailSet.add(clean);
      if (emailSet.size >= 50) break;
    }
  }

  const uidSet = new Set<string>(cachedWorkspaceMembers.memberUids);
  if (Array.isArray(uids)) {
    for (const raw of uids) {
      const clean = String(raw || '').trim();
      if (clean && VALID_ID_REGEX.test(clean) && clean.length <= 128) {
        uidSet.add(clean);
      }
      if (uidSet.size >= 50) break;
    }
  }

  cachedWorkspaceMembers = {
    memberEmails: Array.from(emailSet).slice(0, 50),
    memberUids: Array.from(uidSet).slice(0, 50),
    fetchedAt: markFresh ? Date.now() : cachedWorkspaceMembers.fetchedAt
  };
}

async function resolveCanonicalMemberLists(
  fbUser: FirebaseUser,
  allUsers: UserAccount[],
  extraUids: Array<string | null | undefined> = []
): Promise<{ memberEmails: string[]; memberUids: string[] }> {
  // Refresh canonical memberEmails/memberUids from root workspace document (readable by all active members)
  if (Date.now() - cachedWorkspaceMembers.fetchedAt > WORKSPACE_MEMBER_CACHE_TTL_MS) {
    try {
      const wsSnap = await getDoc(doc(db, 'workspaces', WORKSPACE_ID));
      if (wsSnap.exists()) {
        const wsData = wsSnap.data();
        recordKnownWorkspaceMembers(wsData.memberEmails, wsData.memberUids, true);
      }
    } catch {
      // Fallback safely to cached + local user lists if offline
    }
  }

  const localEmails = buildBoundedMemberEmails(allUsers, fbUser.emailVerified ? fbUser.email : null);
  const localUids = buildBoundedMemberUids(allUsers, [fbUser.uid, ...extraUids]);

  const emailSet = new Set<string>([BOOTSTRAP_ADMIN_EMAIL]);
  for (const em of cachedWorkspaceMembers.memberEmails) {
    const clean = sanitizeEmail(em, '');
    if (clean) emailSet.add(clean);
    if (emailSet.size >= 50) break;
  }
  for (const em of localEmails) {
    if (emailSet.size >= 50) break;
    const clean = sanitizeEmail(em, '');
    if (clean) emailSet.add(clean);
  }

  const uidSet = new Set<string>();
  const addUid = (raw: string | null | undefined) => {
    const clean = String(raw || '').trim();
    if (clean && VALID_ID_REGEX.test(clean) && clean.length <= 128 && uidSet.size < 50) {
      uidSet.add(clean);
    }
  };
  addUid(fbUser.uid);
  for (const uid of cachedWorkspaceMembers.memberUids) addUid(uid);
  for (const uid of localUids) addUid(uid);

  const memberEmails = Array.from(emailSet).slice(0, 50);
  const memberUids = Array.from(uidSet).slice(0, 50);
  recordKnownWorkspaceMembers(memberEmails, memberUids, false);

  return { memberEmails, memberUids };
}

function buildWorkspaceCollectionQuery(
  fbUser: FirebaseUser,
  subcollection: 'staffProfiles' | 'erpDocuments'
) {
  const colRef = collection(db, 'workspaces', WORKSPACE_ID, subcollection);
  if (isBootstrapAdminUser(fbUser)) {
    return colRef;
  }
  // Every staffProfiles and erpDocuments record enforces workspaceId == WORKSPACE_ID,
  // and firestore.rules enforces Master Gate (isAdmin() || isActiveWorkspaceMember(WORKSPACE_ID)).
  // Querying by workspaceId guarantees 100% consistent real-time visibility for all active users
  // without 50-UID truncation or disappearing/reappearing documents.
  return query(colRef, where('workspaceId', '==', WORKSPACE_ID));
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

export interface DirectCloudLoginResult {
  ok: boolean;
  user?: UserAccount;
  providerDisabled?: boolean;
  error?: string;
}

const DIRECT_ADMIN_ALIASES = new Set([
  'admin',
  'administrator',
  'gmcc',
  'gmccgolomori',
  'gmccgolomori@gmail.com',
  'admin.it@golomori.id',
  'it',
  'it_admin'
]);

// Guard against intermediate onAuthStateChanged noise while signInDirectWithCredentials probes aliases
let isDirectLoginProbing = false;
const cloudAuthListeners = new Set<(user: FirebaseUser | null) => void>();

function notifyCloudAuthListeners(user: FirebaseUser | null): void {
  cloudAuthListeners.forEach(cb => {
    try {
      cb(user);
    } catch (err) {
      console.error('Cloud auth listener callback error:', err);
    }
  });
}

/**
 * Direct Username/Email + Password login into Firebase Auth (zero Google popup!).
 * Works on any computer & static GitHub Pages once Email/Password provider is enabled in Firebase Console.
 */
export async function signInDirectWithCredentials(
  identifier: string,
  rawPassword: string,
  knownLocalUsers?: UserAccount[]
): Promise<DirectCloudLoginResult> {
  const rawInput = String(identifier || '').trim();
  const cleanInput = rawInput.replace(/^@+/, '').trim().toLowerCase();
  const cleanPass = String(rawPassword ?? '').trim();

  if (!cleanInput || !cleanPass) {
    return { ok: false, error: 'Masukkan username/email dan password.' };
  }

  const candidateEmails: string[] = [];
  const pushEmail = (em: string) => {
    const low = em.trim().toLowerCase();
    if (VALID_EMAIL_REGEX.test(low) && !candidateEmails.includes(low)) {
      candidateEmails.push(low);
    }
  };

  const versionedBases: string[] = [];
  const pushBase = (base: string) => {
    const cleaned = base.trim().replace(/^@+/, '').toLowerCase();
    if (cleaned && !versionedBases.includes(cleaned)) {
      versionedBases.push(cleaned);
    }
  };

  const isAdminAliasInput = DIRECT_ADMIN_ALIASES.has(cleanInput);
  if (isAdminAliasInput) {
    pushEmail(buildStaffAuthEmail('admin', 1));
    pushBase('admin');
  } else {
    // If caller provided known staff list, resolve full name / personal email directly to exact username first
    let matchedKnownUser = false;
    if (Array.isArray(knownLocalUsers) && knownLocalUsers.length > 0) {
      const compactIn = cleanInput.replace(/[_\s.-]+/g, '');
      for (const u of knownLocalUsers) {
        const uname = String(u.username || '').trim().replace(/^@+/, '').toLowerCase();
        const uemail = String(u.email || '').trim().toLowerCase();
        const unameFull = String(u.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (
          uname &&
          (uname === cleanInput ||
            (uemail && uemail === cleanInput) ||
            (unameFull && unameFull === cleanInput.replace(/\s+/g, ' ')) ||
            (compactIn && unameFull.replace(/[_\s.-]+/g, '') === compactIn))
        ) {
          pushEmail(buildStaffAuthEmail(uname, 1));
          pushBase(uname);
          matchedKnownUser = true;
        }
      }
    }

    if (!matchedKnownUser) {
      if (cleanInput.includes('@')) {
        const localPart = cleanInput.split('@')[0] || '';
        // Try @staff.golomori.id FIRST before raw email to minimize wasted auth calls
        if (localPart) {
          pushEmail(buildStaffAuthEmail(localPart, 1));
          pushBase(localPart);
        }
        pushEmail(cleanInput);
      } else {
        pushEmail(buildStaffAuthEmail(cleanInput, 1));
        pushBase(cleanInput);
        if (cleanInput.includes(' ')) {
          pushEmail(buildStaffAuthEmail(cleanInput.replace(/\s+/g, '_'), 1));
          pushEmail(buildStaffAuthEmail(cleanInput.replace(/\s+/g, ''), 1));
          pushBase(cleanInput.replace(/\s+/g, '_'));
        }
      }
    }
  }

  // Append versioned password-reset aliases (.v2..v15) after primary email so accounts whose
  // password was reset by Admin without knowing the old password can always sign in seamlessly.
  for (let v = 2; v <= STAFF_AUTH_MAX_VERSION; v++) {
    for (const base of versionedBases) {
      pushEmail(buildStaffAuthEmail(base, v));
    }
  }

  const candidatePasswords: string[] = [toFirebaseAuthPassword(cleanPass)];
  if (cleanPass.length >= 6 && !candidatePasswords.includes(cleanPass)) {
    candidatePasswords.push(cleanPass);
  }

  let signedInUser: FirebaseUser | null = null;
  let activeMemberData: Record<string, unknown> | null = null;
  let inactiveMemberError: string | null = null;
  let missingMemberEncountered = false;
  let lastErrorCode = '';

  isDirectLoginProbing = true;
  try {
    for (const email of candidateEmails) {
      for (const pwd of candidatePasswords) {
        try {
          const res = await signInWithEmailAndPassword(auth, email, pwd);
          const candidateUser = res.user;
          try {
            const memberSnap = await getDoc(
              doc(db, 'workspaces', WORKSPACE_ID, 'members', candidateUser.uid)
            );
            if (memberSnap.exists()) {
              const mData = memberSnap.data() as Record<string, unknown>;
              if (mData.status !== 'ACTIVE') {
                await signOut(auth).catch(() => {});
                inactiveMemberError = 'Akun ini sedang dinonaktifkan oleh Administrator.';
                continue;
              }
              signedInUser = candidateUser;
              activeMemberData = mData;
              break;
            } else {
              // Possibly an older revoked password alias (.v1) while newer alias (.v2+) is active
              missingMemberEncountered = true;
              await signOut(auth).catch(() => {});
            }
          } catch {
            missingMemberEncountered = true;
            await signOut(auth).catch(() => {});
          }
        } catch (err: unknown) {
          const code = (err as { code?: string })?.code || '';
          lastErrorCode = code;
          if (code === 'auth/operation-not-allowed') {
            return {
              ok: false,
              providerDisabled: true,
              error:
                'Metode login Email/Password belum diaktifkan di Firebase Console. Aktifkan 1 tombol "Email/Password" di Firebase Console -> Authentication -> Sign-in method agar staf bisa langsung login tanpa Gmail.'
            };
          }
          if (code === 'auth/too-many-requests') {
            return {
              ok: false,
              error: 'Terlalu banyak percobaan login. Tunggu 1-2 menit lalu coba kembali.'
            };
          }
        }
      }
      if (signedInUser && activeMemberData) break;
    }

    if (!signedInUser || !activeMemberData) {
      if (inactiveMemberError) {
        return { ok: false, error: inactiveMemberError };
      }
      if (missingMemberEncountered) {
        return {
          ok: false,
          error: 'Password lama sudah tidak berlaku atau akun ini belum diaktifkan di workspace GMCC. Gunakan password terbaru atau minta Admin klik "Tes & Perbaiki Login" di menu System Admin.'
        };
      }
      if (lastErrorCode === 'auth/wrong-password' || lastErrorCode === 'auth/invalid-credential') {
        return {
          ok: false,
          error: 'Username atau password tidak cocok dengan akun Cloud. Periksa huruf besar/kecil password Anda, atau minta Admin klik "Tes & Perbaiki Login" / atur ulang password di menu System Admin.'
        };
      }
      return { ok: false, error: 'Akun belum terdaftar untuk login langsung Cloud.' };
    }

    // Hydrate staff profile from Firestore using the authenticated UID
    try {
      const mData = activeMemberData;
      const profileId = String(mData.staffProfileId || '');
      let profileSnap = profileId
        ? await getDoc(doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId))
        : null;

      // Fallback for legacy Admin member docs whose staffProfileId pointed to 'usr-admin' instead of 'u-1'
      if ((!profileSnap || !profileSnap.exists()) && String(mData.role || '') === 'ADMIN') {
        const fallbackSnap = await getDoc(doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', 'u-1'));
        if (fallbackSnap.exists()) {
          profileSnap = fallbackSnap;
        }
      }

      if (!profileSnap || !profileSnap.exists()) {
        await signOut(auth).catch(() => {});
        return { ok: false, error: 'Profil staf GMCC tidak ditemukan di Cloud.' };
      }

      const p = profileSnap.data();
      if (p.status === 'INACTIVE') {
        await signOut(auth).catch(() => {});
        return { ok: false, error: `Akun "${p.name || cleanInput}" dinonaktifkan oleh Administrator.` };
      }

      let email = String(mData.email || signedInUser.email || `${p.username}@golomori.id`);
      let phone: string | undefined;
      let passwordSalt: string | undefined;
      let passwordHash: string | undefined;

      try {
        const credSnap = await getDoc(
          doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileSnap.id, 'private', 'credentials')
        );
        if (credSnap.exists()) {
          const c = credSnap.data();
          if (c.email) email = String(c.email);
          if (c.phone) phone = String(c.phone);
          if (c.passwordSalt) passwordSalt = String(c.passwordSalt);
          if (c.passwordHash) passwordHash = String(c.passwordHash);
        }
      } catch {
        // Optional PII fetch
      }

      const hydratedUser = normalizeUserAccount({
        id: String(p.id || profileSnap.id),
        username: String(p.username || cleanInput),
        name: String(p.name || cleanInput),
        role: sanitizeRole(p.role),
        department: String(p.department || 'General'),
        jobTitle: p.jobTitle ? String(p.jobTitle) : undefined,
        phone,
        status: 'ACTIVE',
        password: '',
        passwordSalt,
        passwordHash,
        linkedAuthUid: signedInUser.uid,
        email,
        avatarUrl: p.avatarUrl ? String(p.avatarUrl) : undefined,
        signatureUrl: p.signatureUrl ? String(p.signatureUrl) : undefined,
        lastLogin: p.lastLogin ? String(p.lastLogin) : undefined
      });

      return { ok: true, user: hydratedUser };
    } catch (err) {
      console.error('Direct cloud login profile fetch error:', err);
      return { ok: false, error: 'Gagal memuat profil akun dari Database Cloud.' };
    }
  } finally {
    isDirectLoginProbing = false;
    notifyCloudAuthListeners(auth.currentUser);
  }
}

/**
 * Silently provisions a Firebase Email/Password auth account on an isolated secondary Auth app
 * so Admin's primary Firebase session is NEVER logged out.
 */
export const COMMON_LEGACY_PASSWORDS = [
  'pass123',
  'pass1234',
  'Pas1233',
  'pas1233',
  'admin123',
  'gm123',
  'finance123',
  'purchasing123',
  'receiving123',
  'chef123',
  'eng123',
  'mice123',
  'nuka123',
  'gmcc123',
  'gmcc2026',
  '123456'
];

export async function provisionStaffAuthAccount(
  username: string,
  rawPassword: string,
  previousPassword?: string
): Promise<{ uid?: string; authEmail: string; providerDisabled?: boolean; error?: string }> {
  const cleanUser = String(username || '').trim().replace(/^@+/, '').toLowerCase();
  const primaryEmail = buildStaffAuthEmail(cleanUser, 1);
  const cleanPass = String(rawPassword ?? '').trim();
  if (!cleanPass) {
    return { authEmail: primaryEmail };
  }
  const fbPassword = toFirebaseAuthPassword(cleanPass);
  const provAuth = getProvisionerAuth();

  const tryProvisionSingleEmail = async (
    targetEmail: string,
    allowLegacyRecovery: boolean
  ): Promise<{ uid?: string; providerDisabled?: boolean; emailInUseWithOtherPass?: boolean; error?: string }> => {
    try {
      const created = await createUserWithEmailAndPassword(provAuth, targetEmail, fbPassword);
      return { uid: created.user.uid };
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        return { providerDisabled: true };
      }
      if (code === 'auth/too-many-requests') {
        return { error: 'Firebase Auth membatasi percobaan sementara (too-many-requests). Tunggu 1 menit lalu coba simpan ulang.' };
      }
      if (code === 'auth/email-already-in-use') {
        try {
          const signed = await signInWithEmailAndPassword(provAuth, targetEmail, fbPassword);
          return { uid: signed.user.uid };
        } catch (signErr: unknown) {
          const signCode = (signErr as { code?: string })?.code || '';
          if (signCode === 'auth/too-many-requests') {
            return { error: 'Firebase Auth membatasi percobaan sementara (too-many-requests). Tunggu 1 menit lalu coba simpan ulang.' };
          }
          // Try recovering ONLY with known previousPassword or at most 2 targeted legacy defaults
          // so Firebase Auth NEVER trips auth/too-many-requests rate-limit lockout!
          const recoveryCandidates: string[] = [];
          const pushCandidate = (cand: string) => {
            const c = cand.trim();
            if (!c || c === cleanPass) return;
            const wrapped = toFirebaseAuthPassword(c);
            if (!recoveryCandidates.includes(wrapped)) recoveryCandidates.push(wrapped);
          };

          if (previousPassword) {
            pushCandidate(previousPassword);
          } else if (allowLegacyRecovery) {
            if (cleanUser === 'admin') {
              pushCandidate('admin123');
              pushCandidate('gmcc123');
            } else {
              pushCandidate('pass123');
              if (cleanUser) pushCandidate(`${cleanUser}123`);
            }
          }
          for (const prevPwd of recoveryCandidates) {
            try {
              const signedOld = await signInWithEmailAndPassword(provAuth, targetEmail, prevPwd);
              await updatePassword(signedOld.user, fbPassword);
              return { uid: signedOld.user.uid };
            } catch (recErr: unknown) {
              const recCode = (recErr as { code?: string })?.code || '';
              if (recCode === 'auth/too-many-requests') {
                return { error: 'Firebase Auth membatasi percobaan sementara (too-many-requests). Tunggu 1 menit lalu coba simpan ulang.' };
              }
            }
          }
          return { emailInUseWithOtherPass: true };
        }
      }
      return { error: code || 'auth/unknown-error' };
    }
  };

  try {
    // 1. Try primary auth email (username@staff.golomori.id)
    const first = await tryProvisionSingleEmail(primaryEmail, true);
    if (first.providerDisabled) {
      return { authEmail: primaryEmail, providerDisabled: true };
    }
    if (first.uid) {
      return { uid: first.uid, authEmail: primaryEmail };
    }
    if (first.error) {
      return { authEmail: primaryEmail, error: first.error };
    }

    // 2. If primary email is locked to an unknown old password (Admin reset without knowing old password),
    // seamlessly provision a fresh versioned alias (.v2..v8) so the new password activates immediately!
    if (first.emailInUseWithOtherPass) {
      for (let v = 2; v <= STAFF_AUTH_MAX_VERSION; v++) {
        const aliasEmail = buildStaffAuthEmail(cleanUser, v);
        const attempt = await tryProvisionSingleEmail(aliasEmail, false);
        if (attempt.providerDisabled) {
          return { authEmail: aliasEmail, providerDisabled: true };
        }
        if (attempt.uid) {
          return { uid: attempt.uid, authEmail: aliasEmail };
        }
        if (attempt.error) {
          return { authEmail: aliasEmail, error: attempt.error };
        }
      }
      return {
        authEmail: primaryEmail,
        error: `Semua slot alias login untuk @${cleanUser} sudah terpakai oleh password lain. Hubungi IT Admin.`
      };
    }

    return { authEmail: primaryEmail, error: 'Gagal mendaftarkan akses login Cloud untuk akun ini.' };
  } finally {
    await signOut(provAuth).catch(() => {});
  }
}

export async function signOutCloud(): Promise<void> {
  await signOut(auth);
}

export function subscribeCloudAuth(cb: (user: FirebaseUser | null) => void): () => void {
  cloudAuthListeners.add(cb);
  const unsub = onAuthStateChanged(auth, user => {
    if (isDirectLoginProbing) return;
    cb(user);
  });
  return () => {
    cloudAuthListeners.delete(cb);
    unsub();
  };
}

// ============================================================================
// Workspace Bootstrap & Verified Staff Auto-Enrollment
// ============================================================================
export async function checkIsCloudAdmin(user: FirebaseUser): Promise<boolean> {
  if (isBootstrapAdminUser(user)) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

const TX_RESET_MARKER_RECORD_ID = 'tx_reset_20261130_v1';
const RESETTABLE_TX_COLLECTIONS = new Set<ErpCollectionType>([
  'PR',
  'PO',
  'GRN',
  'PETTY_CASH',
  'BILLING_FILE'
]);

export async function ensureCloudWorkspaceReady(
  fbUser: FirebaseUser,
  localBundle: LocalErpBundle
): Promise<{
  ready: boolean;
  isAdmin: boolean;
  linkedStaffProfileId?: string;
  seededInitialData: boolean;
  syncedLocalUsersCount?: number;
  transactionsResetToZero?: boolean;
  deletedTransactionsCount?: number;
  providerDisabled?: boolean;
  message?: string;
}> {
  const userEmail = String(fbUser.email || '').trim().toLowerCase();
  const isAdmin = await checkIsCloudAdmin(fbUser);
  const wsPath = `workspaces/${WORKSPACE_ID}`;
  const wsRef = doc(db, 'workspaces', WORKSPACE_ID);
  const memberEmails = buildBoundedMemberEmails(localBundle.users, fbUser.emailVerified ? userEmail : null);
  const memberUids = buildBoundedMemberUids(localBundle.users, [fbUser.uid]);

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
          memberUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, wsPath);
      }
    }

    // 2. Ensure admin's own workspace member gate document exists (and heal legacy 'usr-admin' profileId)
    const memberPath = `workspaces/${WORKSPACE_ID}/members/${fbUser.uid}`;
    const memberRef = doc(db, 'workspaces', WORKSPACE_ID, 'members', fbUser.uid);
    try {
      const mSnap = await getDoc(memberRef);
      const adminStaff =
        localBundle.users.find(u => u.id === 'u-1' || u.username === 'admin') ||
        localBundle.users.find(u => u.role === 'ADMIN') ||
        localBundle.users[0];
      const resolvedAdminProfileId = sanitizeFirestoreId(adminStaff?.id || 'u-1', 'u');
      if (!mSnap.exists()) {
        await setDoc(memberRef, {
          uid: fbUser.uid,
          workspaceId: WORKSPACE_ID,
          email: sanitizeEmail(userEmail, BOOTSTRAP_ADMIN_EMAIL),
          staffProfileId: resolvedAdminProfileId,
          role: 'ADMIN',
          status: 'ACTIVE',
          ownerId: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      } else if (mSnap.data()?.staffProfileId === 'usr-admin' && resolvedAdminProfileId !== 'usr-admin') {
        await updateDoc(memberRef, {
          staffProfileId: resolvedAdminProfileId,
          updatedAt: serverTimestamp()
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, memberPath);
    }

    // 3. Check existing cloud staffProfiles -> seed if Cloud is empty,
    // or auto-upload ONLY brand-new un-synced local accounts (no passwordHash yet & not deleted).
    // Deleted accounts are NEVER resurrected!
    const staffColPath = `workspaces/${WORKSPACE_ID}/staffProfiles`;
    let existingCloudProfiles = 0;
    const existingCloudProfileIds = new Set<string>();
    const existingCloudUsernames = new Set<string>();
    const existingCloudLinkedByPid = new Map<string, boolean>();
    const cloudMemberEmailSet = new Set<string>([BOOTSTRAP_ADMIN_EMAIL]);
    if (fbUser.emailVerified && userEmail) cloudMemberEmailSet.add(userEmail);
    const cloudMemberUidSet = new Set<string>([fbUser.uid]);

    const existingCloudStaffToGrantAdmin: Array<{ uid: string; email: string; name: string }> = [];
    try {
      const existingStaff = await getDocs(buildWorkspaceCollectionQuery(fbUser, 'staffProfiles'));
      existingCloudProfiles = existingStaff.size;
      existingStaff.forEach(d => {
        existingCloudProfileIds.add(d.id);
        const data = d.data();
        if (data.username) existingCloudUsernames.add(String(data.username).trim().toLowerCase());
        existingCloudLinkedByPid.set(d.id, Boolean(data.linkedAuthUid));
        if (data.linkedAuthUid) {
          const uid = String(data.linkedAuthUid).trim();
          cloudMemberUidSet.add(uid);
          const roleVal = sanitizeRole(data.role);
          if ((roleVal === 'ADMIN' || roleVal === 'GM') && data.status === 'ACTIVE' && VALID_ID_REGEX.test(uid)) {
            existingCloudStaffToGrantAdmin.push({
              uid,
              email: buildStaffAuthEmail(String(data.username || d.id)),
              name: clampString(data.name, 120, 'Admin GMCC')
            });
          }
        }
        if (Array.isArray(data.memberEmails)) {
          data.memberEmails.forEach((em: unknown) => {
            const clean = sanitizeEmail(em, '');
            if (clean) cloudMemberEmailSet.add(clean);
          });
        }
        if (Array.isArray(data.memberUids)) {
          data.memberUids.forEach((uid: unknown) => {
            const clean = String(uid || '').trim();
            if (clean && VALID_ID_REGEX.test(clean)) cloudMemberUidSet.add(clean);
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

    // Ensure all active ADMIN & GM staff accounts have /admins/{uid} so GM can also create/sync staff directly
    for (const adm of existingCloudStaffToGrantAdmin) {
      try {
        const adminRecRef = doc(db, 'admins', adm.uid);
        const existingAdminRec = await getDoc(adminRecRef);
        if (!existingAdminRec.exists()) {
          await setDoc(adminRecRef, {
            uid: adm.uid,
            email: sanitizeEmail(adm.email, buildStaffAuthEmail('admin')),
            displayName: adm.name,
            grantedBy: fbUser.uid,
            createdAt: serverTimestamp()
          });
        }
      } catch (err) {
        console.warn('Ensure GM/ADMIN cloud admin record warning:', err);
      }
    }

    // Auto-upload any unsynced local-only staff accounts (e.g. created while GM/non-admin)
    // OR existing Cloud profiles missing linkedAuthUid where local password is known!
    let autoSyncedLocalUsersCount = 0;
    const newlyProvisionedUids: string[] = [];
    const unsyncedLocalUsers = localBundle.users.filter(u => {
      if (isUserDeleted(u.id)) return false;
      const pid = sanitizeFirestoreId(u.id, 'usr');
      const uname = String(u.username || '').trim().toLowerCase();
      const notInCloudYet = !u.passwordHash && !existingCloudProfileIds.has(pid) && !existingCloudUsernames.has(uname);
      const missingDirectAuth = existingCloudProfileIds.has(pid) && !existingCloudLinkedByPid.get(pid) && Boolean(u.password && u.password.trim());
      return notInCloudYet || missingDirectAuth;
    });
    if (unsyncedLocalUsers.length > 0) {
      for (const localUser of unsyncedLocalUsers) {
        try {
          const syncRes = await syncStaffUserToCloud(localUser, localBundle.users, { skipPropagate: true });
          if (syncRes?.synced) {
            autoSyncedLocalUsersCount++;
            if (syncRes.linkedAuthUid) {
              newlyProvisionedUids.push(syncRes.linkedAuthUid);
              cloudMemberUidSet.add(syncRes.linkedAuthUid);
            }
          }
        } catch (err) {
          console.warn('Auto-upload unsynced local staff warning:', err);
        }
      }
      if (autoSyncedLocalUsersCount > 0) {
        await propagateMemberEmailsToWorkspace(fbUser, localBundle.users, newlyProvisionedUids);
      }
    }

    // Cache known active workspace members without rewriting all erpDocuments on every Admin startup
    // (erpDocuments visibility is now enforced directly via Master Gate workspaceId + isActiveWorkspaceMember).
    recordKnownWorkspaceMembers(
      Array.from(cloudMemberEmailSet),
      Array.from(cloudMemberUidSet),
      true
    );

    // 4. One-time automatic reset of Purchasing (PR/PO), Receiving (GRN), and Petty Cash (Settlement/Billing)
    // back to zero in Cloud — strictly preserving 100% of Master Data and User Admin accounts!
    let transactionsResetToZero = false;
    let deletedTransactionsCount = 0;
    const markerDocId = buildErpDocId('AUDIT_LOG', TX_RESET_MARKER_RECORD_ID);
    const markerRef = doc(db, 'workspaces', WORKSPACE_ID, 'erpDocuments', markerDocId);
    try {
      const markerSnap = await getDoc(markerRef);
      if (!markerSnap.exists()) {
        const resetRes = await wipeCloudTransactionsKeepMasterAndUsers(
          fbUser,
          Array.from(cloudMemberEmailSet),
          Array.from(cloudMemberUidSet)
        );
        deletedTransactionsCount = resetRes.deletedCount;
        transactionsResetToZero = true;

        const safeEmails = Array.from(cloudMemberEmailSet).slice(0, 50);
        if (safeEmails.length === 0) safeEmails.push(BOOTSTRAP_ADMIN_EMAIL);
        const safeUids = Array.from(cloudMemberUidSet).filter(id => VALID_ID_REGEX.test(id)).slice(0, 50);

        await setDoc(markerRef, {
          id: markerDocId,
          workspaceId: WORKSPACE_ID,
          collectionType: 'AUDIT_LOG',
          status: 'ACTIVE',
          ownerId: fbUser.uid,
          memberEmails: safeEmails,
          memberUids: safeUids,
          payload: {
            id: TX_RESET_MARKER_RECORD_ID,
            timestamp: new Date().toISOString(),
            userId: 'system-admin',
            userName: 'System Administrator',
            action: 'TRANSACTION_RESET_TO_ZERO',
            module: 'SYSTEM',
            details: `Reset transaksi Pembelian (PR/PO), Penerimaan (GRN), dan Petty Cash ke nol (${deletedTransactionsCount} dokumen dibersihkan). Master Data & User Admin tetap utuh.`
          },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
    } catch (err) {
      console.warn('One-time cloud transaction reset check warning:', err);
    }

    return {
      ready: true,
      isAdmin: true,
      seededInitialData: false,
      syncedLocalUsersCount: autoSyncedLocalUsersCount,
      transactionsResetToZero,
      deletedTransactionsCount
    };
  }

  // Non-admin user (either Direct Email/Password staff OR verified Google staff): check Master Gate membership first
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
    // Proceed to verified Google auto-enrollment if applicable
  }

  // Only verified Google users can auto-enroll by email; unverified Email/Password users require Admin provisioning
  if (!fbUser.emailVerified || !userEmail) {
    return {
      ready: false,
      isAdmin: false,
      seededInitialData: false,
      message: 'Akun ini belum diaktifkan di workspace GMCC. Minta Admin klik "Sinkronkan Semua Akun ke Cloud" di menu System Admin.'
    };
  }

  // Query staffProfiles allowed for this verified Google email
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
  allUsers: UserAccount[],
  extraUids: string[] = []
): Promise<void> {
  const isAdmin = await checkIsCloudAdmin(fbUser);
  if (!isAdmin) return;

  const emailSet = new Set<string>(
    buildBoundedMemberEmails(allUsers, fbUser.emailVerified ? fbUser.email : null)
  );
  const uidSet = new Set<string>(buildBoundedMemberUids(allUsers, [fbUser.uid, ...extraUids]));

  // Include every currently ACTIVE enrolled member's real Auth UID & email from /members
  // (avoids carrying forward revoked/old UIDs so memberUids never overflows the 50-item cap!)
  try {
    const membersSnap = await getDocs(
      query(
        collection(db, 'workspaces', WORKSPACE_ID, 'members'),
        where('workspaceId', '==', WORKSPACE_ID)
      )
    );
    membersSnap.forEach(d => {
      const m = d.data();
      if (m.status !== 'ACTIVE') return;
      const uid = String(m.uid || d.id || '').trim();
      if (uid && VALID_ID_REGEX.test(uid)) uidSet.add(uid);
      const em = sanitizeEmail(m.email, '');
      if (em && !em.endsWith(`@${STAFF_AUTH_DOMAIN}`)) emailSet.add(em);
    });
  } catch (err) {
    console.warn('Propagate members scan skipped:', err);
  }

  const staffDocsToCheck: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];
  try {
    const staffSnap = await getDocs(buildWorkspaceCollectionQuery(fbUser, 'staffProfiles'));
    staffSnap.forEach(d => {
      const data = d.data();
      if (data.status !== 'INACTIVE' && data.linkedAuthUid) {
        const uid = String(data.linkedAuthUid).trim();
        if (VALID_ID_REGEX.test(uid)) uidSet.add(uid);
      }
      staffDocsToCheck.push({ ref: d.ref, data });
    });
  } catch (err) {
    console.warn('Propagate memberEmails/memberUids staffProfiles scan skipped:', err);
  }

  const memberEmails = Array.from(emailSet).slice(0, 50);
  const memberUids = Array.from(uidSet).slice(0, 50);
  recordKnownWorkspaceMembers(memberEmails, memberUids, true);

  const arraysDiffer = (existing: unknown, desired: string[]) => {
    const arr = Array.isArray(existing) ? (existing as string[]) : [];
    return arr.length !== desired.length || desired.some(val => !arr.includes(val));
  };

  const refsToUpdate: ReturnType<typeof doc>[] = [doc(db, 'workspaces', WORKSPACE_ID)];
  for (const item of staffDocsToCheck) {
    if (arraysDiffer(item.data.memberEmails, memberEmails) || arraysDiffer(item.data.memberUids, memberUids)) {
      refsToUpdate.push(item.ref);
    }
  }

  const CHUNK_SIZE = 180;
  for (let i = 0; i < refsToUpdate.length; i += CHUNK_SIZE) {
    const chunk = refsToUpdate.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const ref of chunk) {
      batch.update(ref, {
        memberEmails,
        memberUids,
        updatedAt: serverTimestamp()
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      console.warn('Propagate memberEmails/memberUids batch commit warning:', err);
    }
  }
}

export interface SyncStaffUserResult {
  linkedAuthUid?: string;
  providerDisabled?: boolean;
  skippedNonAdmin?: boolean;
  synced?: boolean;
  passwordSalt?: string;
  passwordHash?: string;
  authProvisionError?: string;
}

export async function syncStaffUserToCloud(
  user: UserAccount,
  allUsers: UserAccount[],
  options?: { skipPropagate?: boolean; previousPassword?: string }
): Promise<SyncStaffUserResult | void> {
  const fbUser = auth.currentUser;
  if (!fbUser) return { synced: false };

  const norm = normalizeUserAccount(user);
  const profileId = sanitizeFirestoreId(norm.id, 'usr');
  const memberEmails = buildBoundedMemberEmails(allUsers, fbUser.emailVerified ? fbUser.email : null);
  const isAdmin = await checkIsCloudAdmin(fbUser);

  const profilePath = `workspaces/${WORKSPACE_ID}/staffProfiles/${profileId}`;
  const credPath = `${profilePath}/private/credentials`;
  const profileRef = doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId);
  const credRef = doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId, 'private', 'credentials');

  try {
    const existingProfile = await getDoc(profileRef);
    let existingCredData: Record<string, unknown> | null = null;
    try {
      const existingCredSnap = await getDoc(credRef);
      if (existingCredSnap.exists()) {
        existingCredData = existingCredSnap.data() as Record<string, unknown>;
      }
    } catch {
      // Non-admin cannot read another user's private/credentials
    }

    // Compute salted SHA-256 hash whenever password is set or no hash exists yet
    let passwordSalt =
      norm.passwordSalt || (existingCredData?.passwordSalt ? String(existingCredData.passwordSalt) : '');
    let passwordHash =
      norm.passwordHash || (existingCredData?.passwordHash ? String(existingCredData.passwordHash) : '');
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
      const isOwnProfile =
        (existingProfile.exists() && existingProfile.data()?.linkedAuthUid === fbUser.uid) ||
        Boolean(
          existingCredData &&
            (existingCredData.linkedAuthUid === fbUser.uid ||
              (fbUser.emailVerified &&
                String(existingCredData.email || '').toLowerCase() === String(fbUser.email || '').toLowerCase()))
        );

      if (!isOwnProfile) {
        // Explicitly report skippedNonAdmin instead of silently pretending sync succeeded!
        return { skippedNonAdmin: true, synced: false };
      }

      if (norm.password && norm.password.trim().length > 0 && !fbUser.emailVerified) {
        try {
          // Re-authenticate first when previousPassword is provided so updatePassword NEVER fails with auth/requires-recent-login
          if (options?.previousPassword && fbUser.email) {
            try {
              const credential = EmailAuthProvider.credential(
                fbUser.email,
                toFirebaseAuthPassword(options.previousPassword.trim())
              );
              await reauthenticateWithCredential(fbUser, credential);
            } catch {
              // Proceed to updatePassword directly if session is already recent
            }
          }
          await updatePassword(fbUser, toFirebaseAuthPassword(norm.password.trim()));
        } catch (pwErr: unknown) {
          const code = (pwErr as { code?: string })?.code || '';
          console.warn('Firebase Auth self updatePassword error:', pwErr);
          return {
            synced: false,
            authProvisionError:
              code === 'auth/requires-recent-login'
                ? 'Sesi login Anda sudah terlalu lama untuk mengganti password. Silakan Logout lalu Login kembali, kemudian ubah password.'
                : `Gagal memperbarui password login Cloud (${code || 'unknown'}). Silakan coba lagi.`
          };
        }
      }
      if (existingCredData && passwordSalt && passwordHash) {
        await updateDoc(credRef, {
          passwordSalt: clampString(passwordSalt, 64, generateSalt()),
          passwordHash: clampString(passwordHash, 128),
          linkedAuthUid: fbUser.uid,
          updatedAt: serverTimestamp()
        });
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
      return {
        linkedAuthUid: fbUser.uid,
        synced: true,
        passwordSalt,
        passwordHash
      };
    }

    // Guarantee username >= 2 chars for Firestore rules (isValidStaffProfile)
    let safeUsername = clampString(norm.username, 64, 'user');
    if (safeUsername.length < 2) {
      safeUsername = `${safeUsername || 'u'}_gmcc`;
    }

    const oldLinkedUid =
      (existingProfile.exists() && existingProfile.data()?.linkedAuthUid
        ? String(existingProfile.data().linkedAuthUid)
        : undefined) ||
      (existingCredData?.linkedAuthUid ? String(existingCredData.linkedAuthUid) : undefined);

    let preservedLinkedUid = norm.linkedAuthUid || oldLinkedUid;

    let providerDisabled = false;
    // Silently provision Firebase Email/Password auth account so staff can log in directly on any computer without Gmail popup
    if (norm.password && norm.password.trim().length > 0) {
      let updatedSelfDirectly = false;
      // When an Admin/GM logged in via Email/Password changes their OWN password, update their active Firebase Auth
      // user directly in-place first (zero .v2 alias churn, zero rate-limit lockout, immediate activation!).
      if (oldLinkedUid && oldLinkedUid === fbUser.uid && !fbUser.emailVerified) {
        try {
          if (options?.previousPassword && fbUser.email) {
            try {
              const credential = EmailAuthProvider.credential(
                fbUser.email,
                toFirebaseAuthPassword(options.previousPassword.trim())
              );
              await reauthenticateWithCredential(fbUser, credential);
            } catch {
              // Proceed to updatePassword directly if current session is recent
            }
          }
          await updatePassword(fbUser, toFirebaseAuthPassword(norm.password.trim()));
          preservedLinkedUid = fbUser.uid;
          updatedSelfDirectly = true;
        } catch (selfPwErr) {
          console.warn('Admin direct self updatePassword fallback to provisioner:', selfPwErr);
        }
      }

      if (!updatedSelfDirectly) {
        const prov = await provisionStaffAuthAccount(
          safeUsername,
          norm.password.trim(),
          options?.previousPassword
        );
        if (prov.uid) {
          preservedLinkedUid = prov.uid;
        } else if (prov.providerDisabled) {
          providerDisabled = true;
        } else {
          // NEVER silently write a new Firestore passwordHash when Firebase Auth failed to accept it!
          return {
            synced: false,
            authProvisionError:
              prov.error ||
              `Gagal menyinkronkan password login Cloud untuk @${safeUsername}. Coba simpan ulang 1 menit lagi.`
          };
        }
      }
    }

    const canonicalMembers = await resolveCanonicalMemberLists(fbUser, allUsers, [preservedLinkedUid]);
    const finalMemberEmails = canonicalMembers.memberEmails;
    const memberUids = canonicalMembers.memberUids;

    const batch = writeBatch(db);

    // If Admin reset password via a new versioned auth UID, revoke old member gate immediately
    if (
      oldLinkedUid &&
      preservedLinkedUid &&
      oldLinkedUid !== preservedLinkedUid &&
      oldLinkedUid !== fbUser.uid &&
      VALID_ID_REGEX.test(oldLinkedUid)
    ) {
      batch.delete(doc(db, 'workspaces', WORKSPACE_ID, 'members', oldLinkedUid));
      try {
        const oldAdminRef = doc(db, 'admins', oldLinkedUid);
        const oldAdminSnap = await getDoc(oldAdminRef);
        if (oldAdminSnap.exists()) {
          batch.delete(oldAdminRef);
        }
      } catch {
        // Ignore if no old admin doc existed
      }
    }

    const profilePayload: Record<string, unknown> = {
      id: profileId,
      workspaceId: WORKSPACE_ID,
      username: safeUsername,
      name: clampString(norm.name, 120, 'Staff GMCC'),
      role: sanitizeRole(norm.role),
      department: clampString(norm.department, 120, 'General'),
      status: norm.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      memberEmails: finalMemberEmails,
      memberUids,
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
      email: sanitizeEmail(norm.email, buildStaffAuthEmail(safeUsername)),
      passwordSalt: clampString(passwordSalt, 64),
      passwordHash: clampString(passwordHash, 128),
      updatedAt: serverTimestamp()
    };
    if (norm.phone && norm.phone.trim()) credPayload.phone = clampString(norm.phone, 40);
    if (preservedLinkedUid) credPayload.linkedAuthUid = clampString(preservedLinkedUid, 128);

    if (existingCredData) {
      credPayload.ownerId = existingCredData.ownerId;
      credPayload.createdAt = existingCredData.createdAt;
      batch.set(credRef, credPayload);
    } else {
      credPayload.ownerId = fbUser.uid;
      credPayload.createdAt = serverTimestamp();
      batch.set(credRef, credPayload);
    }

    // Admin-provisioned Master Gate membership doc for direct UID-based login & instant revocation
    if (preservedLinkedUid && VALID_ID_REGEX.test(preservedLinkedUid)) {
      const memberRef = doc(db, 'workspaces', WORKSPACE_ID, 'members', preservedLinkedUid);
      const existingMember = await getDoc(memberRef);
      const staffStatus = norm.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      if (existingMember.exists()) {
        batch.update(memberRef, {
          email: sanitizeEmail(norm.email, buildStaffAuthEmail(safeUsername)),
          staffProfileId: profileId,
          role: sanitizeRole(norm.role),
          status: staffStatus,
          updatedAt: serverTimestamp()
        });
      } else {
        batch.set(memberRef, {
          uid: preservedLinkedUid,
          workspaceId: WORKSPACE_ID,
          email: sanitizeEmail(norm.email, buildStaffAuthEmail(safeUsername)),
          staffProfileId: profileId,
          role: sanitizeRole(norm.role),
          status: staffStatus,
          ownerId: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }

      // Grant Admin record for role === 'ADMIN' OR 'GM' (both have System Admin access in GMCC ERP)
      const normalizedRole = sanitizeRole(norm.role);
      if ((normalizedRole === 'ADMIN' || normalizedRole === 'GM') && staffStatus === 'ACTIVE') {
        const adminRecRef = doc(db, 'admins', preservedLinkedUid);
        const existingAdminRec = await getDoc(adminRecRef);
        if (!existingAdminRec.exists()) {
          batch.set(adminRecRef, {
            uid: preservedLinkedUid,
            email: sanitizeEmail(norm.email, buildStaffAuthEmail(safeUsername)),
            displayName: clampString(norm.name, 120, 'Admin GMCC'),
            grantedBy: fbUser.uid,
            createdAt: serverTimestamp()
          });
        }
      }
    }

    // Keep root workspace memberEmails & memberUids updated when Admin modifies users
    const wsRef = doc(db, 'workspaces', WORKSPACE_ID);
    batch.update(wsRef, {
      memberEmails: finalMemberEmails,
      memberUids,
      updatedAt: serverTimestamp()
    });

    await batch.commit();

    // Propagate updated memberEmails & memberUids across all staffProfiles & erpDocuments
    if (!options?.skipPropagate) {
      await propagateMemberEmailsToWorkspace(
        fbUser,
        allUsers,
        preservedLinkedUid ? [preservedLinkedUid] : []
      );
    }

    return {
      linkedAuthUid: preservedLinkedUid,
      providerDisabled,
      synced: true,
      passwordSalt,
      passwordHash
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, credPath);
  }
}

/**
 * Syncs ONLY staff user accounts (staffProfiles, private/credentials, members, admins, and
 * workspace memberEmails/memberUids access propagation) to Cloud WITHOUT overwriting any
 * existing ERP transaction or Master Data payloads!
 */
export async function syncAllStaffUsersToCloud(
  fbUser: FirebaseUser,
  users: UserAccount[]
): Promise<{
  syncedUsers: number;
  provisionedDirectCount: number;
  skippedNonAdmin?: boolean;
  providerDisabled?: boolean;
  syncedMeta: Record<string, { passwordSalt?: string; passwordHash?: string; linkedAuthUid?: string }>;
  failedUsers: string[];
}> {
  const isAdmin = await checkIsCloudAdmin(fbUser);
  if (!isAdmin) {
    return {
      syncedUsers: 0,
      provisionedDirectCount: 0,
      skippedNonAdmin: true,
      syncedMeta: {},
      failedUsers: []
    };
  }

  const provisionedUids: string[] = [fbUser.uid];
  const syncedMeta: Record<string, { passwordSalt?: string; passwordHash?: string; linkedAuthUid?: string }> = {};
  const failedUsers: string[] = [];
  let syncedUsers = 0;
  let provisionedDirectCount = 0;
  let providerDisabled = false;

  for (const u of users) {
    try {
      const syncRes = await syncStaffUserToCloud(u, users, { skipPropagate: true });
      if (syncRes?.synced) {
        syncedUsers++;
        syncedMeta[u.id] = {
          passwordSalt: syncRes.passwordSalt,
          passwordHash: syncRes.passwordHash,
          linkedAuthUid: syncRes.linkedAuthUid
        };
      } else if (syncRes?.authProvisionError) {
        failedUsers.push(`@${u.username} (${syncRes.authProvisionError})`);
      }
      if (syncRes?.linkedAuthUid) {
        provisionedUids.push(syncRes.linkedAuthUid);
        provisionedDirectCount++;
      }
      if (syncRes?.providerDisabled) {
        providerDisabled = true;
      }
    } catch (err) {
      console.error(`Failed syncing user @${u.username}:`, err);
      failedUsers.push(`@${u.username}`);
    }
  }

  await propagateMemberEmailsToWorkspace(fbUser, users, provisionedUids);

  return {
    syncedUsers,
    provisionedDirectCount,
    providerDisabled,
    syncedMeta,
    failedUsers
  };
}

export type StaffLoginAuditStatus =
  | 'VERIFIED_OK'
  | 'REPAIRED_OK'
  | 'PRIVATE_STRUCTURAL_OK'
  | 'DESYNCED_NEEDS_RESET'
  | 'RATE_LIMITED'
  | 'INACTIVE'
  | 'ERROR';

export interface StaffLoginAuditItem {
  userId: string;
  username: string;
  name: string;
  status: StaffLoginAuditStatus;
  detail: string;
  recoveredPassword?: string;
}

export interface VerifyAndRepairAllLoginsResult {
  skippedNonAdmin?: boolean;
  items: StaffLoginAuditItem[];
  repairedCount: number;
  needsResetCount: number;
  syncedMeta: Record<string, { passwordSalt?: string; passwordHash?: string; linkedAuthUid?: string }>;
  recoveredPasswords: Record<string, string>;
}

/**
 * Simulates real Cloud login for EVERY staff account using the isolated provisioner Auth app
 * (Admin is NEVER logged out; ZERO ERP transaction/Master Data documents are modified!).
 * Automatically repairs any account whose local password is known or recoverable,
 * and explicitly flags any account whose Firebase Auth password is stuck on a legacy password
 * out of sync with Firestore's encrypted password hash.
 */
export async function verifyAndRepairAllStaffLogins(
  fbUser: FirebaseUser,
  users: UserAccount[]
): Promise<VerifyAndRepairAllLoginsResult> {
  const isAdmin = await checkIsCloudAdmin(fbUser);
  if (!isAdmin) {
    return {
      skippedNonAdmin: true,
      items: [],
      repairedCount: 0,
      needsResetCount: 0,
      syncedMeta: {},
      recoveredPasswords: {}
    };
  }

  const provAuth = getProvisionerAuth();
  const items: StaffLoginAuditItem[] = [];
  const syncedMeta: Record<string, { passwordSalt?: string; passwordHash?: string; linkedAuthUid?: string }> = {};
  const recoveredPasswords: Record<string, string> = {};
  const extraUids: string[] = [fbUser.uid];
  let repairedCount = 0;
  let needsResetCount = 0;
  let needsPropagation = false;

  // Read workspace memberUids once
  let wsMemberUids: string[] = [];
  try {
    const wsSnap = await getDoc(doc(db, 'workspaces', WORKSPACE_ID));
    if (wsSnap.exists() && Array.isArray(wsSnap.data()?.memberUids)) {
      wsMemberUids = wsSnap.data().memberUids as string[];
    }
  } catch {
    // Ignore
  }

  let rateLimitedHit = false;
  const pauseMs = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

  const testAuthPasswordOnAliases = async (
    username: string,
    rawPwd: string,
    expectedUid?: string
  ): Promise<{ ok: boolean; uid?: string; email?: string; rateLimited?: boolean }> => {
    if (rateLimitedHit) {
      return { ok: false, rateLimited: true };
    }
    const fbPwd = toFirebaseAuthPassword(rawPwd.trim());
    // Probe .v1 first; only probe up to .v4 unless expectedUid wasn't found yet, with gentle pacing
    // so Firebase Auth Email Enumeration Protection never triggers auth/too-many-requests lockout.
    const maxAuditVersion = expectedUid ? Math.min(STAFF_AUTH_MAX_VERSION, 4) : 2;
    for (let v = 1; v <= maxAuditVersion; v++) {
      const email = buildStaffAuthEmail(username, v);
      try {
        const res = await signInWithEmailAndPassword(provAuth, email, fbPwd);
        const uid = res.user.uid;
        await signOut(provAuth).catch(() => {});
        if (!expectedUid || uid === expectedUid) {
          return { ok: true, uid, email };
        }
        // Matched a different older alias UID; keep checking next alias in case active UID is newer
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/too-many-requests') {
          rateLimitedHit = true;
          return { ok: false, rateLimited: true };
        }
      }
      if (v < maxAuditVersion) {
        await pauseMs(120);
      }
    }
    return { ok: false };
  };

  try {
    let processedActiveCount = 0;
    for (const u of users) {
      if (u.status === 'INACTIVE') {
        items.push({
          userId: u.id,
          username: u.username,
          name: u.name,
          status: 'INACTIVE',
          detail: 'Akun nonaktif (sengaja diblokir).'
        });
        continue;
      }

      if (processedActiveCount > 0 && !rateLimitedHit) {
        // Gentle spacing between active users avoids bursting Firebase Auth rate-limits
        await pauseMs(220);
      }
      processedActiveCount++;

      const profileId = sanitizeFirestoreId(u.id, 'usr');
      const uname = String(u.username || '').trim().replace(/^@+/, '').toLowerCase();

      // Inspect Firestore profile + credentials + member gate
      let cloudLinkedUid: string | undefined;
      let cloudSalt: string | undefined;
      let cloudHash: string | undefined;
      let profileInCloud = false;
      let memberActiveAndLinked = false;
      let inWsMemberUids = false;

      try {
        const pSnap = await getDoc(doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId));
        if (pSnap.exists()) {
          profileInCloud = true;
          const pData = pSnap.data();
          if (pData.linkedAuthUid) cloudLinkedUid = String(pData.linkedAuthUid);
        }
        const cSnap = await getDoc(
          doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId, 'private', 'credentials')
        );
        if (cSnap.exists()) {
          const cData = cSnap.data();
          if (cData.passwordSalt) cloudSalt = String(cData.passwordSalt);
          if (cData.passwordHash) cloudHash = String(cData.passwordHash);
          if (!cloudLinkedUid && cData.linkedAuthUid) cloudLinkedUid = String(cData.linkedAuthUid);
        }
        if (cloudLinkedUid) {
          inWsMemberUids = wsMemberUids.includes(cloudLinkedUid);
          const mSnap = await getDoc(doc(db, 'workspaces', WORKSPACE_ID, 'members', cloudLinkedUid));
          if (
            mSnap.exists() &&
            mSnap.data()?.status === 'ACTIVE' &&
            String(mSnap.data()?.staffProfileId || '') === profileId
          ) {
            memberActiveAndLinked = true;
          }
        }
      } catch (err) {
        console.warn(`Audit Firestore read warning for @${uname}:`, err);
      }

      // Resolve known password (either already in Admin's browser OR cryptographically recovered via SHA-256)
      let knownPwd = String(u.password || '').trim();
      if (!knownPwd && cloudSalt && cloudHash) {
        const localCandidates = Array.from(
          new Set([
            ...COMMON_LEGACY_PASSWORDS,
            uname ? `${uname}123` : '',
            uname ? `${uname}1234` : '',
            uname
          ].filter(Boolean))
        );
        for (const cand of localCandidates) {
          if (await verifyStaffPasswordHash(cand, cloudSalt, cloudHash)) {
            knownPwd = cand;
            recoveredPasswords[u.id] = cand;
            break;
          }
        }
      }

      if (knownPwd) {
        // Real end-to-end Auth simulation with known password
        const hashMatchesCloud =
          Boolean(cloudSalt && cloudHash) &&
          (await verifyStaffPasswordHash(knownPwd, cloudSalt, cloudHash));

        if (rateLimitedHit) {
          items.push({
            userId: u.id,
            username: u.username,
            name: u.name,
            status: 'RATE_LIMITED',
            detail:
              profileInCloud && cloudLinkedUid && memberActiveAndLinked && hashMatchesCloud
                ? 'Tertunda batas percobaan sementara Firebase Auth (struktur Cloud akun ini sebenarnya sudah aktif). Tunggu 1 menit lalu klik Tes & Perbaiki Login lagi.'
                : 'Tertunda batas percobaan sementara Firebase Auth. Tunggu 1 menit lalu klik Coba Sync atau Tes & Perbaiki Login lagi.',
            recoveredPassword: recoveredPasswords[u.id]
          });
          continue;
        }

        const authTest = await testAuthPasswordOnAliases(uname, knownPwd, cloudLinkedUid);

        if (authTest.rateLimited) {
          items.push({
            userId: u.id,
            username: u.username,
            name: u.name,
            status: 'RATE_LIMITED',
            detail:
              profileInCloud && cloudLinkedUid && memberActiveAndLinked && hashMatchesCloud
                ? 'Tertunda batas percobaan sementara Firebase Auth (struktur Cloud akun ini sebenarnya sudah aktif). Tunggu 1 menit lalu klik Tes & Perbaiki Login lagi.'
                : 'Tertunda batas percobaan sementara Firebase Auth. Tunggu 1 menit lalu klik Coba Sync atau Tes & Perbaiki Login lagi.',
            recoveredPassword: recoveredPasswords[u.id]
          });
          continue;
        }

        // Master Gate rules authorize via members/{uid} + workspaceId; wsMemberUids is synced separately if missing.
        const authMatchesMember = Boolean(
          authTest.ok &&
            authTest.uid &&
            cloudLinkedUid === authTest.uid &&
            memberActiveAndLinked &&
            profileInCloud &&
            hashMatchesCloud
        );

        if (authMatchesMember) {
          if (authTest.uid) {
            extraUids.push(authTest.uid);
            if (!inWsMemberUids) needsPropagation = true;
          }
          items.push({
            userId: u.id,
            username: u.username,
            name: u.name,
            status: 'VERIFIED_OK',
            detail: 'Simulasi login Cloud berhasil 100% (Auth, Member & Enkripsi cocok).',
            recoveredPassword: recoveredPasswords[u.id]
          });
          continue;
        }

        // AUTO-REPAIR! Password is known, so re-sync Auth + Firestore + members automatically!
        try {
          const repairRes = await syncStaffUserToCloud(
            { ...u, password: knownPwd },
            users,
            { skipPropagate: true }
          );
          if (repairRes?.synced && repairRes.linkedAuthUid) {
            extraUids.push(repairRes.linkedAuthUid);
            syncedMeta[u.id] = {
              passwordSalt: repairRes.passwordSalt,
              passwordHash: repairRes.passwordHash,
              linkedAuthUid: repairRes.linkedAuthUid
            };
            needsPropagation = true;
            // provisionStaffAuthAccount just verified/created this exact UID with knownPwd;
            // no redundant second Auth probe needed (saves half the Firebase Auth quota!).
            repairedCount++;
            items.push({
              userId: u.id,
              username: u.username,
              name: u.name,
              status: 'REPAIRED_OK',
              detail: 'Diperbaiki otomatis & siap login Cloud 100%!',
              recoveredPassword: recoveredPasswords[u.id]
            });
            continue;
          }
          const errText = repairRes?.authProvisionError || '';
          if (errText.includes('too-many-requests') || errText.includes('membatasi percobaan')) {
            rateLimitedHit = true;
            items.push({
              userId: u.id,
              username: u.username,
              name: u.name,
              status: 'RATE_LIMITED',
              detail: 'Batas percobaan sementara Firebase Auth tercapai. Tunggu 1 menit lalu klik Coba Sync atau Tes & Perbaiki Login lagi.',
              recoveredPassword: recoveredPasswords[u.id]
            });
            continue;
          }
          needsResetCount++;
          items.push({
            userId: u.id,
            username: u.username,
            name: u.name,
            status: 'DESYNCED_NEEDS_RESET',
            detail:
              errText ||
              'Gagal memperbarui akses login Cloud secara otomatis. Klik Perbaiki Password.'
          });
        } catch (repErr) {
          const msg = repErr instanceof Error ? repErr.message : 'Gagal memperbaiki akun.';
          const isRateLimit = msg.includes('too-many-requests');
          if (isRateLimit) rateLimitedHit = true;
          if (!isRateLimit) needsResetCount++;
          items.push({
            userId: u.id,
            username: u.username,
            name: u.name,
            status: isRateLimit ? 'RATE_LIMITED' : 'ERROR',
            detail: isRateLimit
              ? 'Batas percobaan sementara Firebase Auth tercapai. Tunggu 1 menit lalu coba ulang.'
              : msg
          });
        }
      } else {
        // Custom private password (not in Admin's browser & not a default seed password)
        if (!profileInCloud || !cloudLinkedUid || !memberActiveAndLinked || !cloudHash || !cloudSalt) {
          needsResetCount++;
          items.push({
            userId: u.id,
            username: u.username,
            name: u.name,
            status: 'DESYNCED_NEEDS_RESET',
            detail: 'Profil Cloud belum memiliki akses login aktif. Klik "Perbaiki Password" & ketik password akun ini sekali.'
          });
          continue;
        }

        // Single-shot desync detector: check if primary Auth email is still stuck on legacy 'pass123'
        // while Firestore passwordHash has a different custom password (catches @eva's exact desync!)
        let stuckOnLegacyPass: string | null = null;
        if (!rateLimitedHit) {
          try {
            const probeEmail = buildStaffAuthEmail(uname, 1);
            const probeRes = await signInWithEmailAndPassword(provAuth, probeEmail, 'pass123');
            if (probeRes.user.uid === cloudLinkedUid) {
              stuckOnLegacyPass = 'pass123';
            }
            await signOut(provAuth).catch(() => {});
          } catch (probeErr: unknown) {
            const probeCode = (probeErr as { code?: string })?.code || '';
            if (probeCode === 'auth/too-many-requests') {
              rateLimitedHit = true;
            }
          }
        }

        if (stuckOnLegacyPass) {
          needsResetCount++;
          items.push({
            userId: u.id,
            username: u.username,
            name: u.name,
            status: 'DESYNCED_NEEDS_RESET',
            detail: `Password Cloud masih terkunci di password lama ("${stuckOnLegacyPass}"), belum cocok dengan password barunya. Klik "Perbaiki Password" lalu masukkan password baru yang diinginkan.`
          });
          continue;
        }

        if (!inWsMemberUids) {
          extraUids.push(cloudLinkedUid);
          needsPropagation = true;
        }

        items.push({
          userId: u.id,
          username: u.username,
          name: u.name,
          status: 'PRIVATE_STRUCTURAL_OK',
          detail: 'Struktur Cloud & izin member aktif (menggunakan password privat terenkripsi).'
        });
      }
    }

    if (needsPropagation) {
      await propagateMemberEmailsToWorkspace(fbUser, users, extraUids);
    }
  } finally {
    await signOut(provAuth).catch(() => {});
  }

  return {
    items,
    repairedCount,
    needsResetCount,
    syncedMeta,
    recoveredPasswords
  };
}

export async function deleteStaffUserFromCloud(
  userId: string,
  remainingUsers: UserAccount[]
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser) return;

  const profileId = sanitizeFirestoreId(userId, 'usr');
  const profilePath = `workspaces/${WORKSPACE_ID}/staffProfiles/${profileId}`;
  const profileRef = doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId);
  const credRef = doc(db, 'workspaces', WORKSPACE_ID, 'staffProfiles', profileId, 'private', 'credentials');

  try {
    const existingProfile = await getDoc(profileRef);
    const linkedUid = existingProfile.exists() && existingProfile.data()?.linkedAuthUid
      ? String(existingProfile.data().linkedAuthUid)
      : undefined;

    const batch = writeBatch(db);
    batch.delete(credRef);
    batch.delete(profileRef);
    const isAdmin = await checkIsCloudAdmin(fbUser);
    if (isAdmin) {
      if (linkedUid && VALID_ID_REGEX.test(linkedUid) && linkedUid !== fbUser.uid) {
        batch.delete(doc(db, 'workspaces', WORKSPACE_ID, 'members', linkedUid));
        try {
          const adminRecRef = doc(db, 'admins', linkedUid);
          const adminRecSnap = await getDoc(adminRecRef);
          if (adminRecSnap.exists()) {
            batch.delete(adminRecRef);
          }
        } catch {
          // Ignore if no admin record exists
        }
      }
      batch.update(doc(db, 'workspaces', WORKSPACE_ID), {
        memberEmails: buildBoundedMemberEmails(remainingUsers, fbUser.emailVerified ? fbUser.email : null),
        memberUids: buildBoundedMemberUids(remainingUsers, [fbUser.uid]),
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

/**
 * Deletes ONLY Purchasing (PR, PO), Receiving (GRN), and Petty Cash (PETTY_CASH, BILLING_FILE)
 * documents in Firestore Cloud and resets transaction document sequence counters back to 0.
 * Strictly NEVER touches Master Data (ITEM, VENDOR, COA, COST_CENTER, DEPARTMENT, RECIPE),
 * Food Flash, or System Admin / User accounts (staffProfiles, members, admins).
 */
export async function wipeCloudTransactionsKeepMasterAndUsers(
  fbUser: FirebaseUser,
  memberEmailsInput: string[] | UserAccount[],
  extraMemberUids: string[] = []
): Promise<{ deletedCount: number; cleanPeriod: PettyCashSettlementPeriod; cleanedSequences: SequenceRegistry }> {
  const erpColPath = `workspaces/${WORKSPACE_ID}/erpDocuments`;
  const existingSnap = await getDocs(buildWorkspaceCollectionQuery(fbUser, 'erpDocuments'));

  const toDeleteRefs: ReturnType<typeof doc>[] = [];
  let existingSeqRegistry: SequenceRegistry = {};
  let existingSeqMeta: { exists: boolean } = { exists: false };

  existingSnap.forEach(d => {
    const data = d.data();
    const type = data.collectionType as ErpCollectionType;
    if (type && RESETTABLE_TX_COLLECTIONS.has(type)) {
      toDeleteRefs.push(d.ref);
    } else if (type === 'DOC_SEQUENCE' && data.payload && typeof data.payload === 'object') {
      existingSeqMeta = { exists: true };
      const reg = (data.payload as { registry?: SequenceRegistry }).registry;
      if (reg && typeof reg === 'object') {
        existingSeqRegistry = { ...existingSeqRegistry, ...reg };
      }
    }
  });

  // Delete transactional docs in safe batches (<= 180 ops per batch)
  const CHUNK_SIZE = 180;
  for (let i = 0; i < toDeleteRefs.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    toDeleteRefs.slice(i, i + CHUNK_SIZE).forEach(ref => batch.delete(ref));
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, erpColPath);
    }
  }

  // Resolve bounded memberEmails & memberUids
  let memberEmails: string[];
  let memberUids: string[];
  if (memberEmailsInput.length > 0 && typeof memberEmailsInput[0] === 'string') {
    const emailSet = new Set<string>([BOOTSTRAP_ADMIN_EMAIL]);
    if (fbUser.emailVerified && fbUser.email) emailSet.add(fbUser.email.trim().toLowerCase());
    (memberEmailsInput as string[]).forEach(em => {
      const clean = sanitizeEmail(em, '');
      if (clean) emailSet.add(clean);
    });
    memberEmails = Array.from(emailSet).slice(0, 50);
    const uidSet = new Set<string>([fbUser.uid, ...extraMemberUids].filter(id => VALID_ID_REGEX.test(id)));
    memberUids = Array.from(uidSet).slice(0, 50);
  } else {
    const userList = memberEmailsInput as UserAccount[];
    memberEmails = buildBoundedMemberEmails(userList, fbUser.emailVerified ? fbUser.email : null);
    memberUids = buildBoundedMemberUids(userList, [fbUser.uid, ...extraMemberUids]);
  }

  // Write one clean empty Petty Cash period so all devices converge to zero cleanly
  const cleanPeriod = createFreshEmptyPettyCashPeriod();
  const cleanPettyDocId = buildErpDocId('PETTY_CASH', cleanPeriod.id);
  const cleanPettyRef = doc(db, 'workspaces', WORKSPACE_ID, 'erpDocuments', cleanPettyDocId);
  await setDoc(cleanPettyRef, {
    id: cleanPettyDocId,
    workspaceId: WORKSPACE_ID,
    collectionType: 'PETTY_CASH',
    status: 'ACTIVE',
    ownerId: fbUser.uid,
    memberEmails,
    memberUids,
    payload: prepareErpPayloadForFirestore('PETTY_CASH', cleanPeriod as unknown as Record<string, unknown>),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  // Reset ONLY transaction document sequence counters in Cloud (keeping Master Data ITM/VND/COA/CC/RCP intact)
  const cleanedSequences = resetTransactionDocumentSequences(existingSeqRegistry);
  const seqDocId = buildErpDocId('DOC_SEQUENCE', 'registry_main');
  const seqRef = doc(db, 'workspaces', WORKSPACE_ID, 'erpDocuments', seqDocId);
  if (existingSeqMeta.exists) {
    await updateDoc(seqRef, {
      payload: prepareErpPayloadForFirestore('DOC_SEQUENCE', { registry: cleanedSequences }),
      status: 'ACTIVE',
      memberEmails,
      memberUids,
      updatedAt: serverTimestamp()
    });
  } else {
    await setDoc(seqRef, {
      id: seqDocId,
      workspaceId: WORKSPACE_ID,
      collectionType: 'DOC_SEQUENCE',
      status: 'ACTIVE',
      ownerId: fbUser.uid,
      memberEmails,
      memberUids,
      payload: prepareErpPayloadForFirestore('DOC_SEQUENCE', { registry: cleanedSequences }),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  }

  return { deletedCount: toDeleteRefs.length, cleanPeriod, cleanedSequences };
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
  if (!fbUser) return;

  const docId = buildErpDocId(collectionType, recordId);
  const docPath = `workspaces/${WORKSPACE_ID}/erpDocuments/${docId}`;
  const docRef = doc(db, 'workspaces', WORKSPACE_ID, 'erpDocuments', docId);
  const { memberEmails, memberUids } = await resolveCanonicalMemberLists(fbUser, allUsers);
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
        updateFields.memberUids = memberUids;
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
        memberUids,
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
  if (!fbUser) return;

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
): Promise<{ syncedUsers: number; syncedRecords: number; provisionedDirectCount: number; providerDisabled?: boolean }> {
  const memberEmails = buildBoundedMemberEmails(bundle.users, fbUser.emailVerified ? fbUser.email : null);
  const provisionedUids: string[] = [fbUser.uid];
  let provisionedDirectCount = 0;
  let providerDisabled = false;

  // 1. Sync all staff accounts atomically (profile + isolated private/credentials + direct Email/Password provisioning)
  for (const u of bundle.users) {
    const syncRes = await syncStaffUserToCloud(u, bundle.users, { skipPropagate: true });
    if (syncRes?.linkedAuthUid) {
      provisionedUids.push(syncRes.linkedAuthUid);
      provisionedDirectCount++;
    }
    if (syncRes?.providerDisabled) {
      providerDisabled = true;
    }
  }
  await propagateMemberEmailsToWorkspace(fbUser, bundle.users, provisionedUids);
  const memberUids = buildBoundedMemberUids(bundle.users, provisionedUids);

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
    ...(bundle.apEntries || []).map(a => ({ collectionType: 'AP_ENTRY' as const, id: a.id, payload: a as unknown as Record<string, unknown> })),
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
    const existingSnap = await getDocs(buildWorkspaceCollectionQuery(fbUser, 'erpDocuments'));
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
          memberUids,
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
          memberUids,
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

  return { syncedUsers: bundle.users.length, syncedRecords: pending.length, provisionedDirectCount, providerDisabled };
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
  const q = buildWorkspaceCollectionQuery(fbUser, 'staffProfiles');

  return onSnapshot(
    q,
    async snapshot => {
      if (snapshot.empty) return;
      const hydrated: UserAccount[] = await Promise.all(
        snapshot.docs.map(async profileDoc => {
          const p = profileDoc.data();
          // Harvest workspace memberEmails / memberUids / linkedAuthUid so non-admin creates stay visible to all users
          recordKnownWorkspaceMembers(
            p.memberEmails,
            [
              ...(Array.isArray(p.memberUids) ? p.memberUids : []),
              ...(p.status !== 'INACTIVE' && p.linkedAuthUid ? [String(p.linkedAuthUid)] : [])
            ],
            false
          );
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
  const q = buildWorkspaceCollectionQuery(fbUser, 'erpDocuments');

  return onSnapshot(
    q,
    snapshot => {
      const isFromCache = snapshot.metadata.fromCache;
      const hasPendingWrites = snapshot.metadata.hasPendingWrites;

      // Never wipe local state on an empty local-cache snapshot (prevents data disappearing during reconnects/initial load)
      if (snapshot.empty && isFromCache) return;
      if (snapshot.empty && hasPendingWrites) return;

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
        AP_ENTRY: [],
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

      const result: CloudErpSnapshot = {
        fromCache: isFromCache,
        hasPendingWrites
      };
      // Master Data collections: never clear locally if empty in a partial snapshot
      if (grouped.DEPARTMENT.length > 0) result.departments = grouped.DEPARTMENT as unknown as Department[];
      if (grouped.COST_CENTER.length > 0) result.costCenters = grouped.COST_CENTER as unknown as CostCenter[];
      if (grouped.COA.length > 0) result.coas = grouped.COA as unknown as ChartOfAccount[];
      if (grouped.VENDOR.length > 0) result.vendors = grouped.VENDOR as unknown as Vendor[];
      if (grouped.ITEM.length > 0) result.items = grouped.ITEM as unknown as MasterItem[];
      if (grouped.RECIPE.length > 0) result.recipes = grouped.RECIPE as unknown as RecipeCostRecord[];
      if (grouped.FOOD_FLASH.length > 0) result.foodFlash = grouped.FOOD_FLASH as unknown as FoodFlashRecord[];
      if (grouped.AUDIT_LOG.length > 0) result.auditLogs = grouped.AUDIT_LOG as unknown as AuditLog[];

      // Transactional collections (Purchasing, Receiving, Petty Cash, AP Entries):
      // ONLY emit empty arrays when confirmed directly by the Firestore server (!fromCache && !hasPendingWrites).
      // During partial local-cache / optimistic-write snapshots, never emit [] so data NEVER flickers or vanishes!
      const isAuthoritativeServerSnapshot = !isFromCache && !hasPendingWrites;
      if (grouped.PR.length > 0 || isAuthoritativeServerSnapshot) {
        result.prs = grouped.PR as unknown as PurchaseRequisition[];
      }
      if (grouped.PO.length > 0 || isAuthoritativeServerSnapshot) {
        result.pos = grouped.PO as unknown as PurchaseOrder[];
      }
      if (grouped.GRN.length > 0 || isAuthoritativeServerSnapshot) {
        result.grns = grouped.GRN as unknown as GoodsReceipt[];
      }
      if (grouped.BILLING_FILE.length > 0 || isAuthoritativeServerSnapshot) {
        result.billingFiles = grouped.BILLING_FILE as unknown as PettyCashBillingFile[];
      }
      if (grouped.AP_ENTRY.length > 0 || isAuthoritativeServerSnapshot) {
        result.apEntries = grouped.AP_ENTRY as unknown as ApAgingEntry[];
      }
      if (grouped.PETTY_CASH.length > 0) {
        result.pettyCashPeriods = grouped.PETTY_CASH as unknown as PettyCashSettlementPeriod[];
      } else if (isAuthoritativeServerSnapshot) {
        result.pettyCashPeriods = [createFreshEmptyPettyCashPeriod()];
      }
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
