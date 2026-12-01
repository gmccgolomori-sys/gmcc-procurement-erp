import {
  GoodsReceipt,
  GoodsReceiptItem,
  MasterItem,
  toSafeNumber
} from '../types/procurement';

export interface MasterPriceChange {
  item: MasterItem;
  previousPrice: number;
  nextPrice: number;
}

export interface SyncMasterPriceResult {
  updatedItems: MasterItem[];
  changedItems: MasterPriceChange[];
}

/**
 * Parse tanggal GRN dalam format Indonesia (DD/MM/YYYY [HH.mm.ss | HH:mm:ss] [WITA])
 * maupun ISO (YYYY-MM-DD [HH:mm:ss]) menjadi epoch ms untuk perbandingan kronologis.
 */
export const parseGrnDateMs = (dateStr?: string): number => {
  if (!dateStr) return 0;
  const cleaned = String(dateStr)
    .replace(/\b(WITA|WIB|WIT)\b/gi, '')
    .trim();

  // Format ISO: YYYY-MM-DD [HH[:.]mm[:.]ss]
  const isoMatch = cleaned.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2})[:.](\d{1,2})(?:[:.](\d{1,2}))?)?/
  );
  if (isoMatch) {
    const [, y, m, d, hh = '0', mm = '0', ss = '0'] = isoMatch;
    const ms = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss)
    ).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }

  // Format Indonesia: D/M/YYYY [HH[:.]mm[:.]ss] atau D-M-YYYY
  const idMatch = cleaned.match(
    /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[\s,]+(\d{1,2})[:.](\d{1,2})(?:[:.](\d{1,2}))?)?/
  );
  if (idMatch) {
    const [, d, m, y, hh = '0', mm = '0', ss = '0'] = idMatch;
    const ms = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss)
    ).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }

  const parsed = Date.parse(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Ekstrak epoch ms dari ID GRN (misal "grn-1764580000000") sebagai tie-breaker kronologis.
 */
export const extractGrnIdEpoch = (id?: string): number => {
  if (!id) return 0;
  const match = String(id).match(/(\d{12,15})/);
  return match ? Number(match[1]) : 0;
};

/**
 * Bandingkan kronologi dua GRN (> 0 berarti `a` lebih baru daripada `b`).
 */
export const compareGrnChrono = (a: GoodsReceipt, b: GoodsReceipt): number => {
  const dateDiff = parseGrnDateMs(a.receiptDate) - parseGrnDateMs(b.receiptDate);
  if (dateDiff !== 0) return dateDiff;

  const idDiff = extractGrnIdEpoch(a.id) - extractGrnIdEpoch(b.id);
  if (idDiff !== 0) return idDiff;

  return (a.grnNumber || '').localeCompare(b.grnNumber || '');
};

/**
 * Cocokkan item GRN dengan katalog MasterItem (prioritas exact ID, fallback nama barang).
 */
export const doesGrnItemMatchMaster = (
  grnItem: GoodsReceiptItem,
  masterItem: MasterItem
): boolean => {
  const grnId = (grnItem.itemId || '').trim();
  if (grnId && masterItem.id === grnId) {
    return true;
  }
  const grnName = (grnItem.itemName || '').trim().toLowerCase();
  const masterName = (masterItem.name || '').trim().toLowerCase();
  return Boolean(grnName && masterName && grnName === masterName);
};

/**
 * Memperbarui harga acuan Master Data dari GRN yang baru dibuat atau diperbarui.
 *
 * Aturan Present & Future Only:
 * 1. Hanya mengubah `MasterItem.lastPurchasePrice` (dan alias `lastPrice`) sehingga
 *    hanya berlaku untuk transaksi sekarang & mendatang (present & future).
 * 2. Tidak pernah mengubah harga pada riwayat dokumen lama (PR, PO, GRN, Petty Cash, Food Flash).
 * 3. Jika GRN yang diedit merupakan GRN historis (sudah ada GRN lain yang lebih baru untuk
 *    item yang sama), harga Master Data yang lebih baru TIDAK akan ditimpa mundur.
 */
export const syncMasterItemPricesFromGrn = (
  targetGrn: GoodsReceipt,
  allGrns: GoodsReceipt[],
  currentItems: MasterItem[]
): SyncMasterPriceResult => {
  if (!targetGrn || !Array.isArray(targetGrn.items) || targetGrn.items.length === 0) {
    return { updatedItems: currentItems, changedItems: [] };
  }

  // Kumpulkan harga terbaru per MasterItem dari baris GRN yang diterima (qtyReceived > 0 & unitPriceNota > 0)
  const candidatePricesByMasterId = new Map<string, number>();

  for (const grnItem of targetGrn.items) {
    const qtyRecv = toSafeNumber(grnItem.qtyReceived);
    const unitPrice = Math.round(toSafeNumber(grnItem.unitPriceNota));
    if (qtyRecv <= 0 || unitPrice <= 0) continue;

    const matchedMaster =
      currentItems.find(m => grnItem.itemId && m.id === grnItem.itemId) ||
      currentItems.find(m => doesGrnItemMatchMaster(grnItem, m));

    if (matchedMaster) {
      candidatePricesByMasterId.set(matchedMaster.id, unitPrice);
    }
  }

  if (candidatePricesByMasterId.size === 0) {
    return { updatedItems: currentItems, changedItems: [] };
  }

  const changedItems: MasterPriceChange[] = [];

  const updatedItems = currentItems.map(masterItem => {
    const nextPrice = candidatePricesByMasterId.get(masterItem.id);
    if (nextPrice === undefined) return masterItem;

    // Pastikan tidak ada GRN lain yang lebih baru untuk barang ini (proteksi edit GRN historis)
    const hasNewerGrnForItem = allGrns.some(otherGrn => {
      if (otherGrn.id === targetGrn.id) return false;
      if (compareGrnChrono(otherGrn, targetGrn) <= 0) return false;
      return (otherGrn.items || []).some(
        otherItem =>
          doesGrnItemMatchMaster(otherItem, masterItem) &&
          toSafeNumber(otherItem.qtyReceived) > 0 &&
          toSafeNumber(otherItem.unitPriceNota) > 0
      );
    });

    if (hasNewerGrnForItem) {
      return masterItem;
    }

    const previousPrice = Math.round(
      toSafeNumber(masterItem.lastPurchasePrice || masterItem.lastPrice)
    );

    if (
      previousPrice === nextPrice &&
      Math.round(toSafeNumber(masterItem.lastPrice)) === nextPrice &&
      masterItem.lastPriceUpdatedFromGrn === targetGrn.grnNumber
    ) {
      return masterItem;
    }

    const updatedMaster: MasterItem = {
      ...masterItem,
      lastPurchasePrice: nextPrice,
      lastPrice: nextPrice,
      lastPriceUpdatedAt:
        targetGrn.receiptDate || new Date().toLocaleDateString('id-ID'),
      lastPriceUpdatedFromGrn: targetGrn.grnNumber
    };

    if (previousPrice !== nextPrice) {
      changedItems.push({
        item: updatedMaster,
        previousPrice,
        nextPrice
      });
    }

    return updatedMaster;
  });

  return { updatedItems, changedItems };
};
