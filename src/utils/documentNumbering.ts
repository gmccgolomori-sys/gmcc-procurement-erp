import { formatItdcInvoiceNumber, toRomanMonth } from '../types/procurement';

/**
 * Centralized Monotonic Single-Use Document Numbering Engine for GMCC Procurement ERP
 *
 * Guarantees:
 * 1. Single-use (1x saja): Every allocated document number is permanently recorded and never reused.
 * 2. Zero duplicates: Checks both active records AND historically allocated/deleted numbers.
 * 3. Delete-safe continuation: Deleting a document NEVER resets or decrements the sequence;
 *    the next document strictly continues from the highest/last sequence number ever issued.
 */

export type DocumentSequenceType =
  | 'PR'         // PR/GMCC/YYYY/MM/001
  | 'PO'         // PO/GMCC/YYYY/MM/001
  | 'GRN'        // GRN/GMCC/YYYY/MM/001
  | 'BILLING'    // TAGIHAN/GMCC-PC/YYYY/MM/001
  | 'ITDC_INV'   // INV/GMCC-ITDC/YYYY/ROMAN-001
  | 'JV'         // JV/YYMM/001
  | 'NOTA'       // NOTA/GMCC/YYYYMM/001
  | 'DO'         // DO/GMCC/YYYY/MM/001
  | 'VENDOR_INV' // INV/GMCC/YYYY/MM/001
  | 'TRF'        // TRF/GMCC/YYYY/MM/001
  | 'ADV'        // ADV/GMCC/YYYY/MM/001
  | 'TLG'        // TLG/GMCC/YYYY/MM/001
  | 'RCP'        // RCP-001
  | 'ITM'        // ITM-001
  | 'VND'        // VND-001
  | 'CC'         // CC-001
  | 'COA';       // COA-001

export interface SequenceBucket {
  lastSeq: number;
  usedNumbers: string[];
}

export type SequenceRegistry = Record<string, SequenceBucket>;

const STORAGE_KEY_DOC_SEQUENCES = 'gmcc_erp_doc_sequences_v1';

// In-memory fallback for environments where localStorage is unavailable
let memoryRegistry: SequenceRegistry = {};

function readRegistry(): SequenceRegistry {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY_DOC_SEQUENCES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          memoryRegistry = parsed as SequenceRegistry;
          return memoryRegistry;
        }
      }
    }
  } catch (err) {
    console.warn('Sequence registry read warning:', err);
  }
  return memoryRegistry;
}

function writeRegistry(registry: SequenceRegistry): void {
  memoryRegistry = registry;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY_DOC_SEQUENCES, JSON.stringify(registry));
    }
  } catch (err) {
    console.warn('Sequence registry write warning:', err);
  }
}

export function getSequenceRegistrySnapshot(): SequenceRegistry {
  return { ...readRegistry() };
}

export function mergeSequenceRegistry(remoteRegistry?: SequenceRegistry | null): SequenceRegistry {
  const local = readRegistry();
  if (!remoteRegistry || typeof remoteRegistry !== 'object') return local;
  const merged: SequenceRegistry = { ...local };
  for (const [scopeKey, remoteBucket] of Object.entries(remoteRegistry)) {
    if (!remoteBucket) continue;
    const prev = merged[scopeKey] || { lastSeq: 0, usedNumbers: [] };
    const usedSet = new Set<string>([
      ...(prev.usedNumbers || []).map(n => String(n).trim().toUpperCase()),
      ...(remoteBucket.usedNumbers || []).map(n => String(n).trim().toUpperCase())
    ]);
    merged[scopeKey] = {
      lastSeq: Math.max(prev.lastSeq || 0, remoteBucket.lastSeq || 0),
      usedNumbers: Array.from(usedSet)
    };
  }
  writeRegistry(merged);
  return merged;
}

const TRANSACTION_SEQUENCE_PREFIXES = [
  'PR:',
  'PO:',
  'GRN:',
  'BILLING:',
  'ITDC_INV:',
  'JV:',
  'NOTA:',
  'DO:',
  'VENDOR_INV:',
  'TRF:',
  'ADV:',
  'TLG:'
];

/**
 * Resets ONLY purchasing, receiving, and petty cash transaction document counters back to 0,
 * while strictly preserving all Master Data counters (ITM, VND, COA, CC, RCP).
 */
export function resetTransactionDocumentSequences(sourceRegistry?: SequenceRegistry | null): SequenceRegistry {
  const base = sourceRegistry && typeof sourceRegistry === 'object' ? { ...sourceRegistry } : { ...readRegistry() };
  const cleaned: SequenceRegistry = {};
  for (const [scopeKey, bucket] of Object.entries(base)) {
    const isTxScope = TRANSACTION_SEQUENCE_PREFIXES.some(prefix => scopeKey.startsWith(prefix));
    if (!isTxScope && bucket) {
      cleaned[scopeKey] = bucket;
    }
  }
  writeRegistry(cleaned);
  return cleaned;
}

export function replaceSequenceRegistry(registry?: SequenceRegistry | null): SequenceRegistry {
  const safe = registry && typeof registry === 'object' ? { ...registry } : {};
  writeRegistry(safe);
  return safe;
}

export interface NumberingOptions {
  year?: number;
  month?: number; // 1-12
  date?: Date;
}

function resolveYearMonth(opts?: NumberingOptions): { year: number; month: number } {
  const ref = opts?.date || new Date();
  const year = opts?.year && opts.year > 2000 ? opts.year : ref.getFullYear();
  const month = opts?.month && opts.month >= 1 && opts.month <= 12 ? opts.month : ref.getMonth() + 1;
  return { year, month };
}

function getScopeKey(type: DocumentSequenceType, year: number, month: number): string {
  const mm = String(month).padStart(2, '0');
  switch (type) {
    case 'PR':
    case 'PO':
    case 'GRN':
    case 'BILLING':
    case 'ITDC_INV':
    case 'JV':
    case 'NOTA':
    case 'DO':
    case 'VENDOR_INV':
    case 'TRF':
    case 'ADV':
    case 'TLG':
      return `${type}:${year}-${mm}`;
    case 'RCP':
    case 'ITM':
    case 'VND':
    case 'CC':
    case 'COA':
      return `${type}:GLOBAL`;
  }
}

export function formatDocumentNumber(
  type: DocumentSequenceType,
  seq: number,
  opts?: NumberingOptions
): string {
  const { year, month } = resolveYearMonth(opts);
  const mm = String(month).padStart(2, '0');
  const yy = String(year).slice(-2);
  const seq3 = String(Math.max(1, seq)).padStart(3, '0');

  switch (type) {
    case 'PR':
      return `PR/GMCC/${year}/${mm}/${seq3}`;
    case 'PO':
      return `PO/GMCC/${year}/${mm}/${seq3}`;
    case 'GRN':
      return `GRN/GMCC/${year}/${mm}/${seq3}`;
    case 'BILLING':
      return `TAGIHAN/GMCC-PC/${year}/${mm}/${seq3}`;
    case 'ITDC_INV':
      return formatItdcInvoiceNumber(year, month, seq);
    case 'JV':
      return `JV/${yy}${mm}/${seq3}`;
    case 'NOTA':
      return `NOTA/GMCC/${year}${mm}/${seq3}`;
    case 'DO':
      return `DO/GMCC/${year}/${mm}/${seq3}`;
    case 'VENDOR_INV':
      return `INV/GMCC/${year}/${mm}/${seq3}`;
    case 'TRF':
      return `TRF/GMCC/${year}/${mm}/${seq3}`;
    case 'ADV':
      return `ADV/GMCC/${year}/${mm}/${seq3}`;
    case 'TLG':
      return `TLG/GMCC/${year}/${mm}/${seq3}`;
    case 'RCP':
      return `RCP-${seq3}`;
    case 'ITM':
      return `ITM-${seq3}`;
    case 'VND':
      return `VND-${seq3}`;
    case 'CC':
      return `CC-${seq3}`;
    case 'COA':
      return `COA-${seq3}`;
  }
}

function getExpectedPrefix(type: DocumentSequenceType, year: number, month: number): string {
  const mm = String(month).padStart(2, '0');
  const yy = String(year).slice(-2);
  switch (type) {
    case 'PR':
      return `PR/GMCC/${year}/${mm}/`;
    case 'PO':
      return `PO/GMCC/${year}/${mm}/`;
    case 'GRN':
      return `GRN/GMCC/${year}/${mm}/`;
    case 'BILLING':
      return `TAGIHAN/GMCC-PC/${year}/${mm}/`;
    case 'ITDC_INV':
      return `INV/GMCC-ITDC/${year}/${toRomanMonth(month)}-`;
    case 'JV':
      return `JV/${yy}${mm}/`;
    case 'NOTA':
      return `NOTA/GMCC/${year}${mm}/`;
    case 'DO':
      return `DO/GMCC/${year}/${mm}/`;
    case 'VENDOR_INV':
      return `INV/GMCC/${year}/${mm}/`;
    case 'TRF':
      return `TRF/GMCC/${year}/${mm}/`;
    case 'ADV':
      return `ADV/GMCC/${year}/${mm}/`;
    case 'TLG':
      return `TLG/GMCC/${year}/${mm}/`;
    case 'RCP':
      return 'RCP-';
    case 'ITM':
      return 'ITM-';
    case 'VND':
      return 'VND-';
    case 'CC':
      return 'CC-';
    case 'COA':
      return 'COA-';
  }
}

/**
 * Extracts numeric sequence from a document number belonging to the given type & scope.
 * Also supports extracting trailing numeric sequences from legacy formats (e.g. GMCC-FOO-012 -> 12).
 */
export function extractSequenceNumber(
  docNumber: string,
  type: DocumentSequenceType,
  opts?: NumberingOptions
): number | null {
  const raw = String(docNumber || '').trim().toUpperCase();
  if (!raw) return null;

  const { year, month } = resolveYearMonth(opts);
  const expectedPrefix = getExpectedPrefix(type, year, month).toUpperCase();

  if (raw.startsWith(expectedPrefix)) {
    const tail = raw.slice(expectedPrefix.length);
    if (/^\d+$/.test(tail)) {
      return parseInt(tail, 10);
    }
  }

  // Global prefix types (ITM, VND, CC, COA, RCP) also match any trailing digits with their prefix
  if (type === 'ITM' || type === 'VND' || type === 'CC' || type === 'COA' || type === 'RCP') {
    const m = raw.match(new RegExp(`^${type}[-/](\\d+)$`));
    if (m) return parseInt(m[1], 10);
  }

  return null;
}

/**
 * Infer scope key from an existing document number (used when recording deleted legacy numbers).
 */
function inferScopeFromNumber(type: DocumentSequenceType, docNumber: string, opts?: NumberingOptions): {
  scopeKey: string;
  year: number;
  month: number;
  seq: number | null;
} {
  const raw = String(docNumber || '').trim().toUpperCase();
  const fallback = resolveYearMonth(opts);

  // Match /YYYY/MM/NNN pattern (PR, PO, GRN, BILLING, DO, VENDOR_INV, TRF)
  const slashYm = raw.match(/\/(\d{4})\/(\d{2})\/(\d+)$/);
  if (slashYm) {
    const y = parseInt(slashYm[1], 10);
    const m = parseInt(slashYm[2], 10);
    const s = parseInt(slashYm[3], 10);
    if (m >= 1 && m <= 12) {
      return { scopeKey: getScopeKey(type, y, m), year: y, month: m, seq: s };
    }
  }

  // Match ITDC Invoice INV/GMCC-ITDC/YYYY/ROMAN-NNN
  const itdcMatch = raw.match(/^INV\/GMCC-ITDC\/(\d{4})\/([IVX]+)-(\d+)$/);
  if (itdcMatch && type === 'ITDC_INV') {
    const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
    const y = parseInt(itdcMatch[1], 10);
    const mIdx = romans.indexOf(itdcMatch[2]);
    const m = mIdx >= 0 ? mIdx + 1 : fallback.month;
    const s = parseInt(itdcMatch[3], 10);
    return { scopeKey: getScopeKey(type, y, m), year: y, month: m, seq: s };
  }

  // Match JV/YYMM/NNN
  const jvMatch = raw.match(/^JV\/(\d{2})(\d{2})\/(\d+)$/);
  if (jvMatch && type === 'JV') {
    const y = 2000 + parseInt(jvMatch[1], 10);
    const m = parseInt(jvMatch[2], 10);
    const s = parseInt(jvMatch[3], 10);
    if (m >= 1 && m <= 12) {
      return { scopeKey: getScopeKey(type, y, m), year: y, month: m, seq: s };
    }
  }

  // Match NOTA/GMCC/YYYYMM/NNN
  const notaMatch = raw.match(/^NOTA\/GMCC\/(\d{4})(\d{2})\/(\d+)$/);
  if (notaMatch && type === 'NOTA') {
    const y = parseInt(notaMatch[1], 10);
    const m = parseInt(notaMatch[2], 10);
    const s = parseInt(notaMatch[3], 10);
    if (m >= 1 && m <= 12) {
      return { scopeKey: getScopeKey(type, y, m), year: y, month: m, seq: s };
    }
  }

  const seq = extractSequenceNumber(raw, type, { year: fallback.year, month: fallback.month });
  return {
    scopeKey: getScopeKey(type, fallback.year, fallback.month),
    year: fallback.year,
    month: fallback.month,
    seq
  };
}

function computeNextCandidate(
  type: DocumentSequenceType,
  existingNumbers: Array<string | undefined | null>,
  opts?: NumberingOptions
): { scopeKey: string; seq: number; formatted: string; registry: SequenceRegistry } {
  const { year, month } = resolveYearMonth(opts);
  const scopeKey = getScopeKey(type, year, month);
  const registry = readRegistry();
  const bucket: SequenceBucket = registry[scopeKey] || { lastSeq: 0, usedNumbers: [] };

  const normalizedExisting = new Set<string>();
  let maxSeq = bucket.lastSeq || 0;

  for (const num of existingNumbers) {
    const clean = String(num || '').trim().toUpperCase();
    if (!clean) continue;
    normalizedExisting.add(clean);
    const parsedSeq = extractSequenceNumber(clean, type, { year, month });
    if (parsedSeq !== null && parsedSeq > maxSeq) {
      maxSeq = parsedSeq;
    }
  }

  const usedSet = new Set<string>((bucket.usedNumbers || []).map(n => String(n).trim().toUpperCase()));
  for (const used of usedSet) {
    const parsedSeq = extractSequenceNumber(used, type, { year, month });
    if (parsedSeq !== null && parsedSeq > maxSeq) {
      maxSeq = parsedSeq;
    }
  }

  let nextSeq = maxSeq + 1;
  let formatted = formatDocumentNumber(type, nextSeq, { year, month });
  let guard = 0;

  while (
    (normalizedExisting.has(formatted.toUpperCase()) || usedSet.has(formatted.toUpperCase())) &&
    guard < 10000
  ) {
    nextSeq += 1;
    formatted = formatDocumentNumber(type, nextSeq, { year, month });
    guard += 1;
  }

  return { scopeKey, seq: nextSeq, formatted, registry };
}

/**
 * Non-mutating preview of the next unique sequential document number.
 * Safe to call inside render / useMemo without consuming a sequence slot.
 */
export function previewNextDocumentNumber(
  type: DocumentSequenceType,
  existingNumbers: Array<string | undefined | null> = [],
  opts?: NumberingOptions
): string {
  return computeNextCandidate(type, existingNumbers, opts).formatted;
}

/**
 * Atomically allocates and permanently consumes the next unique sequential document number.
 * Guarantees 1x single-use and zero duplicates across active & deleted records.
 */
export function allocateDocumentNumber(
  type: DocumentSequenceType,
  existingNumbers: Array<string | undefined | null> = [],
  opts?: NumberingOptions
): string {
  const { scopeKey, seq, formatted, registry } = computeNextCandidate(type, existingNumbers, opts);
  const prevBucket = registry[scopeKey] || { lastSeq: 0, usedNumbers: [] };
  const normalized = formatted.toUpperCase();
  const usedNumbers = prevBucket.usedNumbers.includes(normalized)
    ? prevBucket.usedNumbers
    : [...prevBucket.usedNumbers, normalized];

  registry[scopeKey] = {
    lastSeq: Math.max(prevBucket.lastSeq || 0, seq),
    usedNumbers
  };
  writeRegistry(registry);

  return formatted;
}

/**
 * Permanently records a document number as used (called when saving manual numbers
 * OR right before deleting any document so its sequence is never reused).
 */
export function recordUsedDocumentNumber(
  type: DocumentSequenceType,
  docNumber?: string | null,
  opts?: NumberingOptions
): void {
  const clean = String(docNumber || '').trim().toUpperCase();
  if (!clean) return;

  const registry = readRegistry();
  const inferred = inferScopeFromNumber(type, clean, opts);
  const prevBucket = registry[inferred.scopeKey] || { lastSeq: 0, usedNumbers: [] };

  const usedNumbers = prevBucket.usedNumbers.includes(clean)
    ? prevBucket.usedNumbers
    : [...prevBucket.usedNumbers, clean];

  registry[inferred.scopeKey] = {
    lastSeq: Math.max(prevBucket.lastSeq || 0, inferred.seq || 0),
    usedNumbers
  };

  writeRegistry(registry);
}

/**
 * Checks whether a document number has already been used (active or historically deleted).
 */
export function isDocumentNumberUsed(
  type: DocumentSequenceType,
  docNumber: string,
  existingNumbers: Array<string | undefined | null> = [],
  opts?: NumberingOptions
): boolean {
  const clean = String(docNumber || '').trim().toUpperCase();
  if (!clean) return false;

  if (existingNumbers.some(n => String(n || '').trim().toUpperCase() === clean)) {
    return true;
  }

  const registry = readRegistry();
  const inferred = inferScopeFromNumber(type, clean, opts);
  const bucket = registry[inferred.scopeKey];
  if (bucket?.usedNumbers?.some(n => String(n).trim().toUpperCase() === clean)) {
    return true;
  }

  // Also check across all buckets of the same document type
  for (const [k, b] of Object.entries(registry)) {
    if (k.startsWith(`${type}:`) && b?.usedNumbers?.some(n => String(n).trim().toUpperCase() === clean)) {
      return true;
    }
  }

  return false;
}

/**
 * Ensures a document number about to be saved is strictly unique & single-use.
 * If the proposed number is empty or already exists/was previously used, allocates a fresh one.
 * Otherwise records the proposed number permanently in the registry.
 */
export function ensureUniqueDocumentNumber(
  type: DocumentSequenceType,
  proposedNumber: string | undefined | null,
  existingNumbers: Array<string | undefined | null> = [],
  opts?: NumberingOptions
): string {
  const clean = String(proposedNumber || '').trim();
  if (!clean || isDocumentNumberUsed(type, clean, existingNumbers, opts)) {
    return allocateDocumentNumber(type, existingNumbers, opts);
  }
  recordUsedDocumentNumber(type, clean, opts);
  return clean;
}
