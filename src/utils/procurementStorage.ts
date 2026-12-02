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
  PettyCashSettlementPeriod,
  CompanyBankAccount,
  PettyCashBillingFile,
  ApAgingEntry
} from '../types/procurement';
import { 
  INITIAL_USERS, 
  INITIAL_DEPARTMENTS, 
  INITIAL_COST_CENTERS,
  INITIAL_CHART_OF_ACCOUNTS,
  INITIAL_VENDORS, 
  INITIAL_ITEMS, 
  INITIAL_PURCHASE_REQUISITIONS, 
  INITIAL_PURCHASE_ORDERS, 
  INITIAL_GOODS_RECEIPTS, 
  INITIAL_FOOD_FLASH,
  INITIAL_AUDIT_LOGS,
  INITIAL_RECIPES,
  INITIAL_COMPANY_BANK_ACCOUNTS
} from '../data/procurementMock';
import { INITIAL_PETTY_CASH_PERIOD, createFreshEmptyPettyCashPeriod } from '../data/pettyCashMock';
import { RecipeCostRecord } from '../types/procurement';
import { deduplicateReceiptProofCopies, repairSvgDataUrl, sanitizeDateString } from './imageOptimizer';
import { resetTransactionDocumentSequences } from './documentNumbering';

export const STORAGE_KEYS = {
  USERS: 'gmcc_erp_users_v2', // Data user & admin tetap terlindungi 100% secara permanen
  DELETED_USERS: 'gmcc_erp_deleted_users_v1',
  DEPARTMENTS: 'gmcc_erp_departments_v2',
  COST_CENTERS: 'gmcc_erp_cost_centers_v2',
  COAS: 'gmcc_erp_coas_v1',
  VENDORS: 'gmcc_erp_vendors_v2',
  ITEMS: 'gmcc_erp_items_v2', // Master data barang tetap terlindungi 100%
  PRS: 'gmcc_erp_prs_v5', // Transaksi pembelian dimulai dari nol
  POS: 'gmcc_erp_pos_v5',
  GRNS: 'gmcc_erp_grns_v5',
  FOOD_FLASH: 'gmcc_erp_food_flash_v4',
  AUDIT_LOGS: 'gmcc_erp_audit_logs_v4',
  GITHUB_CONFIG: 'gmcc_erp_github_config_v2',
  AUTH_USER: 'gmcc_erp_auth_user_v2',
  RECIPES: 'gmcc_erp_recipes_v3',
  PETTY_CASH: 'gmcc_erp_petty_cash_v8', // Transaksi petty cash dimulai dari nol
  BANK_ACCOUNTS: 'gmcc_erp_bank_accounts_v1',
  BILLING_FILES: 'gmcc_erp_billing_files_v3',
  AP_ENTRIES: 'gmcc_erp_ap_entries_v1'
};

const KEYS = STORAGE_KEYS;
const LOCAL_TX_RESET_MARKER_KEY = 'gmcc_erp_tx_reset_20261130_done';

// Auto-purge all legacy transaction keys on module load (strictly keeping Master Data & System Admin intact)
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    const legacyDummyTransactionKeys = [
      'gmcc_erp_prs_v4', 'gmcc_erp_prs_v3', 'gmcc_erp_prs_v2', 'gmcc_erp_prs_v1',
      'gmcc_erp_pos_v4', 'gmcc_erp_pos_v3', 'gmcc_erp_pos_v2', 'gmcc_erp_pos_v1',
      'gmcc_erp_grns_v4', 'gmcc_erp_grns_v3', 'gmcc_erp_grns_v2', 'gmcc_erp_grns_v1',
      'gmcc_erp_food_flash_v3', 'gmcc_erp_food_flash_v2', 'gmcc_erp_food_flash_v1',
      'gmcc_erp_audit_logs_v3', 'gmcc_erp_audit_logs_v2', 'gmcc_erp_audit_logs_v1',
      'gmcc_erp_petty_cash_v7', 'gmcc_erp_petty_cash_v6', 'gmcc_erp_petty_cash_v5', 'gmcc_erp_petty_cash_v4', 'gmcc_erp_petty_cash_v3', 'gmcc_erp_petty_cash_v2', 'gmcc_petty_cash_periods',
      'gmcc_erp_billing_files_v2', 'gmcc_erp_billing_files_v1'
    ];
    legacyDummyTransactionKeys.forEach(k => window.localStorage.removeItem(k));

    // One-time reset of transaction document sequence counters (PR, PO, GRN, NOTA, JV, BILLING, etc.)
    // while strictly preserving Master Data sequences (ITM, VND, COA, CC, RCP)
    if (!window.localStorage.getItem(LOCAL_TX_RESET_MARKER_KEY)) {
      resetTransactionDocumentSequences();
      window.localStorage.setItem(LOCAL_TX_RESET_MARKER_KEY, '1');
    }
  }
} catch (e) {
  console.warn('Storage cleanup warning:', e);
}

function safeGet(key: string): string | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem(key) : null;
  } catch (e) {
    console.warn('Storage read warning:', e);
    return null;
  }
}

function safeSet(key: string, value: string): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
      return true;
    }
  } catch (e) {
    console.warn('Storage write warning:', e);
  }
  return false;
}

function getOrInit<T>(key: string, defaultValue: T): T {
  const item = safeGet(key);
  if (!item) {
    safeSet(key, JSON.stringify(defaultValue));
    return defaultValue;
  }
  try {
    return JSON.parse(item);
  } catch {
    return defaultValue;
  }
}

function getAndMergeById<T extends { id: string }>(key: string, defaultList: T[]): T[] {
  const existing = getOrInit(key, defaultList);
  if (!Array.isArray(existing)) return defaultList;
  const existingIds = new Set(existing.map(item => item.id));
  let modified = false;
  for (const item of defaultList) {
    if (!existingIds.has(item.id)) {
      existing.push(item);
      existingIds.add(item.id);
      modified = true;
    }
  }
  if (modified) {
    safeSet(key, JSON.stringify(existing));
  }
  return existing;
}

export const normalizeUserAccount = (u: UserAccount): UserAccount => {
  const cleanUsername = String(u.username || '').trim().replace(/^@+/, '').toLowerCase();
  const cleanName = String(u.name || cleanUsername || 'Pengguna GMCC').trim();
  const cleanPassword = String(u.password ?? '').trim();
  const cleanEmail = String(u.email || `${cleanUsername || 'user'}@golomori.id`).trim();
  return {
    ...u,
    username: cleanUsername,
    name: cleanName,
    password: cleanPassword,
    email: cleanEmail,
    status: u.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE'
  };
};

function getDeletedUserIds(): Set<string> {
  try {
    const raw = safeGet(KEYS.DELETED_USERS);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

export const markUserDeleted = (userId: string): void => {
  const deleted = getDeletedUserIds();
  deleted.add(userId);
  safeSet(KEYS.DELETED_USERS, JSON.stringify(Array.from(deleted)));
};

export const isUserDeleted = (userId: string): boolean => {
  return getDeletedUserIds().has(userId);
};

export const getStoredUsers = (): UserAccount[] => {
  // Data user & admin terlindungi secara permanen.
  // Hanya menginisialisasi dari INITIAL_USERS sekali saat penyimpanan benar-benar kosong;
  // akun yang telah dihapus oleh Admin TIDAK PERNAH di-inject kembali secara otomatis.
  const raw = safeGet(KEYS.USERS);
  if (!raw) {
    const deletedIds = getDeletedUserIds();
    const initial = INITIAL_USERS.map(normalizeUserAccount).filter(u => !deletedIds.has(u.id));
    saveStoredUsers(initial);
    return initial;
  }
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map(normalizeUserAccount);
    }
  } catch {
    // Fallback below if storage JSON was corrupted
  }
  const deletedIds = getDeletedUserIds();
  const fallback = INITIAL_USERS.map(normalizeUserAccount).filter(u => !deletedIds.has(u.id));
  saveStoredUsers(fallback);
  return fallback;
};

export const saveStoredUsers = (data: UserAccount[]): boolean => {
  const normalized = data.map(normalizeUserAccount);
  if (safeSet(KEYS.USERS, JSON.stringify(normalized))) {
    return true;
  }
  // Fallback if localStorage quota is nearly full: strip oversized base64 images (>40KB) so credentials still save!
  const compacted = normalized.map(u => ({
    ...u,
    signatureUrl: u.signatureUrl && u.signatureUrl.length > 40000 ? undefined : u.signatureUrl,
    avatarUrl: u.avatarUrl && u.avatarUrl.length > 40000 ? undefined : u.avatarUrl
  }));
  return safeSet(KEYS.USERS, JSON.stringify(compacted));
};

export const resetUsersToDefault = (): UserAccount[] => {
  safeSet(KEYS.DELETED_USERS, JSON.stringify([]));
  const normalized = INITIAL_USERS.map(normalizeUserAccount);
  saveStoredUsers(normalized);
  return normalized;
};

export const getStoredDepartments = (): Department[] => getOrInit(KEYS.DEPARTMENTS, INITIAL_DEPARTMENTS);
export const saveStoredDepartments = (data: Department[]) => safeSet(KEYS.DEPARTMENTS, JSON.stringify(data));

export const getStoredCostCenters = (): CostCenter[] => getOrInit(KEYS.COST_CENTERS, INITIAL_COST_CENTERS);
export const saveStoredCostCenters = (data: CostCenter[]) => safeSet(KEYS.COST_CENTERS, JSON.stringify(data));

export const getStoredCOAs = (): ChartOfAccount[] => getAndMergeById(KEYS.COAS, INITIAL_CHART_OF_ACCOUNTS);
export const saveStoredCOAs = (data: ChartOfAccount[]) => safeSet(KEYS.COAS, JSON.stringify(data));

export const getStoredVendors = (): Vendor[] => getAndMergeById(KEYS.VENDORS, INITIAL_VENDORS);
export const saveStoredVendors = (data: Vendor[]) => safeSet(KEYS.VENDORS, JSON.stringify(data));

export const getStoredItems = (): MasterItem[] => getAndMergeById(KEYS.ITEMS, INITIAL_ITEMS);
export const saveStoredItems = (data: MasterItem[]) => safeSet(KEYS.ITEMS, JSON.stringify(data));

export const getStoredPRs = (): PurchaseRequisition[] => getOrInit(KEYS.PRS, INITIAL_PURCHASE_REQUISITIONS);
export const saveStoredPRs = (data: PurchaseRequisition[]) => safeSet(KEYS.PRS, JSON.stringify(data));

export const getStoredPOs = (): PurchaseOrder[] => getOrInit(KEYS.POS, INITIAL_PURCHASE_ORDERS);
export const saveStoredPOs = (data: PurchaseOrder[]) => safeSet(KEYS.POS, JSON.stringify(data));

export const getStoredGRNs = (): GoodsReceipt[] => {
  const list = getOrInit(KEYS.GRNS, INITIAL_GOODS_RECEIPTS);
  if (!Array.isArray(list)) return INITIAL_GOODS_RECEIPTS;
  return list.map(g => ({
    ...g,
    receiptProofImage: g.receiptProofImage ? repairSvgDataUrl(g.receiptProofImage) : g.receiptProofImage,
    receiptProofImages: Array.isArray(g.receiptProofImages)
      ? g.receiptProofImages.map(img => repairSvgDataUrl(img))
      : g.receiptProofImages,
    receiptProofItems: Array.isArray(g.receiptProofItems)
      ? g.receiptProofItems.map(it => ({ ...it, imageUrl: repairSvgDataUrl(it.imageUrl) }))
      : g.receiptProofItems
  }));
};
export const saveStoredGRNs = (data: GoodsReceipt[]) => {
  if (safeSet(KEYS.GRNS, JSON.stringify(data))) return true;
  // Quota fallback: deduplicate redundant image copies so GRN save never silently drops data
  const compacted = data.map(g => {
    const primary = g.receiptProofImage ? repairSvgDataUrl(g.receiptProofImage) : undefined;
    const uniqueImgs = Array.isArray(g.receiptProofImages)
      ? Array.from(new Set(g.receiptProofImages.map(repairSvgDataUrl).filter(Boolean)))
      : undefined;
    const keepImgs = uniqueImgs && uniqueImgs.length > 1 ? uniqueImgs : undefined;
    const keepItems =
      Array.isArray(g.receiptProofItems) &&
      (g.receiptProofItems.length > 1 ||
        (g.receiptProofItems.length === 1 && repairSvgDataUrl(g.receiptProofItems[0].imageUrl) !== primary))
        ? g.receiptProofItems
        : undefined;
    return {
      ...g,
      receiptProofImage: primary,
      receiptProofImages: keepImgs,
      receiptProofItems: keepItems
    };
  });
  return safeSet(KEYS.GRNS, JSON.stringify(compacted));
};

export const getStoredBankAccounts = (): CompanyBankAccount[] => getAndMergeById(KEYS.BANK_ACCOUNTS, INITIAL_COMPANY_BANK_ACCOUNTS);
export const saveStoredBankAccounts = (data: CompanyBankAccount[]) => safeSet(KEYS.BANK_ACCOUNTS, JSON.stringify(data));

export const getStoredFoodFlash = (): FoodFlashRecord[] => getOrInit(KEYS.FOOD_FLASH, INITIAL_FOOD_FLASH);
export const saveStoredFoodFlash = (data: FoodFlashRecord[]) => safeSet(KEYS.FOOD_FLASH, JSON.stringify(data));

export const getStoredAuditLogs = (): AuditLog[] => getOrInit(KEYS.AUDIT_LOGS, INITIAL_AUDIT_LOGS);
export const saveStoredAuditLogs = (data: AuditLog[]) => safeSet(KEYS.AUDIT_LOGS, JSON.stringify(data));

export const getStoredAuthUser = (): UserAccount | null => {
  const item = safeGet(KEYS.AUTH_USER);
  if (!item) return null;
  try {
    return JSON.parse(item);
  } catch {
    return null;
  }
};
export const saveStoredAuthUser = (user: UserAccount | null) => {
  if (user) {
    safeSet(KEYS.AUTH_USER, JSON.stringify(user));
  } else {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(KEYS.AUTH_USER);
      }
    } catch {}
  }
};

export const getStoredGitHubConfig = (): GitHubSyncConfig => {
  const DEFAULT_CONFIG: GitHubSyncConfig = {
    repoName: 'gmcc-procurement-erp',
    username: 'gmccgolomori-sys',
    token: '',
    description: 'GMCC Purchasing, Procurement & Daily Food Flash ERP System (Golo Mori Convention Center by ITDC, Labuan Bajo)',
    isPrivate: false,
    branch: 'main',
    remoteUrl: 'https://github.com/gmccgolomori-sys/gmcc-procurement-erp.git',
    status: 'CONNECTED'
  };
  const config = getOrInit(KEYS.GITHUB_CONFIG, DEFAULT_CONFIG);
  if (!config.username || config.username === 'gmccgolomori') {
    config.username = 'gmccgolomori-sys';
    config.remoteUrl = 'https://github.com/gmccgolomori-sys/gmcc-procurement-erp.git';
  }
  return config;
};
export const saveStoredGitHubConfig = (data: GitHubSyncConfig) => safeSet(KEYS.GITHUB_CONFIG, JSON.stringify(data));

export const getStoredRecipes = (): RecipeCostRecord[] => getOrInit(KEYS.RECIPES, INITIAL_RECIPES);
export const saveStoredRecipes = (data: RecipeCostRecord[]) => safeSet(KEYS.RECIPES, JSON.stringify(data));

export const getStoredPettyCashPeriods = (): PettyCashSettlementPeriod[] => {
  // Purge any legacy cached dummy transaction data from prior keys
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const legacyDummyKeys = [
        'gmcc_erp_prs_v2', 'gmcc_erp_prs_v1',
        'gmcc_erp_pos_v2', 'gmcc_erp_pos_v1',
        'gmcc_erp_grns_v2', 'gmcc_erp_grns_v1',
        'gmcc_erp_food_flash_v2', 'gmcc_erp_food_flash_v1',
        'gmcc_erp_recipes_v2', 'gmcc_erp_recipes_v1',
        'gmcc_erp_petty_cash_v5', 'gmcc_erp_petty_cash_v4', 'gmcc_erp_petty_cash_v3', 'gmcc_erp_petty_cash_v2', 'gmcc_petty_cash_periods'
      ];
      legacyDummyKeys.forEach(k => window.localStorage.removeItem(k));
    }
  } catch {}

  const periods = getOrInit(KEYS.PETTY_CASH, [INITIAL_PETTY_CASH_PERIOD]);
  const safeList = Array.isArray(periods) && periods.length > 0 ? periods : [INITIAL_PETTY_CASH_PERIOD];
  // Clean signatures, repair legacy broken SVG data URLs, strip stray date commas, preserve createdBy
  const sanitizedPeriods = safeList.map(p => ({
    ...p,
    startDate: sanitizeDateString(p.startDate),
    endDate: sanitizeDateString(p.endDate),
    maxLimit: p.maxLimit || 50000000,
    items: deduplicateReceiptProofCopies(
      (Array.isArray(p.items) ? p.items : []).map(it => ({
        ...it,
        date: sanitizeDateString(it.date),
        proofImageUrl: it.proofImageUrl ? repairSvgDataUrl(it.proofImageUrl) : it.proofImageUrl
      }))
    ),
    createdBy: p.createdBy
      ? {
          name: p.createdBy.name,
          title: p.createdBy.title,
          date: sanitizeDateString(p.createdBy.date),
          signatureUrl: p.createdBy.signatureUrl,
          userId: p.createdBy.userId
        }
      : undefined,
    preparedBy: {
      name: p.preparedBy?.name || 'Agus Setiabudi',
      title: p.preparedBy?.title || 'Finance Dept Head',
      date: sanitizeDateString(p.preparedBy?.date) || '',
      signatureUrl: p.preparedBy?.signatureUrl
    },
    approvedBy: {
      name: p.approvedBy?.name || 'Ari Soplanit',
      title: p.approvedBy?.title || 'General Manager',
      date: sanitizeDateString(p.approvedBy?.date) || '',
      signatureUrl: p.approvedBy?.signatureUrl
    },
    checkedBy: undefined // Dihapus sesuai instruksi user
  }));

  return sanitizedPeriods;
};
export const saveStoredPettyCashPeriods = (data: PettyCashSettlementPeriod[]) => {
  const deduplicated = data.map(p => ({
    ...p,
    startDate: sanitizeDateString(p.startDate),
    endDate: sanitizeDateString(p.endDate),
    items: deduplicateReceiptProofCopies(
      (Array.isArray(p.items) ? p.items : []).map(it => ({
        ...it,
        date: sanitizeDateString(it.date)
      }))
    )
  }));
  if (safeSet(KEYS.PETTY_CASH, JSON.stringify(deduplicated))) return true;
  // Secondary quota safeguard: drop secondary multi-photo copies while keeping primary proofImageUrl intact
  const lean = deduplicated.map(p => ({
    ...p,
    items: p.items.map(it => ({
      ...it,
      proofImages: undefined,
      receiptProofItems: undefined
    }))
  }));
  return safeSet(KEYS.PETTY_CASH, JSON.stringify(lean));
};

export const getStoredBillingFiles = (): PettyCashBillingFile[] => {
  const list = getOrInit<PettyCashBillingFile[]>(KEYS.BILLING_FILES, []);
  if (!Array.isArray(list)) return [];
  return list.map(bf => ({
    ...bf,
    startDate: sanitizeDateString(bf.startDate),
    endDate: sanitizeDateString(bf.endDate),
    items: deduplicateReceiptProofCopies(
      (Array.isArray(bf.items) ? bf.items : []).map(it => ({
        ...it,
        date: sanitizeDateString(it.date),
        proofImageUrl: it.proofImageUrl ? repairSvgDataUrl(it.proofImageUrl) : it.proofImageUrl
      }))
    )
  }));
};
export const saveStoredBillingFiles = (data: PettyCashBillingFile[]) => {
  const deduplicated = data.map(bf => ({
    ...bf,
    startDate: sanitizeDateString(bf.startDate),
    endDate: sanitizeDateString(bf.endDate),
    items: deduplicateReceiptProofCopies(
      (Array.isArray(bf.items) ? bf.items : []).map(it => ({
        ...it,
        date: sanitizeDateString(it.date)
      }))
    )
  }));
  if (safeSet(KEYS.BILLING_FILES, JSON.stringify(deduplicated))) return true;
  const lean = deduplicated.map(bf => ({
    ...bf,
    items: bf.items.map(it => ({
      ...it,
      proofImages: undefined,
      receiptProofItems: undefined
    }))
  }));
  return safeSet(KEYS.BILLING_FILES, JSON.stringify(lean));
};

export const getStoredApEntries = (): ApAgingEntry[] => {
  const list = getOrInit<ApAgingEntry[]>(KEYS.AP_ENTRIES, []);
  if (!Array.isArray(list)) return [];
  return list.map(entry => ({
    ...entry,
    transactionDate: sanitizeDateString(entry.transactionDate) || entry.transactionDate,
    dueDate: entry.dueDate ? sanitizeDateString(entry.dueDate) : entry.dueDate,
    settledDate: entry.settledDate ? sanitizeDateString(entry.settledDate) : entry.settledDate,
    proofImage: entry.proofImage ? repairSvgDataUrl(entry.proofImage) : entry.proofImage,
    settlementProofImage: entry.settlementProofImage ? repairSvgDataUrl(entry.settlementProofImage) : entry.settlementProofImage
  }));
};

export const saveStoredApEntries = (data: ApAgingEntry[]): boolean => {
  if (safeSet(KEYS.AP_ENTRIES, JSON.stringify(data))) return true;
  const compacted = data.map(entry => ({
    ...entry,
    proofImage: entry.proofImage && entry.proofImage.length > 80000 ? undefined : entry.proofImage,
    settlementProofImage:
      entry.settlementProofImage && entry.settlementProofImage.length > 80000 ? undefined : entry.settlementProofImage
  }));
  return safeSet(KEYS.AP_ENTRIES, JSON.stringify(compacted));
};

/**
 * Resets ONLY Purchasing (PR, PO), Receiving (GRN), and Petty Cash (Settlement + Billing Files)
 * back to zero along with their transaction document counters, while strictly protecting
 * 100% of Master Data (Items, Vendors, COAs, Cost Centers, Departments, Bank Accounts, Recipes)
 * and System Admin / User accounts.
 */
export const resetPurchasingReceivingAndPettyCashLocal = (): PettyCashSettlementPeriod => {
  const cleanPeriod = createFreshEmptyPettyCashPeriod();
  saveStoredPRs([]);
  saveStoredPOs([]);
  saveStoredGRNs([]);
  saveStoredPettyCashPeriods([cleanPeriod]);
  saveStoredBillingFiles([]);
  resetTransactionDocumentSequences();
  return cleanPeriod;
};

/**
 * Explicitly cleans all dummy transaction data (PR, PO, GRN, Petty Cash, Food Flash, Audit Logs, Billing Files)
 * while strictly protecting all Master Data (Items, Vendors, COAs, Cost Centers, Departments, Bank Accounts)
 * and System Admin / User accounts.
 */
export const purgeAllTransactionDummyData = () => {
  saveStoredPRs([]);
  saveStoredPOs([]);
  saveStoredGRNs([]);
  saveStoredPettyCashPeriods([createFreshEmptyPettyCashPeriod()]);
  saveStoredBillingFiles([]);
  saveStoredApEntries([]);
  saveStoredFoodFlash([]);
  saveStoredAuditLogs([]);
  resetTransactionDocumentSequences();
};
