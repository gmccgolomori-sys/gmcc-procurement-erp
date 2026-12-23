import React, { useState, useEffect, useRef } from 'react';
import { 
  UserAccount, 
  Department,
  CostCenter, 
  ChartOfAccount,
  Vendor, 
  MasterItem, 
  PurchaseRequisition, 
  PurchaseOrder, 
  GoodsReceipt, 
  FoodFlashRecord,
  AuditLog,
  GitHubSyncConfig,
  RecipeCostRecord,
  PettyCashSettlementPeriod,
  PettyCashBillingFile,
  ApAgingEntry,
  hasRestrictedModuleAccess,
  hasItAdminAccess
} from './types/procurement';
import { 
  getStoredUsers, 
  saveStoredUsers, 
  getStoredDepartments, 
  saveStoredDepartments, 
  getStoredCostCenters, 
  saveStoredCostCenters, 
  getStoredCOAs, 
  saveStoredCOAs, 
  getStoredVendors, 
  saveStoredVendors, 
  getStoredItems, 
  saveStoredItems, 
  getStoredPRs, 
  saveStoredPRs, 
  getStoredPOs, 
  saveStoredPOs, 
  getStoredGRNs, 
  saveStoredGRNs, 
  getStoredFoodFlash, 
  saveStoredFoodFlash, 
  getStoredRecipes, 
  saveStoredRecipes, 
  getStoredPettyCashPeriods, 
  saveStoredPettyCashPeriods, 
  getStoredBillingFiles,
  saveStoredBillingFiles,
  getStoredApEntries,
  saveStoredApEntries,
  getStoredAuditLogs, 
  saveStoredAuditLogs, 
  getStoredGitHubConfig, 
  saveStoredGitHubConfig, 
  getStoredAuthUser, 
  saveStoredAuthUser, 
  resetUsersToDefault,
  resetPurchasingReceivingAndPettyCashLocal,
  markUserDeleted,
  isUserDeleted,
  normalizeUserAccount,
  STORAGE_KEYS
} from './utils/procurementStorage';
import {
  ensureUniqueDocumentNumber,
  recordUsedDocumentNumber,
  getSequenceRegistrySnapshot,
  mergeSequenceRegistry,
  replaceSequenceRegistry
} from './utils/documentNumbering';
import { syncMasterItemPricesFromGrn } from './utils/grnPriceSync';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  COMMON_LEGACY_PASSWORDS,
  StaffLoginAuditItem,
  deleteErpRecordFromCloud,
  deleteStaffUserFromCloud,
  ensureCloudWorkspaceReady,
  pushFullLocalBundleToCloud,
  signInCloudWithGoogle,
  signInDirectWithCredentials,
  signOutCloud,
  subscribeCloudAuth,
  subscribeCloudErpDocuments,
  subscribeCloudStaffUsers,
  syncAllStaffUsersToCloud,
  syncErpRecordToCloud,
  syncSequenceRegistryToCloud,
  syncStaffUserToCloud,
  verifyAndRepairAllStaffLogins,
  verifyStaffPasswordHash,
  wipeCloudTransactionsKeepMasterAndUsers
} from './services/firestoreSync';
import { INITIAL_USERS } from './data/procurementMock';
import { Navbar } from './components/Navbar';
import { Sidebar, ActiveTab } from './components/Sidebar';
import { LoginScreen } from './components/LoginScreen';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { DashboardOverview } from './modules/DashboardOverview';
import { RequisitionCreateView } from './modules/RequisitionCreateView';
import { RequisitionsListView } from './modules/RequisitionsListView';
import { ApprovalCenterView } from './modules/ApprovalCenterView';
import { PurchaseOrdersView } from './modules/PurchaseOrdersView';
import { GoodsReceivingView } from './modules/GoodsReceivingView';
import { DailyFoodFlashView } from './modules/DailyFoodFlashView';
import { RecipeCostCenterView } from './modules/RecipeCostCenterView';
import { PettyCashSettlementView } from './modules/PettyCashSettlementView';
import { PettyCashBillingView } from './modules/PettyCashBillingView';
import { PettyCashReconciliationView } from './modules/PettyCashReconciliationView';
import { ApAgingView } from './modules/ApAgingView';
import { SpendingAnalyticsView } from './modules/SpendingAnalyticsView';
import { GoogleSheetsSyncView } from './modules/GoogleSheetsSyncView';
import { MasterDataView } from './modules/MasterDataView';
import { AdminView } from './modules/AdminView';
import { TrainingManualView } from './modules/TrainingManualView';
import { GitHubRightDrawer } from './components/GitHubRightDrawer';
import { 
  LayoutDashboard, 
  FileText, 
  ShieldCheck, 
  Package, 
  Utensils, 
  Github,
  LogOut,
  Receipt,
  Scale,
  ShieldAlert,
  PlusCircle,
  Menu
} from 'lucide-react';

export default function App() {
  // Main Data States
  const [users, setUsers] = useState<UserAccount[]>(() => getStoredUsers());
  const [departments, setDepartments] = useState<Department[]>(() => getStoredDepartments());
  const [costCenters, setCostCenters] = useState<CostCenter[]>(() => getStoredCostCenters());
  const [coas, setCoas] = useState<ChartOfAccount[]>(() => getStoredCOAs());
  const [vendors, setVendors] = useState<Vendor[]>(() => getStoredVendors());
  const [items, setItems] = useState<MasterItem[]>(() => getStoredItems());
  const [prs, setPrs] = useState<PurchaseRequisition[]>(() => getStoredPRs());
  const [pos, setPos] = useState<PurchaseOrder[]>(() => getStoredPOs());
  const [grns, setGrns] = useState<GoodsReceipt[]>(() => getStoredGRNs());
  const [foodFlash, setFoodFlash] = useState<FoodFlashRecord[]>(() => getStoredFoodFlash());
  const [recipes, setRecipes] = useState<RecipeCostRecord[]>(() => getStoredRecipes());
  const [pettyCashPeriods, setPettyCashPeriods] = useState<PettyCashSettlementPeriod[]>(() => getStoredPettyCashPeriods());
  const [billingFiles, setBillingFiles] = useState<PettyCashBillingFile[]>(() => getStoredBillingFiles());
  const [apEntries, setApEntries] = useState<ApAgingEntry[]>(() => getStoredApEntries());
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() => getStoredAuditLogs());
  const [githubConfig, setGithubConfig] = useState<GitHubSyncConfig>(() => getStoredGitHubConfig());

  const isEmbeddedStudioPreview = (): boolean => {
    if (typeof window === 'undefined') return false;
    const host = (window.location.hostname || '').toLowerCase();
    if (host.includes('github.io')) return false;
    try {
      return window.self !== window.top && (host.includes('run.app') || host === 'localhost' || host === '127.0.0.1');
    } catch {
      return host.includes('run.app') || host === 'localhost' || host === '127.0.0.1';
    }
  };

  // Current User: fallback to Admin only in AI Studio right-hand preview; web requires explicit login
  const [currentUser, setCurrentUser] = useState<UserAccount>(() => {
    const saved = getStoredAuthUser();
    const matched = saved ? users.find(u => u.id === saved.id && u.status !== 'INACTIVE') : undefined;
    if (matched) return matched;
    const defaultUser = users.find(u => u.username === 'admin') || users[0] || getStoredUsers()[0];
    if (isEmbeddedStudioPreview()) {
      saveStoredAuthUser(defaultUser);
    }
    return defaultUser;
  });

  // Right-hand AI Studio preview enters directly (unless user clicked Log Out); Web always requires login first
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage.getItem('gmcc_erp_logged_out') === 'true') {
        return false;
      }
      if (isEmbeddedStudioPreview()) {
        return true;
      }
      const saved = getStoredAuthUser();
      return Boolean(saved && users.some(u => u.id === saved.id && u.status !== 'INACTIVE'));
    } catch {
      return false;
    }
  });

  // Cross-tab synchronization for user accounts so newly added/edited users work immediately in other tabs
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === STORAGE_KEYS.USERS) {
        const freshUsers = getStoredUsers();
        setUsers(freshUsers);
      }
    };
    window.addEventListener('storage', handleStorageSync);
    return () => window.removeEventListener('storage', handleStorageSync);
  }, []);

  // =========================================================================
  // Firebase Firestore Real-Time Cloud Sync State & Listeners
  // =========================================================================
  const [cloudUser, setCloudUser] = useState<FirebaseUser | null>(null);
  const [cloudConnected, setCloudConnected] = useState(false);
  const [isCloudAdmin, setIsCloudAdmin] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudStatusMessage, setCloudStatusMessage] = useState<string | null>(null);
  const [staffLoginAuditMap, setStaffLoginAuditMap] = useState<Record<string, StaffLoginAuditItem>>({});
  const [isVerifyingLogins, setIsVerifyingLogins] = useState(false);

  // Track recent local writes per document key so an in-flight Firestore onSnapshot
  // from a sibling write (e.g. DOC_SEQUENCE) NEVER reverts freshly saved local data!
  const recentLocalWriteRef = useRef<Map<string, number>>(new Map());
  const markLocalWrite = (key: string) => {
    recentLocalWriteRef.current.set(key, Date.now());
  };
  const isRecentlyWrittenLocally = (key: string, windowMs = 15000): boolean => {
    const ts = recentLocalWriteRef.current.get(key);
    return typeof ts === 'number' && Date.now() - ts < windowMs;
  };

  // Authoritative Cloud Master Data reconciliation:
  // - Cloud Firestore is the single source of truth so edits & deletions (e.g. COA updates)
  //   propagate immediately to every computer even after cache clear.
  // - In-flight local writes (last 20s for updates, 60s for newly added docs) and recent local
  //   deletions (last 60s) are preserved so UI never flickers while Firestore commits.
  // - Partial / fromCache snapshots NEVER delete existing local items (prevents data disappearing & reappearing).
  const mergeMasterDataById = <T extends { id: string }>(
    localList: T[],
    cloudList: T[],
    writeKeyPrefix: string,
    deleteKeyPrefix: string,
    isFromCache = false
  ): T[] => {
    const localMap = new Map<string, T>(localList.map(item => [item.id, item]));
    const cloudMap = new Map<string, T>(cloudList.map(item => [item.id, item]));
    const merged: T[] = [];

    cloudList.forEach(cloudItem => {
      if (isRecentlyWrittenLocally(`${deleteKeyPrefix}:${cloudItem.id}`, 60000)) {
        return;
      }
      const localItem = localMap.get(cloudItem.id);
      if (localItem && isRecentlyWrittenLocally(`${writeKeyPrefix}:${cloudItem.id}`, 20000)) {
        merged.push(localItem);
      } else {
        merged.push(cloudItem);
      }
    });

    localList.forEach(localItem => {
      if (
        !cloudMap.has(localItem.id) &&
        !isRecentlyWrittenLocally(`${deleteKeyPrefix}:${localItem.id}`, 60000) &&
        (isFromCache || isRecentlyWrittenLocally(`${writeKeyPrefix}:${localItem.id}`, 60000))
      ) {
        merged.push(localItem);
      }
    });

    return merged;
  };

  // Smart merge for Petty Cash Settlement periods: never overwrite freshly pulled items
  // with an older/empty cloud snapshot while a save is in-flight or from partial local cache!
  const mergePettyCashPeriodsSafe = (
    localList: PettyCashSettlementPeriod[],
    cloudList: PettyCashSettlementPeriod[],
    isFromCache = false
  ): PettyCashSettlementPeriod[] => {
    const localMap = new Map<string, PettyCashSettlementPeriod>(localList.map(p => [p.id, p]));
    const cloudMap = new Map<string, PettyCashSettlementPeriod>(cloudList.map(p => [p.id, p]));
    const allIds = new Set<string>([...localMap.keys(), ...cloudMap.keys()]);
    const merged: PettyCashSettlementPeriod[] = [];

    allIds.forEach(id => {
      const loc = localMap.get(id);
      const cld = cloudMap.get(id);
      if (loc && !cld) {
        // Keep locally created period while Cloud write is in-flight OR during partial local-cache snapshot
        if (
          !isRecentlyWrittenLocally(`PETTY_CASH_DEL:${id}`, 60000) &&
          (isFromCache || isRecentlyWrittenLocally(`PETTY_CASH:${id}`, 60000))
        ) {
          merged.push(loc);
        }
        return;
      }
      if (!loc && cld) {
        if (!isRecentlyWrittenLocally(`PETTY_CASH_DEL:${id}`, 60000)) {
          merged.push(cld);
        }
        return;
      }
      if (loc && cld) {
        if (isRecentlyWrittenLocally(`PETTY_CASH:${id}`, 20000)) {
          merged.push(loc);
          return;
        }
        const locTime = loc.updatedAt ? Date.parse(loc.updatedAt) : 0;
        const cldTime = cld.updatedAt ? Date.parse(cld.updatedAt) : 0;
        if (locTime > cldTime) {
          merged.push(loc);
        } else if (cldTime > locTime) {
          merged.push(cld);
        } else {
          // Tie-breaker: preserve whichever has more items (prevents empty snapshot clobbering pulled items)
          const locCount = Array.isArray(loc.items) ? loc.items.length : 0;
          const cldCount = Array.isArray(cld.items) ? cld.items.length : 0;
          merged.push(locCount >= cldCount ? loc : cld);
        }
      }
    });

    return merged.length > 0 ? merged : localList;
  };

  const buildLocalBundle = () => ({
    users: getStoredUsers(),
    departments: getStoredDepartments(),
    costCenters: getStoredCostCenters(),
    coas: getStoredCOAs(),
    vendors: getStoredVendors(),
    items: getStoredItems(),
    prs: getStoredPRs(),
    pos: getStoredPOs(),
    grns: getStoredGRNs(),
    foodFlash: getStoredFoodFlash(),
    recipes: getStoredRecipes(),
    pettyCashPeriods: getStoredPettyCashPeriods(),
    billingFiles: getStoredBillingFiles(),
    apEntries: getStoredApEntries(),
    auditLogs: getStoredAuditLogs(),
    docSequences: getSequenceRegistrySnapshot()
  });

  useEffect(() => {
    let unsubStaff: (() => void) | null = null;
    let unsubErp: (() => void) | null = null;
    let cancelled = false;
    let authRunId = 0;

    const cleanupListeners = () => {
      if (unsubStaff) {
        unsubStaff();
        unsubStaff = null;
      }
      if (unsubErp) {
        unsubErp();
        unsubErp = null;
      }
    };

    const unsubAuth = subscribeCloudAuth(async fbUser => {
      const runId = ++authRunId;
      cleanupListeners();
      setCloudUser(fbUser);

      if (!fbUser) {
        setCloudConnected(false);
        setIsCloudAdmin(false);
        return;
      }

      setCloudSyncing(true);
      setCloudStatusMessage(null);
      try {
        const prep = await ensureCloudWorkspaceReady(fbUser, buildLocalBundle());
        if (cancelled || runId !== authRunId) return;

        if (!prep.ready) {
          setCloudConnected(false);
          setIsCloudAdmin(false);
          setCloudStatusMessage(prep.message || 'Akun Google ini belum terdaftar di workspace GMCC.');
          return;
        }

        setCloudConnected(true);
        setIsCloudAdmin(Boolean(prep.isAdmin));
        if (prep.transactionsResetToZero) {
          const cleanPeriod = resetPurchasingReceivingAndPettyCashLocal();
          setPrs([]);
          setPos([]);
          setGrns([]);
          setPettyCashPeriods([cleanPeriod]);
          setBillingFiles([]);
          setCloudStatusMessage(
            `Reset selesai: seluruh data Pembelian (PR/PO), Penerimaan (GRN), dan Petty Cash dimulai dari nol (${prep.deletedTransactionsCount || 0} dokumen Cloud dibersihkan). Master Data & User Admin tetap utuh 100%.`
          );
        } else if (prep.seededInitialData) {
          setCloudStatusMessage('Data awal & seluruh akun lokal berhasil diunggah ke Database Cloud Firestore.');
        } else if (prep.syncedLocalUsersCount && prep.syncedLocalUsersCount > 0) {
          setCloudStatusMessage(
            `${prep.syncedLocalUsersCount} akun lokal baru otomatis diunggah ke Database Cloud dan siap digunakan di komputer lain.`
          );
        }

        unsubStaff = subscribeCloudStaffUsers(
          fbUser,
          cloudUsers => {
            if (cancelled || cloudUsers.length === 0) return;
            setUsers(prev => {
              const prevById = new Map<string, UserAccount>(prev.map(u => [u.id, u]));
              const cloudIds = new Set<string>();
              const activeCloudUsers = cloudUsers.filter(
                cu => !isRecentlyWrittenLocally(`USER_DEL:${cu.id}`, 60000)
              );
              const merged = activeCloudUsers.map(cu => {
                cloudIds.add(cu.id);
                const localMatch = prevById.get(cu.id);
                // If this user was just created/edited locally within 15s, keep local state until write settles
                if (localMatch && isRecentlyWrittenLocally(`USER:${cu.id}`, 15000)) {
                  return localMatch;
                }
                // CRITICAL: Never let a stale INITIAL_USERS seed password (passwordHash === undefined)
                // overwrite or masquerade as a real Cloud password hash! Only keep localMatch.password
                // when its passwordHash matches Cloud's passwordHash (or Cloud has no hash yet).
                const localHashMatchesCloud = Boolean(
                  localMatch?.passwordHash &&
                  cu.passwordHash &&
                  localMatch.passwordHash === cu.passwordHash
                );
                const preservedPassword = cu.password
                  ? cu.password
                  : cu.passwordHash
                  ? (localHashMatchesCloud ? (localMatch?.password || '') : '')
                  : (localMatch?.password || '');
                return normalizeUserAccount({
                  ...localMatch,
                  ...cu,
                  password: preservedPassword,
                  passwordHash: cu.passwordHash || localMatch?.passwordHash,
                  passwordSalt: cu.passwordSalt || localMatch?.passwordSalt
                });
              });

              // Keep any local-only unsynced account (no passwordHash yet, not deleted) or in-flight write
              // so accounts created while non-admin (e.g. @yoris, @kristo) are NEVER wiped before Admin syncs them!
              const cloudUsernames = new Set(merged.map(m => m.username.trim().toLowerCase()));
              prev.forEach(localUser => {
                const isDeleted =
                  isUserDeleted(localUser.id) ||
                  isRecentlyWrittenLocally(`USER_DEL:${localUser.id}`, 60000);
                const isUnsyncedLocalOnly = !localUser.passwordHash;
                if (
                  !cloudIds.has(localUser.id) &&
                  !cloudUsernames.has(localUser.username.trim().toLowerCase()) &&
                  !isDeleted &&
                  (isUnsyncedLocalOnly || isRecentlyWrittenLocally(`USER:${localUser.id}`, 30000))
                ) {
                  merged.push(localUser);
                }
              });

              saveStoredUsers(merged);

              // If any account's local password was previously cleared by earlier Cloud sync,
              // verify cryptographically against known seed/standard passwords locally (read-only, never mutates Firestore)
              const candidatesToHydrate = merged.filter(
                u => !u.password && Boolean(u.passwordHash && u.passwordSalt)
              );
              if (candidatesToHydrate.length > 0) {
                void Promise.all(
                  candidatesToHydrate.map(async u => {
                    if (!u.passwordSalt || !u.passwordHash) return null;
                    const uname = u.username.trim().toLowerCase();
                    const capUname = uname ? uname.charAt(0).toUpperCase() + uname.slice(1) : '';
                    const seed = INITIAL_USERS.find(
                      s => s.id === u.id || s.username.trim().toLowerCase() === uname
                    );
                    const candidates = Array.from(
                      new Set(
                        [
                          seed?.password,
                          ...COMMON_LEGACY_PASSWORDS,
                          uname ? `${uname}123` : '',
                          uname ? `${uname}1234` : '',
                          capUname ? `${capUname}123` : '',
                          capUname ? `${capUname}1234` : '',
                          uname
                        ].filter((p): p is string => Boolean(p && p.trim().length > 0))
                      )
                    );
                    for (const cand of candidates) {
                      const ok = await verifyStaffPasswordHash(cand, u.passwordSalt, u.passwordHash);
                      if (ok) return { id: u.id, password: cand };
                    }
                    return null;
                  })
                ).then(results => {
                  if (cancelled) return;
                  const recovered = new Map<string, string>();
                  results.forEach(r => {
                    if (r) recovered.set(r.id, r.password);
                  });
                  if (recovered.size === 0) return;
                  setUsers(curr => {
                    let changed = false;
                    const next = curr.map(item => {
                      const pwd = recovered.get(item.id);
                      if (pwd && !item.password) {
                        changed = true;
                        return normalizeUserAccount({ ...item, password: pwd });
                      }
                      return item;
                    });
                    if (changed) saveStoredUsers(next);
                    return changed ? next : curr;
                  });
                });
              }

              return merged;
            });
          },
          err => {
            console.error('Cloud staff listener error:', err);
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.includes('Quota exceeded')) {
              setCloudStatusMessage('Kuota harian Firestore tercapai dan akan direset besok.');
            }
          }
        );

        unsubErp = subscribeCloudErpDocuments(
          fbUser,
          snap => {
            if (cancelled) return;
            const isCachedSnap = Boolean(snap.fromCache || snap.hasPendingWrites);
            if (snap.departments) {
              setDepartments(prev => {
                const merged = mergeMasterDataById(prev, snap.departments!, 'DEPT', 'DEPT_DEL', isCachedSnap);
                saveStoredDepartments(merged);
                return merged;
              });
            }
            if (snap.costCenters) {
              setCostCenters(prev => {
                const merged = mergeMasterDataById(prev, snap.costCenters!, 'CC', 'CC_DEL', isCachedSnap);
                saveStoredCostCenters(merged);
                return merged;
              });
            }
            if (snap.coas) {
              setCoas(prev => {
                const merged = mergeMasterDataById(prev, snap.coas!, 'COA', 'COA_DEL', isCachedSnap);
                saveStoredCOAs(merged);
                return merged;
              });
            }
            if (snap.vendors) {
              setVendors(prev => {
                const merged = mergeMasterDataById(prev, snap.vendors!, 'VENDOR', 'VENDOR_DEL', isCachedSnap);
                saveStoredVendors(merged);
                return merged;
              });
            }
            if (snap.items) {
              setItems(prev => {
                const merged = mergeMasterDataById(prev, snap.items!, 'ITEM', 'ITEM_DEL', isCachedSnap);
                saveStoredItems(merged);
                return merged;
              });
            }
            if (snap.prs) {
              setPrs(prev => {
                const merged = mergeMasterDataById(prev, snap.prs!, 'PR', 'PR_DEL', isCachedSnap);
                saveStoredPRs(merged);
                return merged;
              });
            }
            if (snap.pos) {
              setPos(prev => {
                const merged = mergeMasterDataById(prev, snap.pos!, 'PO', 'PO_DEL', isCachedSnap);
                saveStoredPOs(merged);
                return merged;
              });
            }
            if (snap.grns) {
              setGrns(prev => {
                const merged = mergeMasterDataById(prev, snap.grns!, 'GRN', 'GRN_DEL', isCachedSnap);
                saveStoredGRNs(merged);
                return merged;
              });
            }
            if (snap.foodFlash) {
              setFoodFlash(prev => {
                const merged = mergeMasterDataById(prev, snap.foodFlash!, 'FOOD_FLASH', 'FOOD_FLASH_DEL', isCachedSnap);
                saveStoredFoodFlash(merged);
                return merged;
              });
            }
            if (snap.recipes) {
              setRecipes(prev => {
                const merged = mergeMasterDataById(prev, snap.recipes!, 'RECIPE', 'RECIPE_DEL', isCachedSnap);
                saveStoredRecipes(merged);
                return merged;
              });
            }
            if (snap.pettyCashPeriods) {
              setPettyCashPeriods(prev => {
                const merged = mergePettyCashPeriodsSafe(prev, snap.pettyCashPeriods!, isCachedSnap);
                saveStoredPettyCashPeriods(merged);
                return merged;
              });
            }
            if (snap.billingFiles) {
              setBillingFiles(prev => {
                const localMap = new Map(prev.map(b => [b.id, b]));
                const cloudMap = new Map(snap.billingFiles!.map(b => [b.id, b]));
                const ids = new Set([...localMap.keys(), ...cloudMap.keys()]);
                const merged: PettyCashBillingFile[] = [];
                ids.forEach(id => {
                  const loc = localMap.get(id);
                  const cld = cloudMap.get(id);
                  if (loc && isRecentlyWrittenLocally(`BILLING_FILE:${id}`, 20000)) {
                    merged.push(loc);
                  } else if (cld && !isRecentlyWrittenLocally(`BILLING_FILE_DEL:${id}`, 60000)) {
                    merged.push(cld);
                  } else if (
                    loc &&
                    !cld &&
                    !isRecentlyWrittenLocally(`BILLING_FILE_DEL:${id}`, 60000) &&
                    (isCachedSnap || isRecentlyWrittenLocally(`BILLING_FILE:${id}`, 60000))
                  ) {
                    merged.push(loc);
                  }
                });
                saveStoredBillingFiles(merged);
                return merged;
              });
            }
            if (snap.apEntries) {
              setApEntries(prev => {
                const localMap = new Map(prev.map(a => [a.id, a]));
                const cloudMap = new Map(snap.apEntries!.map(a => [a.id, a]));
                const ids = new Set([...localMap.keys(), ...cloudMap.keys()]);
                const merged: ApAgingEntry[] = [];
                ids.forEach(id => {
                  const loc = localMap.get(id);
                  const cld = cloudMap.get(id);
                  if (loc && isRecentlyWrittenLocally(`AP_ENTRY:${id}`, 20000)) {
                    merged.push(loc);
                  } else if (cld && !isRecentlyWrittenLocally(`AP_ENTRY_DEL:${id}`, 60000)) {
                    merged.push(cld);
                  } else if (
                    loc &&
                    !cld &&
                    !isRecentlyWrittenLocally(`AP_ENTRY_DEL:${id}`, 60000) &&
                    (isCachedSnap || isRecentlyWrittenLocally(`AP_ENTRY:${id}`, 60000))
                  ) {
                    merged.push(loc);
                  }
                });
                saveStoredApEntries(merged);
                return merged;
              });
            }
            if (snap.auditLogs) {
              setAuditLogs(snap.auditLogs);
              saveStoredAuditLogs(snap.auditLogs);
            }
            if (snap.docSequences) {
              const hasCloudTxScopes = Object.keys(snap.docSequences).some(
                k =>
                  k.startsWith('PR:') ||
                  k.startsWith('PO:') ||
                  k.startsWith('GRN:') ||
                  k.startsWith('BILLING:') ||
                  k.startsWith('NOTA:') ||
                  k.startsWith('JV:')
              );
              if (!hasCloudTxScopes) {
                replaceSequenceRegistry(snap.docSequences);
              } else {
                mergeSequenceRegistry(snap.docSequences);
              }
            }
          },
          err => {
            console.error('Cloud ERP listener error:', err);
            const msg = err instanceof Error ? err.message : String(err);
            if (msg.includes('Quota exceeded')) {
              setCloudStatusMessage('Kuota harian Database Cloud tercapai. Data tetap aman tersimpan lokal dan akan sinkron kembali besok.');
            } else if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
              setCloudStatusMessage('Akses pembacaan Database Cloud ditolak untuk sesi ini. Silakan Logout lalu Login kembali.');
            }
          }
        );
      } catch (err) {
        if (cancelled || runId !== authRunId) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('Quota exceeded')) {
          setCloudStatusMessage('Kuota harian Firestore tercapai dan akan direset besok.');
        } else {
          setCloudStatusMessage('Gagal menghubungkan Database Cloud. Data tetap aman tersimpan lokal.');
        }
        setCloudConnected(false);
      } finally {
        if (!cancelled && runId === authRunId) setCloudSyncing(false);
      }
    });

    return () => {
      cancelled = true;
      cleanupListeners();
      unsubAuth();
    };
  }, []);

  const handleConnectCloudGoogle = async () => {
    setCloudSyncing(true);
    setCloudStatusMessage(null);
    try {
      await signInCloudWithGoogle();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (code === 'auth/unauthorized-domain' || rawMsg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'domain ini';
        setCloudStatusMessage(
          `Domain "${host}" belum didaftarkan di Firebase Console -> Authentication -> Settings -> Authorized domains (Project: gen-lang-client-0216397388). Tambahkan "${host}" sekali saja di Firebase Console atau buka aplikasi melalui URL AI Studio agar Login Cloud aktif di komputer lain.`
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setCloudStatusMessage('Login Google dibatalkan.');
      } else {
        setCloudStatusMessage(`Gagal menghubungkan Google Cloud: ${rawMsg}`);
      }
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleSignOutCloud = async () => {
    try {
      await signOutCloud();
      setCloudConnected(false);
      setIsCloudAdmin(false);
      setCloudUser(null);
      setCloudStatusMessage(null);
    } catch (err) {
      console.error('Cloud sign out error:', err);
    }
  };

  const applySyncedStaffMetaLocally = (
    syncedMeta: Record<string, { passwordSalt?: string; passwordHash?: string; linkedAuthUid?: string }>
  ) => {
    setUsers(prev => {
      let changed = false;
      const next = prev.map(u => {
        const meta = syncedMeta[u.id];
        if (!meta) return u;
        if (meta.passwordHash || meta.passwordSalt || meta.linkedAuthUid) {
          changed = true;
          return normalizeUserAccount({
            ...u,
            passwordSalt: meta.passwordSalt || u.passwordSalt,
            passwordHash: meta.passwordHash || u.passwordHash,
            linkedAuthUid: meta.linkedAuthUid || u.linkedAuthUid
          });
        }
        return u;
      });
      if (changed) saveStoredUsers(next);
      return changed ? next : prev;
    });
  };

  const handlePushLocalToCloud = async () => {
    if (!cloudUser || !isCloudAdmin) {
      await handleConnectCloudGoogle();
      return;
    }
    setCloudSyncing(true);
    setCloudStatusMessage(null);
    try {
      const res = await syncAllStaffUsersToCloud(cloudUser, users);
      if (res.skippedNonAdmin) {
        setIsCloudAdmin(false);
        setCloudStatusMessage(
          'Sesi Cloud saat ini belum memiliki hak Admin Cloud. Klik "Hubungkan Admin Cloud (Google)" atau login menggunakan @admin agar seluruh akun Lokal dapat disinkronkan ke Cloud.'
        );
        return;
      }
      applySyncedStaffMetaLocally(res.syncedMeta);
      if (res.providerDisabled) {
        setCloudStatusMessage(
          `Sinkronisasi ${res.syncedUsers} akun selesai, tetapi metode "Email/Password" belum diaktifkan di Firebase Console -> Authentication -> Sign-in method (aktifkan sekali saja agar staf bisa langsung login tanpa Gmail).`
        );
      } else if (res.failedUsers.length > 0) {
        setCloudStatusMessage(
          `Sinkronisasi ${res.syncedUsers} akun berhasil (${res.provisionedDirectCount} siap login langsung Cloud), namun gagal untuk: ${res.failedUsers.join(', ')}.`
        );
      } else {
        setCloudStatusMessage(
          `Seluruh ${res.syncedUsers} akun staf berhasil disinkronkan ke Cloud (${res.provisionedDirectCount} aktif login langsung lintas komputer). Seluruh data ERP tetap utuh 100%.`
        );
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      setCloudStatusMessage(`Gagal sinkronisasi akun ke Cloud: ${rawMsg}`);
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleSyncSingleUserToCloud = async (targetUser: UserAccount) => {
    if (!cloudUser || !isCloudAdmin) {
      await handleConnectCloudGoogle();
      return;
    }
    setCloudSyncing(true);
    setCloudStatusMessage(null);
    try {
      const res = await syncStaffUserToCloud(targetUser, users);
      if (res?.skippedNonAdmin) {
        setIsCloudAdmin(false);
        setCloudStatusMessage(
          `Sesi saat ini belum memiliki hak Admin Cloud untuk menyinkronkan @${targetUser.username}. Klik "Hubungkan Admin Cloud (Google)" atau login dengan @admin.`
        );
        return;
      }
      if (res?.authProvisionError) {
        setCloudStatusMessage(`Gagal mengaktifkan login Cloud @${targetUser.username}: ${res.authProvisionError}`);
        return;
      }
      if (res?.synced) {
        applySyncedStaffMetaLocally({
          [targetUser.id]: {
            passwordSalt: res.passwordSalt,
            passwordHash: res.passwordHash,
            linkedAuthUid: res.linkedAuthUid
          }
        });
        setStaffLoginAuditMap(prev => {
          const next = { ...prev };
          delete next[targetUser.id];
          return next;
        });
        setCloudStatusMessage(
          res.providerDisabled
            ? `Akun @${targetUser.username} tersimpan di Cloud, namun aktifkan Email/Password di Firebase Console.`
            : `Akun "${targetUser.name}" (@${targetUser.username}) berhasil disinkronkan ke Cloud & siap login langsung di komputer lain!`
        );
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      setCloudStatusMessage(`Gagal sinkronisasi @${targetUser.username} ke Cloud: ${rawMsg}`);
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleVerifyAndRepairAllLogins = async () => {
    if (!cloudUser || !isCloudAdmin) {
      await handleConnectCloudGoogle();
      return;
    }
    setIsVerifyingLogins(true);
    setCloudStatusMessage(null);
    try {
      const res = await verifyAndRepairAllStaffLogins(cloudUser, users);
      if (res.skippedNonAdmin) {
        setIsCloudAdmin(false);
        setCloudStatusMessage(
          'Sesi saat ini belum memiliki izin Admin Cloud untuk mengetes & memperbaiki akun. Klik "Hubungkan Admin Cloud (Google)" terlebih dahulu.'
        );
        return;
      }

      if (Object.keys(res.syncedMeta).length > 0) {
        applySyncedStaffMetaLocally(res.syncedMeta);
      }

      if (Object.keys(res.recoveredPasswords).length > 0) {
        setUsers(prev => {
          let changed = false;
          const next = prev.map(u => {
            const pwd = res.recoveredPasswords[u.id];
            if (pwd && !u.password) {
              changed = true;
              return normalizeUserAccount({ ...u, password: pwd });
            }
            return u;
          });
          if (changed) saveStoredUsers(next);
          return changed ? next : prev;
        });
      }

      const auditRecord: Record<string, StaffLoginAuditItem> = {};
      res.items.forEach(item => {
        auditRecord[item.userId] = item;
      });
      setStaffLoginAuditMap(auditRecord);

      const okCount = res.items.filter(
        i => i.status === 'VERIFIED_OK' || i.status === 'REPAIRED_OK' || i.status === 'PRIVATE_STRUCTURAL_OK'
      ).length;
      const desynced = res.items.filter(i => i.status === 'DESYNCED_NEEDS_RESET');
      const rateLimited = res.items.filter(i => i.status === 'RATE_LIMITED' || i.status === 'ERROR');
      if (desynced.length === 0 && rateLimited.length === 0) {
        setCloudStatusMessage(
          res.repairedCount > 0
            ? `Simulasi login selesai: seluruh ${okCount} akun aktif siap login (${res.repairedCount} akun diperbaiki otomatis). Seluruh data ERP tetap utuh 100%.`
            : `Simulasi login selesai: seluruh ${okCount} akun aktif terverifikasi siap login lintas komputer!`
        );
      } else {
        const parts: string[] = [
          `Simulasi login selesai: ${okCount} akun siap login${res.repairedCount > 0 ? ` (${res.repairedCount} diperbaiki otomatis)` : ''}.`
        ];
        if (desynced.length > 0) {
          parts.push(
            `${desynced.length} akun perlu perbaikan password: ${desynced.map(f => `@${f.username}`).join(', ')} (klik "Perbaiki Password").`
          );
        }
        if (rateLimited.length > 0) {
          parts.push(
            `${rateLimited.length} akun tertunda karena batas percobaan sementara Firebase Auth — tunggu 1 menit lalu klik "Tes & Perbaiki Login" atau "Coba Sync" lagi.`
          );
        }
        setCloudStatusMessage(parts.join(' '));
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      setCloudStatusMessage(`Gagal menjalankan simulasi login akun: ${rawMsg}`);
    } finally {
      setIsVerifyingLogins(false);
    }
  };

  const safeCloudSyncRecord = (
    type: Parameters<typeof syncErpRecordToCloud>[0],
    id: string,
    payload: unknown,
    currentUsersList: UserAccount[] = users
  ) => {
    if (!cloudConnected && !cloudUser) return;
    void syncErpRecordToCloud(type, id, payload as Record<string, unknown>, currentUsersList).catch(err => {
      console.error(`Cloud sync (${type}/${id}) error:`, err);
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (type !== 'AUDIT_LOG' && type !== 'DOC_SEQUENCE') {
        if (rawMsg.includes('Quota exceeded')) {
          setCloudStatusMessage('Kuota harian Database Cloud tercapai. Data tetap tersimpan lokal dan akan tersinkron setelah kuota direset.');
        } else if (rawMsg.includes('permission') || rawMsg.includes('PERMISSION_DENIED')) {
          setCloudStatusMessage(`Gagal menyinkronkan data ${type} ke Cloud (akses ditolak). Silakan login ulang atau hubungi Admin.`);
        }
      }
    });
  };

  const safeCloudDeleteRecord = (
    type: Parameters<typeof deleteErpRecordFromCloud>[0],
    id: string
  ) => {
    if (!cloudConnected && !cloudUser) return;
    void deleteErpRecordFromCloud(type, id).catch(err =>
      console.error(`Cloud delete (${type}/${id}) error:`, err)
    );
  };

  const safeCloudSyncSequences = (currentUsersList: UserAccount[] = users) => {
    if (!cloudConnected && !cloudUser) return;
    void syncSequenceRegistryToCloud(getSequenceRegistrySnapshot(), currentUsersList).catch(err =>
      console.error('Cloud sequence sync error:', err)
    );
  };

  // Active navigation tab
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // GitHub Right-Side Slide-Over Drawer state (Strictly on the right side - IT/Admin Only)
  const [isGitHubDrawerOpen, setIsGitHubDrawerOpen] = useState(false);
  const hasItAccess = hasItAdminAccess(currentUser);

  useEffect(() => {
    if (!hasItAccess && isGitHubDrawerOpen) {
      setIsGitHubDrawerOpen(false);
    }
  }, [hasItAccess, isGitHubDrawerOpen]);

  // Login handler
  const handleLoginSuccess = (user: UserAccount) => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem('gmcc_erp_logged_out');
      }
    } catch {}
    const nowLabel = new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA';
    const latestUsers = getStoredUsers();
    const existingMatch = latestUsers.find(u => u.id === user.id);
    const loggedInUser = normalizeUserAccount({
      ...existingMatch,
      ...user,
      password: user.password || existingMatch?.password || '',
      passwordHash: user.passwordHash || existingMatch?.passwordHash,
      passwordSalt: user.passwordSalt || existingMatch?.passwordSalt,
      lastLogin: nowLabel
    });
    const existsInLatest = Boolean(existingMatch);
    const updatedUsers = existsInLatest
      ? latestUsers.map(u => u.id === loggedInUser.id ? loggedInUser : u)
      : [...latestUsers, loggedInUser];
    setUsers(updatedUsers);
    saveStoredUsers(updatedUsers);
    setCurrentUser(loggedInUser);
    setIsAuthenticated(true);
    setActiveTab('dashboard');
    saveStoredAuthUser(loggedInUser);
  };

  // Logout handler (Direct logout without window.confirm so it works reliably inside iframes)
  const handleLogout = () => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('gmcc_erp_logged_out', 'true');
      }
    } catch {}
    // If logged in via direct Email/Password staff session, also sign out Firebase Auth so next staff starts fresh
    if (cloudUser && !cloudUser.emailVerified) {
      void signOutCloud().catch(() => {});
    }
    setIsGitHubDrawerOpen(false);
    setShowChangePasswordModal(false);
    setIsAuthenticated(false);
    setActiveTab('dashboard');
    saveStoredAuthUser(null);
  };

  // 30-Minute Idle / Inactivity Auto-Logout
  const [idleLogoutNotice, setIdleLogoutNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;

    // 30 minutes in milliseconds
    const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
    let timerId: ReturnType<typeof setTimeout>;

    const performAutoLogout = () => {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem('gmcc_erp_logged_out', 'true');
        }
      } catch {}
      setIsGitHubDrawerOpen(false);
      setIsAuthenticated(false);
      setActiveTab('dashboard');
      saveStoredAuthUser(null);
      setIdleLogoutNotice('Sesi Anda telah berakhir secara otomatis karena tidak ada aktivitas selama 30 menit demi keamanan akun GMCC ERP. Silakan login kembali.');
    };

    const resetInactivityTimer = () => {
      clearTimeout(timerId);
      timerId = setTimeout(performAutoLogout, INACTIVITY_TIMEOUT_MS);
    };

    // User activity listeners
    const activityEvents = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    activityEvents.forEach(evt => window.addEventListener(evt, resetInactivityTimer, { passive: true }));

    resetInactivityTimer();

    return () => {
      clearTimeout(timerId);
      activityEvents.forEach(evt => window.removeEventListener(evt, resetInactivityTimer));
    };
  }, [isAuthenticated]);

  // PR & PO Handlers
  const handleSavePR = (newPR: PurchaseRequisition) => {
    const finalPrNumber = ensureUniqueDocumentNumber('PR', newPR.prNumber, prs.map(p => p.prNumber));
    const safePR: PurchaseRequisition = { ...newPR, prNumber: finalPrNumber };
    markLocalWrite(`PR:${safePR.id}`);
    const updated = [safePR, ...prs];
    setPrs(updated);
    saveStoredPRs(updated);
    safeCloudSyncRecord('PR', safePR.id, safePR);
    safeCloudSyncSequences();

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Requisitions',
      action: 'CREATE_PR',
      details: `Membuat PR ${safePR.prNumber} senilai Rp ${safePR.subtotalEstimated.toLocaleString('id-ID')}`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleUpdatePRStatus = (updatedPR: PurchaseRequisition) => {
    markLocalWrite(`PR:${updatedPR.id}`);
    const updated = prs.map(p => p.id === updatedPR.id ? updatedPR : p);
    setPrs(updated);
    saveStoredPRs(updated);
    safeCloudSyncRecord('PR', updatedPR.id, updatedPR);

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Approval Center',
      action: updatedPR.status === 'REJECTED' ? 'REJECT_PR' : 'APPROVE_PR_STAGE',
      details: `Memperbarui status PR ${updatedPR.prNumber} menjadi ${updatedPR.status}`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleEditPR = (updatedPR: PurchaseRequisition) => {
    markLocalWrite(`PR:${updatedPR.id}`);
    const updated = prs.map(p => p.id === updatedPR.id ? updatedPR : p);
    setPrs(updated);
    saveStoredPRs(updated);
    safeCloudSyncRecord('PR', updatedPR.id, updatedPR);

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Requisitions',
      action: 'EDIT_PR',
      details: `Menyesuaikan data PR ${updatedPR.prNumber} senilai Rp ${updatedPR.subtotalEstimated.toLocaleString('id-ID')}`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleDeletePR = (prId: string) => {
    const targetPr = prs.find(p => p.id === prId);
    markLocalWrite(`PR_DEL:${prId}`);
    if (targetPr?.prNumber) {
      recordUsedDocumentNumber('PR', targetPr.prNumber);
      safeCloudSyncSequences();
    }
    const updated = prs.filter(p => p.id !== prId);
    setPrs(updated);
    saveStoredPRs(updated);
    safeCloudDeleteRecord('PR', prId);

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Requisitions',
      action: 'DELETE_PR',
      details: `Menghapus dokumen PR ${targetPr?.prNumber || prId}`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleCreatePOFromApprovedPR = (newPO: PurchaseOrder) => {
    const finalPoNumber = ensureUniqueDocumentNumber('PO', newPO.poNumber, pos.map(p => p.poNumber));
    const safePO: PurchaseOrder = { ...newPO, poNumber: finalPoNumber };
    markLocalWrite(`PO:${safePO.id}`);
    const updatedPos = [safePO, ...pos];
    setPos(updatedPos);
    saveStoredPOs(updatedPos);
    safeCloudSyncRecord('PO', safePO.id, safePO);
    safeCloudSyncSequences();

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Purchase Orders',
      action: 'ISSUE_PO',
      details: `Menerbitkan Surat Pesanan resmi ${safePO.poNumber} untuk ${safePO.vendorName}`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleUpdatePO = (updatedPO: PurchaseOrder) => {
    markLocalWrite(`PO:${updatedPO.id}`);
    const updated = pos.map(p => p.id === updatedPO.id ? updatedPO : p);
    setPos(updated);
    saveStoredPOs(updated);
    safeCloudSyncRecord('PO', updatedPO.id, updatedPO);
  };

  const handleDeletePO = (poId: string) => {
    if (currentUser.role !== 'GM' && currentUser.role !== 'ADMIN') return;
    const targetPo = pos.find(p => p.id === poId);
    markLocalWrite(`PO_DEL:${poId}`);
    if (targetPo?.poNumber) {
      recordUsedDocumentNumber('PO', targetPo.poNumber);
      safeCloudSyncSequences();
    }
    const updated = pos.filter(p => p.id !== poId);
    setPos(updated);
    saveStoredPOs(updated);
    safeCloudDeleteRecord('PO', poId);

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Purchase Orders',
      action: 'DELETE_PO',
      details: `Menghapus dokumen PO ${targetPo?.poNumber || poId}${targetPo?.vendorName ? ` (${targetPo.vendorName})` : ''}`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleSaveGRN = (newGRN: GoodsReceipt, updatedPO: PurchaseOrder) => {
    const finalGrnNumber = ensureUniqueDocumentNumber('GRN', newGRN.grnNumber, grns.map(g => g.grnNumber));
    const safeGRN: GoodsReceipt = { ...newGRN, grnNumber: finalGrnNumber };
    markLocalWrite(`GRN:${safeGRN.id}`);
    markLocalWrite(`PO:${updatedPO.id}`);
    if (safeGRN.deliveryOrderNumber) recordUsedDocumentNumber('DO', safeGRN.deliveryOrderNumber);
    if (safeGRN.receiptProofNumber) recordUsedDocumentNumber('NOTA', safeGRN.receiptProofNumber);
    if (safeGRN.invoiceNumber) recordUsedDocumentNumber('VENDOR_INV', safeGRN.invoiceNumber);

    const updatedGrns = [safeGRN, ...grns];
    setGrns(updatedGrns);
    saveStoredGRNs(updatedGrns);
    safeCloudSyncRecord('GRN', safeGRN.id, safeGRN);

    const updatedPos = pos.map(p => p.id === updatedPO.id ? updatedPO : p);
    setPos(updatedPos);
    saveStoredPOs(updatedPos);
    safeCloudSyncRecord('PO', updatedPO.id, updatedPO);
    safeCloudSyncSequences();

    // Update harga acuan Master Data mengikuti harga nota GRN (berlaku present & future, tidak mengubah history lama)
    const { updatedItems, changedItems } = syncMasterItemPricesFromGrn(safeGRN, updatedGrns, items);
    if (changedItems.length > 0) {
      changedItems.forEach(({ item }) => {
        markLocalWrite(`ITEM:${item.id}`);
      });
      setItems(updatedItems);
      saveStoredItems(updatedItems);
      changedItems.forEach(({ item }) => {
        safeCloudSyncRecord('ITEM', item.id, item);
      });
    }

    const priceSyncSummary = changedItems.length > 0
      ? ` • Update harga Master Data (present & future): ${changedItems
          .map(c => `${c.item.name} Rp ${c.previousPrice.toLocaleString('id-ID')} -> Rp ${c.nextPrice.toLocaleString('id-ID')}`)
          .join(', ')}`
      : '';

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Goods Receiving',
      action: 'RECEIVE_GOODS',
      details: `Menerbitkan GRN ${safeGRN.grnNumber} untuk ${updatedPO.poNumber}${priceSyncSummary}`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleUpdateGRN = (updatedGRN: GoodsReceipt) => {
    markLocalWrite(`GRN:${updatedGRN.id}`);
    const updated = grns.map(g => g.id === updatedGRN.id ? updatedGRN : g);
    setGrns(updated);
    saveStoredGRNs(updated);
    safeCloudSyncRecord('GRN', updatedGRN.id, updatedGRN);

    // Update harga acuan Master Data jika GRN yang diperbarui adalah transaksi terbaru untuk item tersebut
    // (present & future saja; edit GRN historis lama tidak menimpa harga yang lebih baru, dan tidak mengubah history lama)
    const { updatedItems, changedItems } = syncMasterItemPricesFromGrn(updatedGRN, updated, items);
    if (changedItems.length > 0) {
      changedItems.forEach(({ item }) => {
        markLocalWrite(`ITEM:${item.id}`);
      });
      setItems(updatedItems);
      saveStoredItems(updatedItems);
      changedItems.forEach(({ item }) => {
        safeCloudSyncRecord('ITEM', item.id, item);
      });

      const log: AuditLog = {
        id: `log-${Date.now()}`,
        timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
        username: currentUser.username,
        module: 'Goods Receiving',
        action: 'UPDATE_GRN_MASTER_PRICE',
        details: `Pembaruan GRN ${updatedGRN.grnNumber} memperbarui harga Master Data (present & future): ${changedItems
          .map(c => `${c.item.name} Rp ${c.previousPrice.toLocaleString('id-ID')} -> Rp ${c.nextPrice.toLocaleString('id-ID')}`)
          .join(', ')}`
      };
      const updatedLogs = [log, ...auditLogs];
      setAuditLogs(updatedLogs);
      saveStoredAuditLogs(updatedLogs);
      safeCloudSyncRecord('AUDIT_LOG', log.id, log);
    }
  };

  const handleDeleteGRN = (grnId: string) => {
    if (currentUser.role !== 'GM' && currentUser.role !== 'ADMIN') return;
    const targetGrn = grns.find(g => g.id === grnId);
    markLocalWrite(`GRN_DEL:${grnId}`);
    if (targetGrn?.grnNumber) {
      recordUsedDocumentNumber('GRN', targetGrn.grnNumber);
      safeCloudSyncSequences();
    }
    const updated = grns.filter(g => g.id !== grnId);
    setGrns(updated);
    saveStoredGRNs(updated);
    safeCloudDeleteRecord('GRN', grnId);

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Goods Receiving',
      action: 'DELETE_GRN',
      details: `Menghapus dokumen GRN ${targetGrn?.grnNumber || grnId}${targetGrn?.vendorName ? ` (${targetGrn.vendorName})` : ''}`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleUpdateFoodFlash = (updatedRec: FoodFlashRecord) => {
    markLocalWrite(`FOOD_FLASH:${updatedRec.id}`);
    const updated = foodFlash.map(f => f.id === updatedRec.id ? updatedRec : f);
    setFoodFlash(updated);
    saveStoredFoodFlash(updated);
    safeCloudSyncRecord('FOOD_FLASH', updatedRec.id, updatedRec);
  };

  const handleAddFoodFlash = (newRec: FoodFlashRecord) => {
    markLocalWrite(`FOOD_FLASH:${newRec.id}`);
    const updated = [newRec, ...foodFlash];
    setFoodFlash(updated);
    saveStoredFoodFlash(updated);
    safeCloudSyncRecord('FOOD_FLASH', newRec.id, newRec);
  };

  const handleDeleteFoodFlash = (recordId: string) => {
    if (currentUser.role !== 'GM' && currentUser.role !== 'ADMIN') return;
    const target = foodFlash.find(f => f.id === recordId);
    markLocalWrite(`FOOD_FLASH_DEL:${recordId}`);
    const updated = foodFlash.filter(f => f.id !== recordId);
    setFoodFlash(updated);
    saveStoredFoodFlash(updated);
    safeCloudDeleteRecord('FOOD_FLASH', recordId);

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Daily Food Flash',
      action: 'DELETE_FOOD_FLASH',
      details: `Menghapus catatan Daily Food Flash tanggal ${target?.date || recordId}`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleAddVendor = (newVendor: Vendor) => {
    const finalCode = ensureUniqueDocumentNumber('VND', newVendor.code, vendors.map(v => v.code));
    const safeVendor = { ...newVendor, code: finalCode };
    markLocalWrite(`VENDOR:${safeVendor.id}`);
    const updated = [safeVendor, ...vendors];
    setVendors(updated);
    saveStoredVendors(updated);
    safeCloudSyncRecord('VENDOR', safeVendor.id, safeVendor);
    safeCloudSyncSequences();
  };

  const handleBatchAddVendors = (newVendors: Vendor[]) => {
    const existingNames = new Set(vendors.map(v => v.name.toLowerCase().trim()));
    const existingCodes = vendors.map(v => v.code);
    const filteredNew = newVendors
      .filter(v => {
        const key = v.name.toLowerCase().trim();
        if (!key || existingNames.has(key)) return false;
        existingNames.add(key);
        return true;
      })
      .map(v => {
        const uniqueCode = ensureUniqueDocumentNumber('VND', v.code, existingCodes);
        existingCodes.push(uniqueCode);
        return { ...v, code: uniqueCode };
      });

    if (filteredNew.length === 0) return;

    filteredNew.forEach(vendor => markLocalWrite(`VENDOR:${vendor.id}`));
    const updated = [...filteredNew, ...vendors];
    setVendors(updated);
    saveStoredVendors(updated);
    filteredNew.forEach(vendor => safeCloudSyncRecord('VENDOR', vendor.id, vendor));
    safeCloudSyncSequences();

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Master Data',
      action: 'IMPORT_EXCEL_VENDORS',
      details: `Import ${filteredNew.length} rekanan vendor baru dari file Excel (total vendor aktif: ${updated.length})`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleEditVendor = (updatedVendor: Vendor) => {
    if (updatedVendor.code) recordUsedDocumentNumber('VND', updatedVendor.code);
    markLocalWrite(`VENDOR:${updatedVendor.id}`);
    const updated = vendors.map(v => v.id === updatedVendor.id ? updatedVendor : v);
    setVendors(updated);
    saveStoredVendors(updated);
    safeCloudSyncRecord('VENDOR', updatedVendor.id, updatedVendor);
    safeCloudSyncSequences();
  };

  const handleDeleteVendor = (vendorId: string) => {
    const target = vendors.find(v => v.id === vendorId);
    markLocalWrite(`VENDOR_DEL:${vendorId}`);
    if (target?.code) recordUsedDocumentNumber('VND', target.code);
    const updated = vendors.filter(v => v.id !== vendorId);
    setVendors(updated);
    saveStoredVendors(updated);
    safeCloudDeleteRecord('VENDOR', vendorId);
    safeCloudSyncSequences();
  };

  const handleAddItem = (newItem: MasterItem) => {
    const finalSku = ensureUniqueDocumentNumber('ITM', newItem.sku, items.map(i => i.sku));
    const safeItem = { ...newItem, sku: finalSku };
    markLocalWrite(`ITEM:${safeItem.id}`);
    const updated = [safeItem, ...items];
    setItems(updated);
    saveStoredItems(updated);
    safeCloudSyncRecord('ITEM', safeItem.id, safeItem);
    safeCloudSyncSequences();
  };

  const handleBatchAddItems = (newItems: MasterItem[]) => {
    const existingNames = new Set(items.map(i => i.name.toLowerCase().trim()));
    const existingSkus = items.map(i => i.sku);
    const filteredNew = newItems
      .filter(i => !existingNames.has(i.name.toLowerCase().trim()))
      .map(i => {
        const uniqueSku = ensureUniqueDocumentNumber('ITM', i.sku, existingSkus);
        existingSkus.push(uniqueSku);
        return { ...i, sku: uniqueSku };
      });
    filteredNew.forEach(item => markLocalWrite(`ITEM:${item.id}`));
    const updated = [...filteredNew, ...items];
    setItems(updated);
    saveStoredItems(updated);
    filteredNew.forEach(item => safeCloudSyncRecord('ITEM', item.id, item));
    safeCloudSyncSequences();

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Master Data',
      action: 'IMPORT_EXCEL_ITEMS',
      details: `Import ${filteredNew.length} item katalog barang baru dari file Excel (total di katalog: ${updated.length})`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleEditItem = (updatedItem: MasterItem) => {
    if (updatedItem.sku) recordUsedDocumentNumber('ITM', updatedItem.sku);
    markLocalWrite(`ITEM:${updatedItem.id}`);
    const updated = items.map(i => i.id === updatedItem.id ? updatedItem : i);
    setItems(updated);
    saveStoredItems(updated);
    safeCloudSyncRecord('ITEM', updatedItem.id, updatedItem);
    safeCloudSyncSequences();
  };

  const handleDeleteItem = (itemId: string) => {
    // Requestor is strictly forbidden from deleting items
    if (currentUser.role === 'REQUESTOR') {
      return;
    }
    const target = items.find(i => i.id === itemId);
    markLocalWrite(`ITEM_DEL:${itemId}`);
    if (target?.sku) recordUsedDocumentNumber('ITM', target.sku);
    const updated = items.filter(i => i.id !== itemId);
    setItems(updated);
    saveStoredItems(updated);
    safeCloudDeleteRecord('ITEM', itemId);
    safeCloudSyncSequences();
  };

  // Department CRUD
  const handleAddDepartment = (newDept: Department) => {
    markLocalWrite(`DEPT:${newDept.id}`);
    const updated = [...departments, newDept];
    setDepartments(updated);
    saveStoredDepartments(updated);
    safeCloudSyncRecord('DEPARTMENT', newDept.id, newDept);
  };

  const handleEditDepartment = (updatedDept: Department) => {
    markLocalWrite(`DEPT:${updatedDept.id}`);
    const updated = departments.map(d => d.id === updatedDept.id ? updatedDept : d);
    setDepartments(updated);
    saveStoredDepartments(updated);
    safeCloudSyncRecord('DEPARTMENT', updatedDept.id, updatedDept);
  };

  const handleDeleteDepartment = (deptId: string) => {
    markLocalWrite(`DEPT_DEL:${deptId}`);
    const updated = departments.filter(d => d.id !== deptId);
    setDepartments(updated);
    saveStoredDepartments(updated);
    safeCloudDeleteRecord('DEPARTMENT', deptId);
  };

  // Cost Center CRUD
  const handleAddCostCenter = (newCc: CostCenter) => {
    const finalCode = ensureUniqueDocumentNumber('CC', newCc.code, costCenters.map(c => c.code));
    const safeCc = { ...newCc, code: finalCode };
    markLocalWrite(`CC:${safeCc.id}`);
    const updated = [...costCenters, safeCc];
    setCostCenters(updated);
    saveStoredCostCenters(updated);
    safeCloudSyncRecord('COST_CENTER', safeCc.id, safeCc);
    safeCloudSyncSequences();
  };

  const handleEditCostCenter = (updatedCc: CostCenter) => {
    if (updatedCc.code) recordUsedDocumentNumber('CC', updatedCc.code);
    markLocalWrite(`CC:${updatedCc.id}`);
    const updated = costCenters.map(c => c.id === updatedCc.id ? updatedCc : c);
    setCostCenters(updated);
    saveStoredCostCenters(updated);
    safeCloudSyncRecord('COST_CENTER', updatedCc.id, updatedCc);
    safeCloudSyncSequences();
  };

  const handleDeleteCostCenter = (ccId: string) => {
    const target = costCenters.find(c => c.id === ccId);
    markLocalWrite(`CC_DEL:${ccId}`);
    if (target?.code) recordUsedDocumentNumber('CC', target.code);
    const updated = costCenters.filter(c => c.id !== ccId);
    setCostCenters(updated);
    saveStoredCostCenters(updated);
    safeCloudDeleteRecord('COST_CENTER', ccId);
    safeCloudSyncSequences();
  };

  // Chart of Accounts (COA) CRUD
  const handleAddCoa = (newCoa: ChartOfAccount) => {
    const finalCode = ensureUniqueDocumentNumber('COA', newCoa.code, coas.map(c => c.code));
    const safeCoa = { ...newCoa, code: finalCode };
    markLocalWrite(`COA:${safeCoa.id}`);
    const updated = [...coas, safeCoa];
    setCoas(updated);
    saveStoredCOAs(updated);
    safeCloudSyncRecord('COA', safeCoa.id, safeCoa);
    safeCloudSyncSequences();
  };

  const handleEditCoa = (updatedCoa: ChartOfAccount) => {
    if (updatedCoa.code) recordUsedDocumentNumber('COA', updatedCoa.code);
    markLocalWrite(`COA:${updatedCoa.id}`);
    const updated = coas.map(c => c.id === updatedCoa.id ? updatedCoa : c);
    setCoas(updated);
    saveStoredCOAs(updated);
    safeCloudSyncRecord('COA', updatedCoa.id, updatedCoa);
    safeCloudSyncSequences();
  };

  const handleDeleteCoa = (coaId: string) => {
    const target = coas.find(c => c.id === coaId);
    markLocalWrite(`COA_DEL:${coaId}`);
    if (target?.code) recordUsedDocumentNumber('COA', target.code);
    const updated = coas.filter(c => c.id !== coaId);
    setCoas(updated);
    saveStoredCOAs(updated);
    safeCloudDeleteRecord('COA', coaId);
    safeCloudSyncSequences();
  };

  // User Management CRUD (Real-time Firestore Cloud Sync!)
  const handleAddUser = (newUser: UserAccount) => {
    const normalized = normalizeUserAccount(newUser);
    markLocalWrite(`USER:${normalized.id}`);
    const updated = [...users, normalized];
    setUsers(updated);
    saveStoredUsers(updated);
    if (cloudConnected) {
      void syncStaffUserToCloud(normalized, updated)
        .then(res => {
          if (res?.skippedNonAdmin) {
            setIsCloudAdmin(false);
            setCloudStatusMessage(
              `Perhatian: Akun "${normalized.name}" (@${normalized.username}) baru tersimpan LOKAL karena sesi Cloud saat ini belum memiliki izin Admin Cloud. Klik "Hubungkan Admin Cloud (Google)" di banner System Admin agar langsung tersinkron ke komputer lain.`
            );
            return;
          }
          if (res?.authProvisionError) {
            setCloudStatusMessage(
              `Perhatian: Akun "${normalized.name}" (@${normalized.username}) tersimpan lokal, namun aktivasi login Cloud gagal: ${res.authProvisionError}`
            );
            return;
          }
          if (res?.synced) {
            applySyncedStaffMetaLocally({
              [normalized.id]: {
                passwordSalt: res.passwordSalt,
                passwordHash: res.passwordHash,
                linkedAuthUid: res.linkedAuthUid
              }
            });
          }
          if (res?.providerDisabled) {
            setCloudStatusMessage(
              `Akun "${normalized.name}" tersimpan di Cloud, namun aktifkan tombol "Email/Password" di Firebase Console -> Authentication -> Sign-in method agar staf bisa langsung login tanpa Gmail.`
            );
          } else {
            setCloudStatusMessage(
              `Akun "${normalized.name}" (@${normalized.username}) berhasil disinkronkan ke Cloud & siap login langsung di komputer lain tanpa Gmail.`
            );
          }
        })
        .catch(err => {
          console.error('Cloud add user error:', err);
          const msg = err instanceof Error ? err.message : String(err);
          setCloudStatusMessage(`Akun tersimpan lokal, namun gagal sinkron ke Cloud: ${msg}`);
        });
    } else {
      setCloudStatusMessage(
        `Perhatian: Akun "${normalized.name}" (@${normalized.username}) baru tersimpan di komputer ini saja. Klik "Aktifkan Cloud" agar bisa login di komputer lain.`
      );
    }
  };

  const handleEditUser = (updatedUser: UserAccount) => {
    const previousPassword = users.find(u => u.id === updatedUser.id)?.password;
    const normalized = normalizeUserAccount(updatedUser);
    markLocalWrite(`USER:${normalized.id}`);
    const updated = users.map(u => u.id === normalized.id ? normalized : u);
    setUsers(updated);
    saveStoredUsers(updated);
    if (currentUser.id === normalized.id) {
      setCurrentUser(normalized);
      saveStoredAuthUser(normalized);
    }
    if (cloudConnected) {
      void syncStaffUserToCloud(normalized, updated, { previousPassword })
        .then(res => {
          if (res?.skippedNonAdmin) {
            setIsCloudAdmin(false);
            setCloudStatusMessage(
              `Perhatian: Perubahan akun "${normalized.name}" (@${normalized.username}) baru tersimpan LOKAL karena sesi Cloud saat ini belum memiliki izin Admin Cloud. Klik "Hubungkan Admin Cloud (Google)" lalu sinkronkan.`
            );
            return;
          }
          if (res?.authProvisionError) {
            setCloudStatusMessage(
              `Perhatian: Perubahan "${normalized.name}" (@${normalized.username}) belum aktif di login Cloud: ${res.authProvisionError}`
            );
            return;
          }
          if (res?.synced) {
            applySyncedStaffMetaLocally({
              [normalized.id]: {
                passwordSalt: res.passwordSalt,
                passwordHash: res.passwordHash,
                linkedAuthUid: res.linkedAuthUid
              }
            });
            setStaffLoginAuditMap(prev => ({
              ...prev,
              [normalized.id]: {
                userId: normalized.id,
                username: normalized.username,
                name: normalized.name,
                status: 'REPAIRED_OK',
                detail: 'Password & akses login Cloud berhasil diperbarui dan langsung aktif.'
              }
            }));
          }
          setCloudStatusMessage(
            `Perubahan akun "${normalized.name}" (@${normalized.username}) berhasil disinkronkan ke Database Cloud & siap login langsung!`
          );
        })
        .catch(err => {
          console.error('Cloud edit user error:', err);
          const msg = err instanceof Error ? err.message : String(err);
          setCloudStatusMessage(`Perubahan tersimpan lokal, namun gagal sinkron ke Cloud: ${msg}`);
        });
    } else {
      setCloudStatusMessage(
        `Perhatian: Perubahan akun "${normalized.name}" belum tersinkron ke komputer lain karena Database Cloud belum aktif.`
      );
    }
  };

  const handleDeleteUser = (userId: string) => {
    const target = users.find(u => u.id === userId);
    markUserDeleted(userId);
    markLocalWrite(`USER_DEL:${userId}`);
    const updated = users.filter(u => u.id !== userId);
    setUsers(updated);
    saveStoredUsers(updated);
    if (cloudConnected) {
      void deleteStaffUserFromCloud(userId, updated)
        .then(() => {
          setCloudStatusMessage(
            `Akun ${target ? `"${target.name}" (@${target.username})` : userId} telah dihapus permanen dari Cloud & lokal dan tidak akan muncul kembali.`
          );
        })
        .catch(err => {
          console.error('Cloud delete user error:', err);
          const msg = err instanceof Error ? err.message : String(err);
          setCloudStatusMessage(`Gagal menghapus akun di Cloud: ${msg}`);
        });
    }
  };

  // Recipe Cost Center CRUD
  const handleAddRecipe = (newRecipe: RecipeCostRecord) => {
    const finalCode = ensureUniqueDocumentNumber('RCP', newRecipe.recipeCode, recipes.map(r => r.recipeCode));
    const safeRecipe = { ...newRecipe, recipeCode: finalCode };
    markLocalWrite(`RECIPE:${safeRecipe.id}`);
    const updated = [safeRecipe, ...recipes];
    setRecipes(updated);
    saveStoredRecipes(updated);
    safeCloudSyncRecord('RECIPE', safeRecipe.id, safeRecipe);
    safeCloudSyncSequences();
  };

  const handleEditRecipe = (updatedRecipe: RecipeCostRecord) => {
    if (updatedRecipe.recipeCode) recordUsedDocumentNumber('RCP', updatedRecipe.recipeCode);
    markLocalWrite(`RECIPE:${updatedRecipe.id}`);
    const updated = recipes.map(r => r.id === updatedRecipe.id ? updatedRecipe : r);
    setRecipes(updated);
    saveStoredRecipes(updated);
    safeCloudSyncRecord('RECIPE', updatedRecipe.id, updatedRecipe);
    safeCloudSyncSequences();
  };

  const handleDeleteRecipe = (recipeId: string) => {
    const target = recipes.find(r => r.id === recipeId);
    markLocalWrite(`RECIPE_DEL:${recipeId}`);
    if (target?.recipeCode) recordUsedDocumentNumber('RCP', target.recipeCode);
    const updated = recipes.filter(r => r.id !== recipeId);
    setRecipes(updated);
    saveStoredRecipes(updated);
    safeCloudDeleteRecord('RECIPE', recipeId);
    safeCloudSyncSequences();
  };

  // Petty Cash & Settlement CRUD
  const handleSavePettyCashPeriod = (updatedPeriod: PettyCashSettlementPeriod) => {
    const stampedPeriod: PettyCashSettlementPeriod = {
      ...updatedPeriod,
      updatedAt: new Date().toISOString()
    };
    markLocalWrite(`PETTY_CASH:${stampedPeriod.id}`);
    if (stampedPeriod.itdcInvoiceNumber) {
      recordUsedDocumentNumber('ITDC_INV', stampedPeriod.itdcInvoiceNumber);
    }
    setPettyCashPeriods(prev => {
      const exists = prev.some(p => p.id === stampedPeriod.id);
      const updated = exists
        ? prev.map(p => (p.id === stampedPeriod.id ? stampedPeriod : p))
        : [stampedPeriod, ...prev];
      saveStoredPettyCashPeriods(updated);
      return updated;
    });
    safeCloudSyncRecord('PETTY_CASH', stampedPeriod.id, stampedPeriod);
    if (stampedPeriod.itdcInvoiceNumber) {
      safeCloudSyncSequences();
    }
  };

  const handleDeletePettyCashPeriod = (periodId: string) => {
    const target = pettyCashPeriods.find(p => p.id === periodId);
    if (pettyCashPeriods.length <= 1) {
      // Untuk GM / Admin: izinkan mengosongkan seluruh transaksi periode terakhir agar tetap bisa dihapus bersih
      if ((currentUser.role === 'GM' || currentUser.role === 'ADMIN') && target) {
        const clearedPeriod: PettyCashSettlementPeriod = {
          ...target,
          items: [],
          totalDebit: 0,
          totalKredit: 0,
          updatedAt: new Date().toISOString()
        };
        markLocalWrite(`PETTY_CASH:${clearedPeriod.id}`);
        setPettyCashPeriods([clearedPeriod]);
        saveStoredPettyCashPeriods([clearedPeriod]);
        safeCloudSyncRecord('PETTY_CASH', clearedPeriod.id, clearedPeriod);

        const log: AuditLog = {
          id: `log-${Date.now()}`,
          timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
          username: currentUser.username,
          module: 'Petty Cash',
          action: 'CLEAR_PETTY_CASH_PERIOD',
          details: `Mengosongkan seluruh transaksi kas kecil pada periode ${target.periodName}`
        };
        const updatedLogs = [log, ...auditLogs];
        setAuditLogs(updatedLogs);
        saveStoredAuditLogs(updatedLogs);
        safeCloudSyncRecord('AUDIT_LOG', log.id, log);
      }
      return;
    }
    markLocalWrite(`PETTY_CASH_DEL:${periodId}`);
    if (target?.itdcInvoiceNumber) {
      recordUsedDocumentNumber('ITDC_INV', target.itdcInvoiceNumber);
    }
    (target?.items || []).forEach(it => {
      if (it.receiptNumber) recordUsedDocumentNumber('NOTA', it.receiptNumber);
      if (it.jvNumber) recordUsedDocumentNumber('JV', it.jvNumber);
    });
    setPettyCashPeriods(prev => {
      const updated = prev.filter(p => p.id !== periodId);
      saveStoredPettyCashPeriods(updated);
      return updated;
    });
    safeCloudDeleteRecord('PETTY_CASH', periodId);
    safeCloudSyncSequences();

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'Petty Cash',
      action: 'DELETE_PETTY_CASH_PERIOD',
      details: `Menghapus periode kas kecil ${target?.periodName || periodId}`
    };
    const updatedLogs = [log, ...auditLogs];
    setAuditLogs(updatedLogs);
    saveStoredAuditLogs(updatedLogs);
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleSaveBillingFile = (newFile: PettyCashBillingFile) => {
    const exists = billingFiles.some(f => f.id === newFile.id);
    let safeFile = newFile;
    if (!exists) {
      const finalFileNo = ensureUniqueDocumentNumber('BILLING', newFile.fileNumber, billingFiles.map(f => f.fileNumber));
      safeFile = { ...newFile, fileNumber: finalFileNo };
    } else if (newFile.fileNumber) {
      recordUsedDocumentNumber('BILLING', newFile.fileNumber);
    }
    if (safeFile.itdcInvoiceNumber) {
      recordUsedDocumentNumber('ITDC_INV', safeFile.itdcInvoiceNumber);
    }
    markLocalWrite(`BILLING_FILE:${safeFile.id}`);
    setBillingFiles(prev => {
      const prevExists = prev.some(f => f.id === safeFile.id);
      const updated = prevExists
        ? prev.map(f => (f.id === safeFile.id ? safeFile : f))
        : [safeFile, ...prev];
      saveStoredBillingFiles(updated);
      return updated;
    });
    safeCloudSyncRecord('BILLING_FILE', safeFile.id, safeFile);

    // Stamp settlementStatus = 'SETTLED_PETTY_CASH' on GRNs included in this confirmed billing file
    const billedGrnNumbers = new Set(
      (safeFile.items || [])
        .map(it => (it.grnNumber || '').trim().toUpperCase())
        .filter(Boolean)
    );
    if (billedGrnNumbers.size > 0) {
      setGrns(prev => {
        let changed = false;
        const updatedGrns = prev.map(g => {
          const key = (g.grnNumber || '').trim().toUpperCase();
          if (key && billedGrnNumbers.has(key) && g.settlementStatus !== 'SETTLED_PETTY_CASH') {
            changed = true;
            const stamped: GoodsReceipt = {
              ...g,
              settlementStatus: 'SETTLED_PETTY_CASH'
            };
            markLocalWrite(`GRN:${g.id}`);
            safeCloudSyncRecord('GRN', g.id, stamped);
            return stamped;
          }
          return g;
        });
        if (changed) {
          saveStoredGRNs(updatedGrns);
        }
        return changed ? updatedGrns : prev;
      });
    }
    safeCloudSyncSequences();
  };

  const handleUpdateBillingFile = (updatedFile: PettyCashBillingFile) => {
    if (updatedFile.fileNumber) recordUsedDocumentNumber('BILLING', updatedFile.fileNumber);
    if (updatedFile.itdcInvoiceNumber) recordUsedDocumentNumber('ITDC_INV', updatedFile.itdcInvoiceNumber);
    markLocalWrite(`BILLING_FILE:${updatedFile.id}`);
    setBillingFiles(prev => {
      const updated = prev.map(f => (f.id === updatedFile.id ? updatedFile : f));
      saveStoredBillingFiles(updated);
      return updated;
    });
    safeCloudSyncRecord('BILLING_FILE', updatedFile.id, updatedFile);
    safeCloudSyncSequences();
  };

  const handleDeleteBillingFile = (fileId: string) => {
    markLocalWrite(`BILLING_FILE_DEL:${fileId}`);
    const target = billingFiles.find(f => f.id === fileId);
    if (target?.fileNumber) recordUsedDocumentNumber('BILLING', target.fileNumber);
    if (target?.itdcInvoiceNumber) recordUsedDocumentNumber('ITDC_INV', target.itdcInvoiceNumber);

    const remainingFiles = billingFiles.filter(f => f.id !== fileId);
    setBillingFiles(prev => {
      const updated = prev.filter(f => f.id !== fileId);
      saveStoredBillingFiles(updated);
      return updated;
    });

    // Revert GRN settlementStatus back to UNSETTLED if no other billing file references those GRNs
    const targetGrnNumbers = new Set(
      (target?.items || [])
        .map(it => (it.grnNumber || '').trim().toUpperCase())
        .filter(Boolean)
    );
    if (targetGrnNumbers.size > 0) {
      const stillBilledSet = new Set<string>();
      remainingFiles.forEach(bf => {
        (bf.items || []).forEach(it => {
          const k = (it.grnNumber || '').trim().toUpperCase();
          if (k) stillBilledSet.add(k);
        });
      });

      setGrns(prev => {
        let changed = false;
        const updatedGrns = prev.map(g => {
          const key = (g.grnNumber || '').trim().toUpperCase();
          if (
            key &&
            targetGrnNumbers.has(key) &&
            !stillBilledSet.has(key) &&
            g.paymentMethod !== 'AP_INVOICE' &&
            g.settlementStatus === 'SETTLED_PETTY_CASH'
          ) {
            changed = true;
            const reverted: GoodsReceipt = {
              ...g,
              settlementStatus: 'UNSETTLED'
            };
            markLocalWrite(`GRN:${g.id}`);
            safeCloudSyncRecord('GRN', g.id, reverted);
            return reverted;
          }
          return g;
        });
        if (changed) {
          saveStoredGRNs(updatedGrns);
        }
        return changed ? updatedGrns : prev;
      });
    }

    safeCloudDeleteRecord('BILLING_FILE', fileId);
    safeCloudSyncSequences();
  };

  // AP Aging Advance Karyawan & Vendor Talangan CRUD
  const handleAddApEntry = (newEntry: ApAgingEntry) => {
    const seqType = newEntry.entryType === 'ADVANCE_KARYAWAN' ? 'ADV' : 'TLG';
    const finalEntryNo = ensureUniqueDocumentNumber(
      seqType,
      newEntry.entryNumber,
      apEntries.map(e => e.entryNumber)
    );
    const stampedEntry: ApAgingEntry = {
      ...newEntry,
      entryNumber: finalEntryNo,
      updatedAt: new Date().toISOString()
    };
    markLocalWrite(`AP_ENTRY:${stampedEntry.id}`);
    setApEntries(prev => {
      const updated = [stampedEntry, ...prev];
      saveStoredApEntries(updated);
      return updated;
    });
    safeCloudSyncRecord('AP_ENTRY', stampedEntry.id, stampedEntry);
    safeCloudSyncSequences();

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'AP Aging',
      action: stampedEntry.entryType === 'ADVANCE_KARYAWAN' ? 'CREATE_AP_ADVANCE' : 'CREATE_AP_TALANGAN',
      details: `Menambahkan ${stampedEntry.entryNumber} (${stampedEntry.partnerName} • COA ${stampedEntry.coaName}) sebesar Rp ${stampedEntry.signedAmount.toLocaleString('id-ID')}`
    };
    setAuditLogs(prev => {
      const updatedLogs = [log, ...prev];
      saveStoredAuditLogs(updatedLogs);
      return updatedLogs;
    });
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleUpdateApEntry = (updatedEntry: ApAgingEntry) => {
    const seqType = updatedEntry.entryType === 'ADVANCE_KARYAWAN' ? 'ADV' : 'TLG';
    if (updatedEntry.entryNumber) recordUsedDocumentNumber(seqType, updatedEntry.entryNumber);
    if (updatedEntry.settlementReference) recordUsedDocumentNumber('TRF', updatedEntry.settlementReference);
    const stampedEntry: ApAgingEntry = {
      ...updatedEntry,
      updatedAt: new Date().toISOString()
    };
    markLocalWrite(`AP_ENTRY:${stampedEntry.id}`);
    setApEntries(prev => {
      const updated = prev.map(e => (e.id === stampedEntry.id ? stampedEntry : e));
      saveStoredApEntries(updated);
      return updated;
    });
    safeCloudSyncRecord('AP_ENTRY', stampedEntry.id, stampedEntry);
    safeCloudSyncSequences();

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'AP Aging',
      action: stampedEntry.status === 'SETTLED' ? 'SETTLE_AP_ENTRY' : 'UPDATE_AP_ENTRY',
      details: `Memperbarui ${stampedEntry.entryNumber} (${stampedEntry.partnerName}) — status ${stampedEntry.status}`
    };
    setAuditLogs(prev => {
      const updatedLogs = [log, ...prev];
      saveStoredAuditLogs(updatedLogs);
      return updatedLogs;
    });
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleDeleteApEntry = (entryId: string) => {
    markLocalWrite(`AP_ENTRY_DEL:${entryId}`);
    const target = apEntries.find(e => e.id === entryId);
    if (target?.entryNumber) {
      recordUsedDocumentNumber(target.entryType === 'ADVANCE_KARYAWAN' ? 'ADV' : 'TLG', target.entryNumber);
    }
    setApEntries(prev => {
      const updated = prev.filter(e => e.id !== entryId);
      saveStoredApEntries(updated);
      return updated;
    });
    safeCloudDeleteRecord('AP_ENTRY', entryId);
    safeCloudSyncSequences();

    const log: AuditLog = {
      id: `log-${Date.now()}`,
      timestamp: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
      username: currentUser.username,
      module: 'AP Aging',
      action: 'DELETE_AP_ENTRY',
      details: `Menghapus entri AP ${target?.entryNumber || entryId} (${target?.partnerName || '-'})`
    };
    setAuditLogs(prev => {
      const updatedLogs = [log, ...prev];
      saveStoredAuditLogs(updatedLogs);
      return updatedLogs;
    });
    safeCloudSyncRecord('AUDIT_LOG', log.id, log);
  };

  const handleUpdateUserPassword = (
    userId: string,
    newPassword: string,
    explicitPreviousPassword?: string
  ) => {
    const previousPassword =
      explicitPreviousPassword || users.find(u => u.id === userId)?.password;
    const cleanPass = String(newPassword ?? '').trim();
    markLocalWrite(`USER:${userId}`);
    const updated = users.map(u =>
      u.id === userId
        ? normalizeUserAccount({ ...u, password: cleanPass, passwordHash: undefined, passwordSalt: undefined })
        : u
    );
    setUsers(updated);
    saveStoredUsers(updated);
    const targetUser = updated.find(u => u.id === userId);
    if (currentUser.id === userId) {
      const updatedCurr = normalizeUserAccount({ ...currentUser, password: cleanPass, passwordHash: undefined, passwordSalt: undefined });
      setCurrentUser(updatedCurr);
      saveStoredAuthUser(updatedCurr);
    }
    if (cloudConnected && targetUser) {
      void syncStaffUserToCloud(targetUser, updated, { previousPassword })
        .then(res => {
          if (res?.skippedNonAdmin) {
            setIsCloudAdmin(false);
            setCloudStatusMessage(
              `Perhatian: Password baru "${targetUser.name}" baru tersimpan LOKAL karena sesi Cloud saat ini belum memiliki izin Admin Cloud. Klik "Hubungkan Admin Cloud (Google)" agar tersinkron ke komputer lain.`
            );
            return;
          }
          if (res?.authProvisionError) {
            setCloudStatusMessage(
              `Gagal mengaktifkan password baru "${targetUser.name}" di Cloud: ${res.authProvisionError}`
            );
            return;
          }
          if (res?.synced) {
            applySyncedStaffMetaLocally({
              [targetUser.id]: {
                passwordSalt: res.passwordSalt,
                passwordHash: res.passwordHash,
                linkedAuthUid: res.linkedAuthUid
              }
            });
            setStaffLoginAuditMap(prev => ({
              ...prev,
              [targetUser.id]: {
                userId: targetUser.id,
                username: targetUser.username,
                name: targetUser.name,
                status: 'REPAIRED_OK',
                detail: 'Password baru terverifikasi aktif di Cloud.'
              }
            }));
          }
          setCloudStatusMessage(`Password baru untuk "${targetUser.name}" berhasil disinkronkan ke Database Cloud & langsung aktif login!`);
        })
        .catch(err => {
          console.error('Cloud password sync error:', err);
          const msg = err instanceof Error ? err.message : String(err);
          setCloudStatusMessage(`Password berubah lokal, namun gagal sinkron ke Cloud: ${msg}`);
        });
    } else if (targetUser) {
      setCloudStatusMessage(
        `Perhatian: Password "${targetUser.name}" baru berubah di komputer ini. Aktifkan Cloud agar berlaku di komputer lain.`
      );
    }
  };

  const handleUpdateUserSignature = (userId: string, signatureUrl: string) => {
    markLocalWrite(`USER:${userId}`);
    const updated = users.map(u => u.id === userId ? { ...u, signatureUrl } : u);
    setUsers(updated);
    saveStoredUsers(updated);
    const targetUser = updated.find(u => u.id === userId);
    if (currentUser.id === userId) {
      const updatedCurr = { ...currentUser, signatureUrl };
      setCurrentUser(updatedCurr);
      saveStoredAuthUser(updatedCurr);
    }
    if (cloudConnected && targetUser) {
      void syncStaffUserToCloud(targetUser, updated).catch(err =>
        console.error('Cloud signature sync error:', err)
      );
    }
  };

  const handleResetTransactionsToZero = async (): Promise<{ deletedCloudCount: number; cloudSynced: boolean }> => {
    const cleanPeriod = resetPurchasingReceivingAndPettyCashLocal();
    markLocalWrite(`PETTY_CASH:${cleanPeriod.id}`);
    setPrs([]);
    setPos([]);
    setGrns([]);
    setPettyCashPeriods([cleanPeriod]);
    setBillingFiles([]);

    if (cloudConnected && cloudUser) {
      setCloudSyncing(true);
      try {
        const res = await wipeCloudTransactionsKeepMasterAndUsers(cloudUser, users);
        setPettyCashPeriods([res.cleanPeriod]);
        saveStoredPettyCashPeriods([res.cleanPeriod]);
        setCloudStatusMessage(
          `Seluruh data Pembelian (PR/PO), Penerimaan (GRN), dan Petty Cash berhasil direset ke nol di Cloud (${res.deletedCount} dokumen dibersihkan) & lokal. Master Data dan User Admin tetap utuh 100%.`
        );
        return { deletedCloudCount: res.deletedCount, cloudSynced: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setCloudStatusMessage(`Data lokal sudah direset ke nol, namun reset Cloud terkendala: ${msg}`);
        return { deletedCloudCount: 0, cloudSynced: false };
      } finally {
        setCloudSyncing(false);
      }
    }

    return { deletedCloudCount: 0, cloudSynced: false };
  };

  // If not authenticated, render LoginScreen with idle notification if applicable
  if (!isAuthenticated) {
    return (
      <div className="relative">
        {idleLogoutNotice && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-lg w-full px-4 animate-in fade-in slide-in-from-top-4 duration-300">
            <div className="p-4 rounded-2xl bg-amber-950/90 border-2 border-amber-500 text-amber-200 text-xs shadow-2xl flex items-start justify-between gap-3 backdrop-blur-md">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
                <span>{idleLogoutNotice}</span>
              </div>
              <button 
                onClick={() => setIdleLogoutNotice(null)} 
                className="text-amber-300 hover:text-white p-1 rounded-lg hover:bg-amber-900/40 text-sm font-bold"
              >
                ✕
              </button>
            </div>
          </div>
        )}
        <LoginScreen 
          users={users} 
          onLoginSuccess={(u) => {
            setIdleLogoutNotice(null);
            handleLoginSuccess(u);
          }}
          onDirectCloudLogin={(identifier, pwd) => signInDirectWithCredentials(identifier, pwd, users)}
          onResetUsers={() => {
            const reset = resetUsersToDefault();
            setUsers(reset);
          }}
          cloudConnected={cloudConnected}
          cloudConnecting={cloudSyncing}
          cloudUserEmail={cloudUser?.email || null}
          cloudStatusMessage={cloudStatusMessage}
          onConnectCloudGoogle={handleConnectCloudGoogle}
          onSignOutCloud={handleSignOutCloud}
        />
      </div>
    );
  }

  const pendingApprovalsCount = prs.filter(p => p.status === 'WAITING_PURCHASING' || p.status === 'WAITING_FINANCE' || p.status === 'WAITING_HOD' || p.status === 'WAITING_GM').length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {/* Header */}
      <Navbar
        currentUser={currentUser}
        allUsers={users}
        onSelectUser={(u) => {
          setCurrentUser(u);
          saveStoredAuthUser(u);
        }}
        pendingApprovalsCount={pendingApprovalsCount}
        billingFilesCount={billingFiles.length}
        onOpenGitHubDrawer={hasItAccess ? () => setIsGitHubDrawerOpen(true) : undefined}
        onNavigateToApprovals={() => {
          setMobileMenuOpen(false);
          setActiveTab('approval-center');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenChangePassword={() => setShowChangePasswordModal(true)}
        onLogout={handleLogout}
        onNavigateTab={(tab) => {
          if (tab === 'github') {
            if (hasItAccess) setIsGitHubDrawerOpen(true);
          } else {
            setActiveTab(tab as ActiveTab);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }}
        activeTab={activeTab}
        cloudConnected={cloudConnected}
        cloudSyncing={cloudSyncing}
        cloudUserEmail={cloudUser?.email || null}
        onConnectCloud={() => void handleConnectCloudGoogle()}
        onPushLocalToCloud={() => void handlePushLocalToCloud()}
        mobileMenuOpen={mobileMenuOpen}
        onSetMobileMenuOpen={setMobileMenuOpen}
      />

      {cloudStatusMessage && (
        <div className="px-4 lg:px-6 py-2 bg-cyan-950/70 border-b border-cyan-500/30 text-cyan-200 text-xs flex items-center justify-between gap-3">
          <span>{cloudStatusMessage}</span>
          <button
            type="button"
            onClick={() => setCloudStatusMessage(null)}
            className="text-cyan-300 hover:text-white font-bold px-2 py-0.5 rounded hover:bg-cyan-900/50"
          >
            ✕
          </button>
        </div>
      )}

      <div className="flex-1 flex min-w-0 overflow-x-clip">
        {/* Desktop Sidebar */}
        <Sidebar
          activeTab={activeTab}
          onTabChange={(tab) => {
            if (tab === 'github') {
              if (hasItAccess) setIsGitHubDrawerOpen(true);
            } else {
              setActiveTab(tab);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          pendingApprovalsCount={pendingApprovalsCount}
          totalPOsCount={pos.length}
          currentUserRole={currentUser.role}
          currentUser={currentUser}
          billingFilesCount={billingFiles.length}
          onOpenChangePassword={() => setShowChangePasswordModal(true)}
          onLogout={handleLogout}
        />

        {/* Mobile Thumb-Zone Bottom Tab Bar (5 Clean Primary Destinations) */}
        <nav
          aria-label="Navigasi Utama Mobile"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 pb-safe shadow-2xl"
        >
          <div className="grid grid-cols-5 items-center h-[60px] px-1">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActiveTab('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                activeTab === 'dashboard' && !mobileMenuOpen
                  ? 'text-cyan-400 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <LayoutDashboard className="w-5 h-5" />
              <span className="text-[10px] leading-none whitespace-nowrap">Beranda</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActiveTab('pr-create');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                activeTab === 'pr-create' && !mobileMenuOpen
                  ? 'text-cyan-400 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <PlusCircle className="w-5 h-5" />
              <span className="text-[10px] leading-none whitespace-nowrap">Buat PR</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActiveTab('approval-center');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl relative transition-colors ${
                activeTab === 'approval-center' && !mobileMenuOpen
                  ? 'text-amber-400 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <div className="relative">
                <ShieldCheck className="w-5 h-5" />
                {pendingApprovalsCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-slate-950 text-[9px] font-black flex items-center justify-center">
                    {pendingApprovalsCount}
                  </span>
                )}
              </div>
              <span className="text-[10px] leading-none whitespace-nowrap">Approval</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActiveTab('purchase-orders');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                activeTab === 'purchase-orders' && !mobileMenuOpen
                  ? 'text-cyan-400 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Package className="w-5 h-5" />
              <span className="text-[10px] leading-none whitespace-nowrap">PO</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                mobileMenuOpen
                  ? 'text-cyan-400 font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Menu className="w-5 h-5" />
              <span className="text-[10px] leading-none whitespace-nowrap">Menu</span>
            </button>
          </div>
        </nav>

        {/* Main Content View */}
        <main className="flex-1 min-w-0 w-full overflow-y-auto p-3 sm:p-4 md:p-6 lg:p-8 pb-24 md:pb-8">
          {activeTab === 'dashboard' && (
            <DashboardOverview
              prs={prs}
              pos={pos}
              grns={grns}
              foodFlash={foodFlash}
              pettyCashPeriods={pettyCashPeriods}
              currentUser={currentUser}
              auditLogs={auditLogs}
              onNavigate={(tab) => setActiveTab(tab as ActiveTab)}
            />
          )}

          {activeTab === 'pr-create' && (
            <RequisitionCreateView
              currentUser={currentUser}
              prs={prs}
              vendors={vendors}
              items={items}
              departments={departments}
              costCenters={costCenters}
              coas={coas}
              onSavePR={handleSavePR}
              onNavigateToList={() => setActiveTab('prs')}
            />
          )}

          {activeTab === 'prs' && (
            <RequisitionsListView
              prs={prs}
              currentUser={currentUser}
              vendors={vendors}
              items={items}
              costCenters={costCenters}
              onNavigateToCreate={() => setActiveTab('pr-create')}
              onNavigateToApproval={() => setActiveTab('approval-center')}
              onEditPR={handleEditPR}
              onDeletePR={handleDeletePR}
            />
          )}

          {activeTab === 'approval-center' && (
            <ApprovalCenterView
              prs={prs}
              pos={pos}
              vendors={vendors}
              currentUser={currentUser}
              allUsers={users}
              onUpdatePRStatus={handleUpdatePRStatus}
              onCreatePOFromApprovedPR={handleCreatePOFromApprovedPR}
            />
          )}

          {activeTab === 'purchase-orders' && (
            <PurchaseOrdersView
              pos={pos}
              vendors={vendors}
              grns={grns}
              pettyCashPeriods={pettyCashPeriods}
              billingFiles={billingFiles}
              currentUser={currentUser}
              onUpdatePO={handleUpdatePO}
              onDeletePO={handleDeletePO}
              users={users}
            />
          )}

          {activeTab === 'receiving' && (
            <GoodsReceivingView
              grns={grns}
              pos={pos}
              prs={prs}
              vendors={vendors}
              users={users}
              currentUser={currentUser}
              onSaveGRN={handleSaveGRN}
              onUpdateGRN={handleUpdateGRN}
              onUpdatePO={handleUpdatePO}
              onDeleteGRN={handleDeleteGRN}
            />
          )}

          {activeTab === 'spending-analytics' && (
            <SpendingAnalyticsView
              pos={pos}
              grns={grns}
              items={items}
              vendors={vendors}
              departments={departments}
              costCenters={costCenters}
              coas={coas}
              currentUser={currentUser}
            />
          )}

          {activeTab === 'food-flash' && (
            <DailyFoodFlashView
              records={foodFlash}
              grns={grns}
              currentUser={currentUser}
              onUpdateRecord={handleUpdateFoodFlash}
              onAddRecord={handleAddFoodFlash}
              onDeleteRecord={handleDeleteFoodFlash}
            />
          )}

          {activeTab === 'recipe-cost' && (
            <RecipeCostCenterView
              recipes={recipes}
              items={items}
              costCenters={costCenters}
              currentUser={currentUser}
              onAddRecipe={handleAddRecipe}
              onEditRecipe={handleEditRecipe}
              onDeleteRecipe={handleDeleteRecipe}
            />
          )}

          {activeTab === 'ap-aging' && (
            hasRestrictedModuleAccess(currentUser) ? (
              <ApAgingView
                grns={grns}
                vendors={vendors}
                users={users}
                coas={coas}
                costCenters={costCenters}
                departments={departments}
                apEntries={apEntries}
                currentUser={currentUser}
                onUpdateGRN={handleUpdateGRN}
                onDeleteGRN={handleDeleteGRN}
                onAddApEntry={handleAddApEntry}
                onUpdateApEntry={handleUpdateApEntry}
                onDeleteApEntry={handleDeleteApEntry}
              />
            ) : (
              <div className="p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center max-w-lg mx-auto my-12 space-y-4 shadow-2xl">
                <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-white">Akses Modul Terbatas (Restricted Access)</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Sesuai regulasi operasional GMCC: Modul AP Aging hanya dapat diakses oleh staf Purchasing, Head of Finance / Chief Accounting, General Manager, dan Administrator.
                </p>
                <button
                  onClick={() => setActiveTab('dashboard')}
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                >
                  Kembali ke Dashboard
                </button>
              </div>
            )
          )}

          {activeTab === 'master-data' && (
            (hasRestrictedModuleAccess(currentUser) || currentUser.role === 'REQUESTOR') ? (
              <MasterDataView
                vendors={vendors}
                items={items}
                departments={departments}
                costCenters={costCenters}
                coas={coas}
                currentUser={currentUser}
                onAddVendor={handleAddVendor}
                onBatchAddVendors={handleBatchAddVendors}
                onEditVendor={handleEditVendor}
                onDeleteVendor={handleDeleteVendor}
                onAddItem={handleAddItem}
                onBatchAddItems={handleBatchAddItems}
                onEditItem={handleEditItem}
                onDeleteItem={handleDeleteItem}
                onAddDepartment={handleAddDepartment}
                onEditDepartment={handleEditDepartment}
                onDeleteDepartment={handleDeleteDepartment}
                onAddCostCenter={handleAddCostCenter}
                onEditCostCenter={handleEditCostCenter}
                onDeleteCostCenter={handleDeleteCostCenter}
                onAddCoa={handleAddCoa}
                onEditCoa={handleEditCoa}
                onDeleteCoa={handleDeleteCoa}
              />
            ) : (
              <div className="p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center max-w-lg mx-auto my-12 space-y-4 shadow-2xl">
                <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-white">Akses Master Data Terbatas</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Perubahan Master COA, Departemen, Vendor, dan Item hanya dapat dilakukan oleh Purchasing, Finance, GM, dan Admin.
                </p>
                <button
                  onClick={() => setActiveTab('dashboard')}
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                >
                  Kembali ke Dashboard
                </button>
              </div>
            )
          )}

          {activeTab === 'petty-cash' && (
            hasRestrictedModuleAccess(currentUser) ? (
              <PettyCashSettlementView
                periods={pettyCashPeriods}
                onSavePeriod={handleSavePettyCashPeriod}
                onDeletePeriod={handleDeletePettyCashPeriod}
                pos={pos}
                grns={grns}
                currentUser={currentUser}
                users={users}
                coas={coas}
                costCenters={costCenters}
                billingFiles={billingFiles}
                onSaveBillingFile={handleSaveBillingFile}
                onNavigateToBillingFiles={() => setActiveTab('billing-files')}
              />
            ) : (
              <div className="p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center max-w-lg mx-auto my-12 space-y-4 shadow-2xl">
                <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-white">Akses Kas Kecil Terbatas</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Pengelolaan file Petty Cash hanya dapat diakses oleh Purchasing, Head of Finance, GM, dan Administrator.
                </p>
                <button
                  onClick={() => setActiveTab('dashboard')}
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                >
                  Kembali ke Dashboard
                </button>
              </div>
            )
          )}

          {activeTab === 'billing-files' && (
            hasRestrictedModuleAccess(currentUser) ? (
              <PettyCashBillingView
                billingFiles={billingFiles}
                grns={grns}
                onUpdateBillingFile={handleUpdateBillingFile}
                onDeleteBillingFile={handleDeleteBillingFile}
                currentUser={currentUser}
                users={users}
                onNavigateToPettyCash={() => setActiveTab('petty-cash')}
              />
            ) : (
              <div className="p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center max-w-lg mx-auto my-12 space-y-4 shadow-2xl">
                <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-white">Akses Berkas Penagihan Terbatas</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Pengelolaan Berkas Penagihan Kas Kecil hanya dapat diakses oleh Purchasing, Head of Finance, GM, dan Administrator.
                </p>
                <button
                  onClick={() => setActiveTab('dashboard')}
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                >
                  Kembali ke Dashboard
                </button>
              </div>
            )
          )}

          {activeTab === 'reconciliation' && (
            hasRestrictedModuleAccess(currentUser) ? (
              <PettyCashReconciliationView
                grns={grns}
                pos={pos}
                pettyCashPeriods={pettyCashPeriods}
                billingFiles={billingFiles}
                users={users}
                coas={coas}
                costCenters={costCenters}
                currentUser={currentUser}
                onSavePettyCashPeriod={handleSavePettyCashPeriod}
                onNavigateToPettyCash={() => setActiveTab('petty-cash')}
              />
            ) : (
              <div className="p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center max-w-lg mx-auto my-12 space-y-4 shadow-2xl">
                <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-white">Akses Rekonsiliasi Terbatas</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Audit tagihan dan rekonsiliasi kas kecil hanya dapat diakses oleh Purchasing, Head of Finance, GM, dan Administrator.
                </p>
                <button
                  onClick={() => setActiveTab('dashboard')}
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                >
                  Kembali ke Dashboard
                </button>
              </div>
            )
          )}

          {activeTab === 'google-sheets' && (
            (currentUser.role === 'ADMIN' || currentUser.role === 'GM') ? (
              <GoogleSheetsSyncView
                prs={prs}
                pos={pos}
                grns={grns}
                pettyCashPeriods={pettyCashPeriods}
                billingFiles={billingFiles}
                items={items}
                vendors={vendors}
                coas={coas}
                costCenters={costCenters}
                users={users}
                currentUser={currentUser}
                onUpdatePrs={(updated) => {
                  setPrs(updated);
                  saveStoredPRs(updated);
                }}
                onUpdatePos={(updated) => {
                  setPos(updated);
                  saveStoredPOs(updated);
                }}
                onUpdateGrns={(updated) => {
                  setGrns(updated);
                  saveStoredGRNs(updated);
                }}
              />
            ) : (
              <div className="p-6 sm:p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center max-w-lg mx-auto my-12 space-y-4 shadow-2xl">
                <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-white">Akses Google Sheets Database Terbatas</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Modul sinkronisasi Google Sheets Database hanya dapat diakses oleh Administrator dan General Manager (GM).
                </p>
                <button
                  onClick={() => setActiveTab('dashboard')}
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                >
                  Kembali ke Dashboard
                </button>
              </div>
            )
          )}

          {activeTab === 'training-manual' && (
            <TrainingManualView
              currentUser={currentUser}
              onNavigate={(tab) => setActiveTab(tab as ActiveTab)}
            />
          )}

          {activeTab === 'admin' && (
            <AdminView
              users={users}
              currentUser={currentUser}
              auditLogs={auditLogs}
              departments={departments}
              onAddUser={handleAddUser}
              onEditUser={handleEditUser}
              onDeleteUser={handleDeleteUser}
              onUpdateUserPassword={handleUpdateUserPassword}
              onUpdateUserSignature={handleUpdateUserSignature}
              onResetAllData={() => {
                void handleResetTransactionsToZero();
              }}
              onResetTransactionsToZero={handleResetTransactionsToZero}
              cloudConnected={cloudConnected}
              isCloudAdmin={isCloudAdmin}
              cloudSyncing={cloudSyncing}
              cloudUserEmail={cloudUser?.email || null}
              cloudStatusMessage={cloudStatusMessage}
              onConnectCloud={() => void handleConnectCloudGoogle()}
              onPushLocalToCloud={() => void handlePushLocalToCloud()}
              onSyncSingleUserToCloud={(u) => handleSyncSingleUserToCloud(u)}
              staffLoginAuditMap={staffLoginAuditMap}
              isVerifyingLogins={isVerifyingLogins}
              onVerifyAndRepairAllLogins={() => handleVerifyAndRepairAllLogins()}
            />
          )}
        </main>
      </div>

      {/* Persistent Floating GitHub Dock Button (Desktop/Tablet only so it never blocks smartphone views) */}
      {hasItAccess && (
        <button
          type="button"
          onClick={() => setIsGitHubDrawerOpen(true)}
          className="hidden md:flex fixed right-0 top-1/2 -translate-y-1/2 z-40 bg-slate-900/95 hover:bg-slate-800 border-l border-y border-cyan-500/50 hover:border-cyan-400 text-slate-200 px-2.5 py-3.5 rounded-l-2xl shadow-2xl flex-col items-center gap-2 group transition-all hover:pl-3.5 cursor-pointer backdrop-blur-md"
          title="Buka Sambungan GitHub & Skrip Terminal (Khusus IT / Admin)"
        >
          <div className="relative">
            <Github className="w-5 h-5 text-cyan-400 group-hover:scale-110 transition-transform" />
          </div>
          <span className="text-[10px] font-black tracking-wider uppercase [writing-mode:vertical-lr] rotate-180 text-slate-300 group-hover:text-cyan-300 py-1 font-mono">
            GitHub
          </span>
        </button>
      )}

      {/* Right-Side Slide-Over GitHub Drawer (Khusus IT / Admin) */}
      {hasItAccess && (
        <GitHubRightDrawer
          isOpen={isGitHubDrawerOpen}
          onClose={() => setIsGitHubDrawerOpen(false)}
          config={githubConfig}
          onSaveConfig={(cfg) => {
            setGithubConfig(cfg);
            saveStoredGitHubConfig(cfg);
          }}
        />
      )}

      {/* Change Password Modal for logged-in user */}
      {showChangePasswordModal && (
        <ChangePasswordModal
          currentUser={currentUser}
          onClose={() => setShowChangePasswordModal(false)}
          onSaveNewPassword={handleUpdateUserPassword}
        />
      )}
    </div>
  );
}
