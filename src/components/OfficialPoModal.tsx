import React, { useMemo, useState } from 'react';
import {
  PurchaseOrder,
  UserAccount,
  Vendor,
  GoodsReceipt,
  PettyCashSettlementPeriod,
  PettyCashBillingFile,
  findFinanceDeptHeadUser,
  isFinanceDeptHead,
  resolveVendorContact,
  toSafeNumber,
  resolveLineUnitPrice
} from '../types/procurement';
import { OFFICIAL_GMCC_ADDRESS, SAMPLE_SIGNATURES } from '../data/procurementMock';
import { generateReceiptSvg } from '../data/pettyCashMock';
import { GMCC_LOGO_DARK } from '../data/gmccLogo';
import { X, Building2, Printer, CheckCircle, Receipt } from 'lucide-react';
import { getSpecimenSignature } from '../utils/signatureUtils';
import { resolveReceiptImageSrc, sanitizeDateString } from '../utils/imageOptimizer';

interface OfficialPoModalProps {
  po: PurchaseOrder;
  onClose: () => void;
  users?: UserAccount[];
  vendors?: Vendor[];
  grns?: GoodsReceipt[];
  pettyCashPeriods?: PettyCashSettlementPeriod[];
  billingFiles?: PettyCashBillingFile[];
}

interface PoLinkedReceiptItem {
  key: string;
  index: number;
  date: string;
  receiptNumber: string;
  description: string;
  caption?: string;
  vendorName: string;
  department: string;
  glAccountCode: string;
  coaName?: string;
  amount: number;
  paidBy?: string;
  refCode: string;
  statusLabel: string;
  imageUrl: string;
}

const escapeHtml = (value?: string | number | null): string => {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

export const OfficialPoModal: React.FC<OfficialPoModalProps> = ({
  po,
  onClose,
  users = [],
  vendors = [],
  grns = [],
  pettyCashPeriods = [],
  billingFiles = []
}) => {
  const [includeReceiptAppendix, setIncludeReceiptAppendix] = useState(true);

  const formatRupiah = (val?: number | string) => {
    const num = toSafeNumber(val);
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(num);
  };

  // Resolve live Master Data vendor details (eliminates stale/hardcoded vendor address & phone)
  const vendorInfo = useMemo(
    () =>
      resolveVendorContact(vendors, {
        vendorId: po.vendorId,
        vendorName: po.vendorName,
        fallbackAddress: po.vendorAddress,
        fallbackPhone: po.vendorPhone
      }),
    [vendors, po.vendorId, po.vendorName, po.vendorAddress, po.vendorPhone]
  );

  const poCostCenter = (
    po.costCenterName ||
    (po.items?.[0] as any)?.costCenterName ||
    po.department ||
    '-'
  ).trim();

  // Resolve authorized signatures (strictly ensuring Dept Head Finance is Arya, never Purchasing)
  const officialFinanceHead = findFinanceDeptHeadUser(users);
  const reqName = po.signatures.requestor?.name || 'Ignatius Riky (Head Chef)';
  const purName = po.signatures.purchasingOfficer?.name || 'Maria Eva';

  const storedFinName = (po.signatures.financeManager?.name || '').trim();
  const storedFinUser = storedFinName
    ? users.find(u => u.name.trim().toLowerCase() === storedFinName.toLowerCase())
    : undefined;
  const isStoredFinInvalid =
    !storedFinName ||
    (storedFinUser && !isFinanceDeptHead(storedFinUser)) ||
    (storedFinName.toLowerCase() === purName.trim().toLowerCase() && Boolean(officialFinanceHead));

  const finName = isStoredFinInvalid
    ? (officialFinanceHead?.name || 'I Made Arya Dwi Semara Putra')
    : storedFinName;
  const gmName = po.signatures.generalManager?.name || 'Ari Soplanit';

  const reqUser = users.find(u => u.name.trim().toLowerCase() === reqName.trim().toLowerCase());
  const purUser = users.find(u => u.name.trim().toLowerCase() === purName.trim().toLowerCase());
  const gmUser = users.find(u => u.name.trim().toLowerCase() === gmName.trim().toLowerCase());

  const reqSig = reqUser?.signatureUrl || po.signatures.requestor?.signatureUrl || getSpecimenSignature(users, { name: reqName }, SAMPLE_SIGNATURES.CHEF);
  const purSig = purUser?.signatureUrl || po.signatures.purchasingOfficer?.signatureUrl || getSpecimenSignature(users, { name: purName, role: 'PURCHASING' }, SAMPLE_SIGNATURES.PURCHASING);
  const finSig = isStoredFinInvalid
    ? (officialFinanceHead?.signatureUrl || getSpecimenSignature(users, { name: finName, role: 'FINANCE_DEPT_HEAD' }, SAMPLE_SIGNATURES.FINANCE))
    : (storedFinUser?.signatureUrl || po.signatures.financeManager?.signatureUrl || getSpecimenSignature(users, { name: finName, role: 'FINANCE_DEPT_HEAD' }, SAMPLE_SIGNATURES.FINANCE));
  const gmSig = gmUser?.signatureUrl || po.signatures.generalManager?.signatureUrl || getSpecimenSignature(users, { name: gmName, role: 'GM' }, SAMPLE_SIGNATURES.ARI_GM);

  // Collect ALL linked receipts/notas for this PO from GRNs, Petty Cash Settlement, and Billing Files
  const linkedReceipts = useMemo<PoLinkedReceiptItem[]>(() => {
    const items: PoLinkedReceiptItem[] = [];
    const seenImageUrls = new Set<string>();

    const matchingPettyItems = [
      ...pettyCashPeriods.flatMap(p => p.items || []),
      ...billingFiles.flatMap(b => b.items || [])
    ].filter(it => it.poNumber && it.poNumber === po.poNumber);

    const matchingGrns = grns.filter(g => g.poId === po.id || g.poNumber === po.poNumber);

    const pushReceipt = (entry: Omit<PoLinkedReceiptItem, 'index'>) => {
      const normalizedUrl = resolveReceiptImageSrc(entry.imageUrl);
      if (!normalizedUrl) return;
      if (seenImageUrls.has(normalizedUrl)) return;
      seenImageUrls.add(normalizedUrl);
      items.push({
        ...entry,
        imageUrl: normalizedUrl,
        index: items.length + 1
      });
    };

    // 1. Expand all receipt photos from linked GRNs
    matchingGrns.forEach((grn, grnIdx) => {
      const cleanDate = sanitizeDateString(grn.receiptDate)?.split(' ')[0] || po.orderDate;
      const pettyRef = matchingPettyItems.find(it => it.grnNumber === grn.grnNumber) || matchingPettyItems[0];
      const baseDesc =
        pettyRef?.description ||
        `Penerimaan Barang ${po.poNumber}: ${grn.items.map(i => i.itemName).slice(0, 3).join(', ')}`;
      const baseGlCode = pettyRef?.glAccountCode || po.coaCode || '-';
      const baseCoa = pettyRef?.coaName || grn.coaName || po.coaName;
      const baseDept = pettyRef?.department || grn.costCenterName || po.costCenterName || po.department;
      const baseStatus = grn.paymentStatus === 'UNPAID_AP' ? 'AP TEMPO' : 'LUNAS';
      const fallbackSvg = () =>
        generateReceiptSvg(
          vendorInfo.name !== '-' ? vendorInfo.name : grn.vendorName,
          grn.receiptProofNumber || grn.deliveryOrderNumber || 'NOTA',
          cleanDate,
          grn.totalInvoiceAudited || po.grandTotal,
          baseDesc
        );

      if (grn.receiptProofItems && grn.receiptProofItems.length > 0) {
        grn.receiptProofItems.forEach((p, idx) => {
          pushReceipt({
            key: `grn-${grn.id}-pi-${p.id || idx}`,
            date: cleanDate,
            receiptNumber: p.proofNumber || `${grn.receiptProofNumber || grn.deliveryOrderNumber || 'NOTA'}-${String(idx + 1).padStart(2, '0')}`,
            description: baseDesc,
            caption: p.caption || `Nota Fisik #${idx + 1}`,
            vendorName: vendorInfo.name !== '-' ? vendorInfo.name : grn.vendorName,
            department: baseDept,
            glAccountCode: baseGlCode,
            coaName: baseCoa,
            amount: typeof p.amount === 'number' && p.amount > 0 ? p.amount : (grn.receiptProofItems!.length === 1 ? grn.totalInvoiceAudited : 0),
            paidBy: pettyRef?.paidBy || grn.receivedBy,
            refCode: pettyRef?.jvNumber || grn.grnNumber,
            statusLabel: baseStatus,
            imageUrl: resolveReceiptImageSrc(p.imageUrl, fallbackSvg)
          });
        });
      }

      if (grn.receiptProofImages && grn.receiptProofImages.length > 0) {
        grn.receiptProofImages.forEach((img, idx) => {
          pushReceipt({
            key: `grn-${grn.id}-img-${idx}`,
            date: cleanDate,
            receiptNumber:
              grn.receiptProofImages!.length > 1
                ? `${grn.receiptProofNumber || grn.deliveryOrderNumber || 'NOTA'}-${String(idx + 1).padStart(2, '0')}`
                : grn.receiptProofNumber || grn.deliveryOrderNumber || 'NOTA',
            description: baseDesc,
            caption: `Bukti Nota #${idx + 1}`,
            vendorName: vendorInfo.name !== '-' ? vendorInfo.name : grn.vendorName,
            department: baseDept,
            glAccountCode: baseGlCode,
            coaName: baseCoa,
            amount: grn.receiptProofImages!.length === 1 ? grn.totalInvoiceAudited : 0,
            paidBy: pettyRef?.paidBy || grn.receivedBy,
            refCode: pettyRef?.jvNumber || grn.grnNumber,
            statusLabel: baseStatus,
            imageUrl: resolveReceiptImageSrc(img, fallbackSvg)
          });
        });
      }

      if (grn.receiptProofImage) {
        pushReceipt({
          key: `grn-${grn.id}-main-${grnIdx}`,
          date: cleanDate,
          receiptNumber: grn.receiptProofNumber || grn.deliveryOrderNumber || grn.grnNumber,
          description: baseDesc,
          vendorName: vendorInfo.name !== '-' ? vendorInfo.name : grn.vendorName,
          department: baseDept,
          glAccountCode: baseGlCode,
          coaName: baseCoa,
          amount: grn.totalInvoiceAudited,
          paidBy: pettyRef?.paidBy || grn.receivedBy,
          refCode: pettyRef?.jvNumber || grn.grnNumber,
          statusLabel: baseStatus,
          imageUrl: resolveReceiptImageSrc(grn.receiptProofImage, fallbackSvg)
        });
      }
    });

    // 2. Include any additional receipts stored directly on Petty Cash / Billing items for this PO
    matchingPettyItems.forEach((pcItem, pcIdx) => {
      const cleanDate = sanitizeDateString(pcItem.date) || po.orderDate;
      const fallbackSvg = () =>
        generateReceiptSvg(
          pcItem.vendorName || vendorInfo.name,
          pcItem.receiptNumber || 'NOTA',
          cleanDate,
          pcItem.amount || po.grandTotal,
          pcItem.description || po.poNumber
        );

      if (pcItem.receiptProofItems && pcItem.receiptProofItems.length > 0) {
        pcItem.receiptProofItems.forEach((p, idx) => {
          pushReceipt({
            key: `pc-${pcItem.id}-pi-${p.id || idx}`,
            date: cleanDate,
            receiptNumber: p.proofNumber || pcItem.receiptNumber || `NOTA-${idx + 1}`,
            description: pcItem.description,
            caption: p.caption,
            vendorName: pcItem.vendorName || vendorInfo.name,
            department: pcItem.department || po.department,
            glAccountCode: pcItem.glAccountCode || po.coaCode || '-',
            coaName: pcItem.coaName || po.coaName,
            amount: typeof p.amount === 'number' && p.amount > 0 ? p.amount : (pcItem.receiptProofItems!.length === 1 ? pcItem.amount : 0),
            paidBy: pcItem.paidBy,
            refCode: pcItem.jvNumber || pcItem.grnNumber || po.poNumber,
            statusLabel: 'LUNAS',
            imageUrl: resolveReceiptImageSrc(p.imageUrl, fallbackSvg)
          });
        });
      }

      if (pcItem.proofImages && pcItem.proofImages.length > 0) {
        pcItem.proofImages.forEach((img, idx) => {
          pushReceipt({
            key: `pc-${pcItem.id}-img-${idx}`,
            date: cleanDate,
            receiptNumber: `${pcItem.receiptNumber || 'NOTA'}-${String(idx + 1).padStart(2, '0')}`,
            description: pcItem.description,
            vendorName: pcItem.vendorName || vendorInfo.name,
            department: pcItem.department || po.department,
            glAccountCode: pcItem.glAccountCode || po.coaCode || '-',
            coaName: pcItem.coaName || po.coaName,
            amount: pcItem.proofImages!.length === 1 ? pcItem.amount : 0,
            paidBy: pcItem.paidBy,
            refCode: pcItem.jvNumber || pcItem.grnNumber || po.poNumber,
            statusLabel: 'LUNAS',
            imageUrl: resolveReceiptImageSrc(img, fallbackSvg)
          });
        });
      }

      if (pcItem.proofImageUrl) {
        pushReceipt({
          key: `pc-${pcItem.id}-main-${pcIdx}`,
          date: cleanDate,
          receiptNumber: pcItem.receiptNumber || 'NOTA',
          description: pcItem.description,
          vendorName: pcItem.vendorName || vendorInfo.name,
          department: pcItem.department || po.department,
          glAccountCode: pcItem.glAccountCode || po.coaCode || '-',
          coaName: pcItem.coaName || po.coaName,
          amount: pcItem.amount,
          paidBy: pcItem.paidBy,
          refCode: pcItem.jvNumber || pcItem.grnNumber || po.poNumber,
          statusLabel: 'LUNAS',
          imageUrl: resolveReceiptImageSrc(pcItem.proofImageUrl, fallbackSvg)
        });
      }
    });

    return items;
  }, [grns, pettyCashPeriods, billingFiles, po.id, po.poNumber, po.orderDate, po.grandTotal, po.coaCode, po.coaName, po.costCenterName, po.department, vendorInfo.name]);

  const linkedGrnAuditedTotal = useMemo(() => {
    const matchingGrns = grns.filter(g => g.poId === po.id || g.poNumber === po.poNumber);
    if (matchingGrns.length > 0) {
      return matchingGrns.reduce((sum, g) => sum + (Number(g.totalInvoiceAudited) || 0), 0);
    }
    return po.grandTotal;
  }, [grns, po.id, po.poNumber, po.grandTotal]);

  const handlePrint = () => {
    const printIframe = document.createElement('iframe');
    printIframe.style.position = 'fixed';
    printIframe.style.right = '0';
    printIframe.style.bottom = '0';
    printIframe.style.width = '0';
    printIframe.style.height = '0';
    printIframe.style.border = '0';
    document.body.appendChild(printIframe);

    const doc = printIframe.contentWindow?.document;
    if (doc) {
      doc.open();

      const itemsRowsHtml = po.items.map((item, idx) => {
        const qty = toSafeNumber(item.quantityOrdered);
        const effectiveUnitPrice = resolveLineUnitPrice(item.unitPrice, item.totalPrice, qty);
        const effectiveTotalPrice = toSafeNumber(item.totalPrice) || qty * effectiveUnitPrice;
        return `
        <tr style="border-bottom: 1px solid #cbd5e1; page-break-inside: avoid;">
          <td style="padding: 6px 8px; text-align: center; font-family: monospace; font-weight: bold; color: #475569; border-right: 1px solid #e2e8f0; width: 32px;">${idx + 1}</td>
          <td style="padding: 6px 8px; border-right: 1px solid #e2e8f0;">
            <div style="font-weight: 800; font-size: 11px; color: #0f172a;">${escapeHtml(item.itemName)}</div>
            ${item.specification ? `<div style="font-size: 9px; color: #475569; margin-top: 2px; line-height: 1.25;">Spesifikasi: ${escapeHtml(item.specification)}</div>` : ''}
          </td>
          <td style="padding: 6px 8px; text-align: center; color: #334155; font-weight: 600; border-right: 1px solid #e2e8f0; width: 55px;">${escapeHtml(item.unit)}</td>
          <td style="padding: 6px 8px; text-align: center; font-family: monospace; font-weight: 800; color: #0f172a; border-right: 1px solid #e2e8f0; width: 45px;">${qty}</td>
          <td style="padding: 6px 8px; text-align: right; font-family: monospace; color: #334155; border-right: 1px solid #e2e8f0; width: 95px;">${formatRupiah(effectiveUnitPrice)}</td>
          <td style="padding: 6px 8px; text-align: right; font-family: monospace; font-weight: 800; color: #0f172a; width: 110px;">${formatRupiah(effectiveTotalPrice)}</td>
        </tr>
      `;
      }).join('');

      const taxSectionHtml = po.taxPpn && po.taxPpn > 0 ? `
        <tr>
          <td style="padding: 3px 6px; color: #475569;">PPN (11% PKP):</td>
          <td style="padding: 3px 6px; text-align: right; font-family: monospace; font-weight: bold; color: #0f172a;">${formatRupiah(po.taxPpn)}</td>
        </tr>
      ` : '';

      const receiptListTableHtml = linkedReceipts.length > 0 ? `
        <div style="margin-top: 10px; margin-bottom: 10px; page-break-inside: avoid;">
          <div style="font-size: 9px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.6px; color: #0f172a; margin-bottom: 4px; display: flex; justify-content: space-between;">
            <span>DAFTAR NOTA &amp; BUKTI PENGELUARAN TERKAIT PO (SESUAI PETTY CASH)</span>
            <span style="font-family: monospace; color: #0369a1;">${linkedReceipts.length} Nota • Total Audit: ${formatRupiah(linkedGrnAuditedTotal)}</span>
          </div>
          <table style="width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1; font-size: 8.5px;">
            <thead>
              <tr style="background-color: #f1f5f9; border-bottom: 1.5px solid #0f172a;">
                <th style="padding: 4px 6px; text-align: center; border-right: 1px solid #cbd5e1; width: 28px;">NO</th>
                <th style="padding: 4px 6px; text-align: center; border-right: 1px solid #cbd5e1; width: 66px;">TANGGAL</th>
                <th style="padding: 4px 6px; text-align: left; border-right: 1px solid #cbd5e1; width: 110px;">NO. NOTA / REF</th>
                <th style="padding: 4px 6px; text-align: left; border-right: 1px solid #cbd5e1;">KETERANGAN / CATATAN NOTA</th>
                <th style="padding: 4px 6px; text-align: center; border-right: 1px solid #cbd5e1; width: 66px;">AKUN</th>
                <th style="padding: 4px 6px; text-align: right; border-right: 1px solid #cbd5e1; width: 88px;">NILAI (IDR)</th>
                <th style="padding: 4px 6px; text-align: center; width: 58px;">STATUS</th>
              </tr>
            </thead>
            <tbody>
              ${linkedReceipts.map(r => `
                <tr style="border-bottom: 1px solid #e2e8f0;">
                  <td style="padding: 4px 6px; text-align: center; font-family: monospace; font-weight: bold; border-right: 1px solid #e2e8f0;">#${r.index}</td>
                  <td style="padding: 4px 6px; text-align: center; font-family: monospace; border-right: 1px solid #e2e8f0;">${escapeHtml(r.date)}</td>
                  <td style="padding: 4px 6px; font-family: monospace; font-weight: bold; color: #0f172a; border-right: 1px solid #e2e8f0;">${escapeHtml(r.receiptNumber)}</td>
                  <td style="padding: 4px 6px; border-right: 1px solid #e2e8f0;">
                    <span style="font-weight: 700; color: #0f172a;">${escapeHtml(r.caption || r.description)}</span>
                    ${r.caption ? `<span style="color: #64748b;"> — ${escapeHtml(r.description)}</span>` : ''}
                  </td>
                  <td style="padding: 4px 6px; text-align: center; font-family: monospace; border-right: 1px solid #e2e8f0;">${escapeHtml(r.glAccountCode)}</td>
                  <td style="padding: 4px 6px; text-align: right; font-family: monospace; font-weight: bold; border-right: 1px solid #e2e8f0;">${r.amount > 0 ? formatRupiah(r.amount) : 'Gabungan'}</td>
                  <td style="padding: 4px 6px; text-align: center; font-weight: 800; color: #047857;">${escapeHtml(r.statusLabel)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '';

      const receiptAppendixHtml = includeReceiptAppendix && linkedReceipts.length > 0 ? `
        <div style="page-break-before: always; break-before: page; padding-top: 4px;">
          <table style="width: 100%; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; border-collapse: collapse;">
            <tr>
              <td style="vertical-align: middle; width: 70px; padding-right: 10px;">
                <img src="${GMCC_LOGO_DARK}" style="height: 36px; width: auto; object-fit: contain; display: block;" alt="GMCC Logo" />
              </td>
              <td style="vertical-align: middle;">
                <div style="font-size: 12px; font-weight: 900; text-transform: uppercase; color: #0f172a;">
                  LAMPIRAN BUKTI FISIK NOTA, KWITANSI &amp; STRUK PENGELUARAN
                </div>
                <div style="font-size: 8.5px; color: #475569; margin-top: 2px;">
                  GOLO MORI CONVENTION CENTER • Ref PO: ${escapeHtml(po.poNumber)} • Vendor: ${escapeHtml(vendorInfo.name)}
                </div>
              </td>
              <td style="vertical-align: middle; text-align: right; width: 190px;">
                <div style="display: inline-block; background: #0f172a; color: #ffffff; font-family: monospace; font-size: 8.5px; font-weight: 800; padding: 3px 7px; border-radius: 4px;">
                  TOTAL ${linkedReceipts.length} NOTA
                </div>
                <div style="font-size: 8.5px; font-family: monospace; font-weight: bold; color: #047857; margin-top: 3px;">
                  Nilai: ${formatRupiah(linkedGrnAuditedTotal)}
                </div>
              </td>
            </tr>
          </table>

          <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; width: 100%;">
            ${linkedReceipts.map(r => `
              <div style="border: 1.5px solid #0f172a; border-radius: 8px; overflow: hidden; background: #ffffff; page-break-inside: avoid; break-inside: avoid; display: flex; flex-direction: column; justify-content: space-between;">
                <div style="background: #0f172a; color: #ffffff; padding: 4px 8px; display: flex; justify-content: space-between; align-items: center; font-size: 9px;">
                  <div style="display: flex; align-items: center; gap: 5px; min-width: 0;">
                    <span style="background: #22d3ee; color: #0f172a; font-weight: 900; padding: 1px 5px; border-radius: 3px; font-family: monospace;">#${r.index}</span>
                    <span style="font-family: monospace; font-weight: 700; color: #bae6fd; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(r.receiptNumber)}</span>
                  </div>
                  <span style="font-family: monospace; font-weight: 900; color: #fde047; flex-shrink: 0;">${r.amount > 0 ? formatRupiah(r.amount) : formatRupiah(linkedGrnAuditedTotal)}</span>
                </div>
                <div style="background: #f8fafc; border-bottom: 1px solid #e2e8f0; padding: 3px 8px; display: flex; justify-content: space-between; font-size: 8px; color: #334155;">
                  <span>Tgl: <b style="font-family: monospace;">${escapeHtml(r.date)}</b> • ${escapeHtml(r.vendorName)}</span>
                  <span style="font-weight: 700; text-transform: uppercase;">${escapeHtml(r.department)} | ${escapeHtml(r.glAccountCode)}</span>
                </div>
                <div style="height: 160px; max-height: 160px; background: #f8fafc; display: flex; align-items: center; justify-content: center; padding: 5px; overflow: hidden;">
                  <img src="${r.imageUrl}" alt="Nota #${r.index}" style="max-height: 150px; max-width: 100%; object-fit: contain;" />
                </div>
                <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 4px 8px; display: flex; justify-content: space-between; align-items: center; font-size: 8px; color: #475569;">
                  <div style="max-width: 78%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                    <b style="color: #0f172a;">${escapeHtml(r.caption || r.description)}</b>
                    <div style="font-size: 7.5px; color: #64748b; font-family: monospace;">PIC: ${escapeHtml(r.paidBy || '-')} • Ref: ${escapeHtml(r.refCode)}</div>
                  </div>
                  <span style="font-weight: 800; color: #047857; background: #ecfdf5; border: 1px solid #a7f3d0; padding: 1px 5px; border-radius: 3px;">${escapeHtml(r.statusLabel)}</span>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : '';

      doc.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>PO_${po.poNumber.replace(/[\/\\]/g, '_')}</title>
            <meta charset="utf-8">
            <style>
              @page {
                size: A4 portrait;
                margin: 8mm 10mm;
              }
              * {
                box-sizing: border-box;
                margin: 0;
                padding: 0;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
                color: #0f172a;
              }
              body {
                background: #ffffff;
                padding: 6px 8px;
                font-size: 10px;
                line-height: 1.3;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .po-sheet {
                width: 100%;
                max-width: 100%;
                margin: 0 auto;
              }
            </style>
          </head>
          <body>
            <div class="po-sheet">
              <!-- HEADER TABLE -->
              <table style="width: 100%; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; border-collapse: collapse;">
                <tr>
                  <td style="vertical-align: middle; width: 75px; padding-right: 12px;">
                    <img src="${GMCC_LOGO_DARK}" style="height: 48px; width: auto; object-fit: contain; display: block;" alt="GMCC Logo" />
                  </td>
                  <td style="vertical-align: middle;">
                    <div style="font-size: 15px; font-weight: 900; letter-spacing: -0.3px; text-transform: uppercase; color: #0f172a; line-height: 1.1;">
                      GOLO MORI CONVENTION CENTER
                    </div>
                    <div style="font-size: 9.5px; font-weight: 600; color: #475569; margin-top: 2px;">
                      Kawasan Pariwisata The Golo Mori by ITDC, Labuan Bajo, NTT 86763
                    </div>
                    <div style="font-size: 8.5px; color: #64748b; margin-top: 1px;">
                      Email: procurement@golomori.id • Telp: (0385) 244-9900
                    </div>
                  </td>
                  <td style="vertical-align: middle; text-align: right; width: 230px;">
                    <div style="font-size: 10px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 0.8px;">
                      PURCHASE ORDER (PO)
                    </div>
                    <div style="font-size: 14px; font-weight: 900; font-family: monospace; color: #0f172a; margin-top: 2px;">
                      ${escapeHtml(po.poNumber)}
                    </div>
                    <div style="font-size: 9px; color: #64748b; margin-top: 2px;">
                      Ref PR: <span style="font-family: monospace; font-weight: bold; color: #334155;">${escapeHtml(po.prNumber)}</span>
                    </div>
                  </td>
                </tr>
              </table>

              <!-- METADATA BOX (2-COLUMNS TABLE: VENDOR LEFT LINKED TO MASTER DATA, ORDER INFO RIGHT) -->
              <table style="width: 100%; border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 6px; border-collapse: collapse; margin-bottom: 10px;">
                <tr>
                  <td style="width: 52%; padding: 8px 12px; vertical-align: top; border-right: 1px solid #e2e8f0;">
                    <div style="font-size: 8.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b; margin-bottom: 2px;">
                      VENDOR / REKANAN:
                    </div>
                    <div style="font-size: 12px; font-weight: 900; color: #0f172a; margin-bottom: 2px;">
                      ${escapeHtml(vendorInfo.name !== '-' ? vendorInfo.name : po.vendorName)}
                    </div>
                    <div style="font-size: 9.5px; color: #334155; line-height: 1.3;">
                      ${escapeHtml(vendorInfo.address)}${vendorInfo.contactPerson ? ` • ${escapeHtml(vendorInfo.contactPerson)}` : ''}
                    </div>
                    <div style="font-size: 9px; color: #64748b; margin-top: 2px;">
                      Telp: ${escapeHtml(vendorInfo.phone)}${vendorInfo.email ? ` • ${escapeHtml(vendorInfo.email)}` : ''}
                    </div>
                    ${vendorInfo.bankAccount ? `
                      <div style="font-size: 8.5px; color: #475569; margin-top: 2px; font-family: monospace;">
                        ${escapeHtml(vendorInfo.bankName || 'Bank')}: ${escapeHtml(vendorInfo.bankAccount)}${vendorInfo.bankAccountName ? ` (a.n. ${escapeHtml(vendorInfo.bankAccountName)})` : ''}
                      </div>
                    ` : ''}
                  </td>
                  <td style="width: 48%; padding: 8px 12px; vertical-align: top; text-align: right;">
                    <div style="font-size: 9.5px; line-height: 1.5; color: #334155;">
                      <span style="font-weight: bold; color: #475569;">Tgl Order:</span> 
                      <span style="font-family: monospace; font-weight: bold; color: #0f172a;">${escapeHtml(po.orderDate)}</span>
                      <span style="color: #cbd5e1; margin: 0 4px;">|</span>
                      <span style="font-weight: bold; color: #475569;">Batas Kirim:</span> 
                      <span style="font-family: monospace; font-weight: bold; color: #0f172a;">${escapeHtml(po.expectedDeliveryDate)}</span>
                    </div>
                    <div style="font-size: 9.5px; line-height: 1.5; color: #334155; margin-top: 2px;">
                      <span style="font-weight: bold; color: #475569;">Syarat Bayar:</span> 
                      <span style="font-weight: 700; color: #0f172a;">${escapeHtml(po.paymentTerms)}</span>
                    </div>
                    <div style="font-size: 9.5px; line-height: 1.5; color: #334155; margin-top: 2px;">
                      <span style="font-weight: bold; color: #475569;">Cost Center Pembebanan:</span> 
                      <span style="font-weight: 800; color: #0369a1;">${escapeHtml(poCostCenter)}</span>
                    </div>
                    <div style="font-size: 9px; color: #475569; line-height: 1.3; margin-top: 3px;">
                      <span style="font-weight: bold;">Kirim Ke:</span> 
                      <span>${escapeHtml(OFFICIAL_GMCC_ADDRESS)}</span>
                    </div>
                  </td>
                </tr>
              </table>

              <!-- ITEMS TABLE -->
              <table style="width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1; margin-bottom: 10px;">
                <thead>
                  <tr style="background-color: #f1f5f9; border-bottom: 2px solid #0f172a;">
                    <th style="padding: 6px 8px; font-size: 8.5px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: center; width: 32px;">NO</th>
                    <th style="padding: 6px 8px; font-size: 8.5px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: left;">DESKRIPSI BARANG &amp; SPESIFIKASI DETAIL</th>
                    <th style="padding: 6px 8px; font-size: 8.5px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: center; width: 55px;">SATUAN</th>
                    <th style="padding: 6px 8px; font-size: 8.5px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: center; width: 45px;">QTY</th>
                    <th style="padding: 6px 8px; font-size: 8.5px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: right; width: 95px;">HARGA (IDR)</th>
                    <th style="padding: 6px 8px; font-size: 8.5px; font-weight: 800; text-transform: uppercase; color: #1e293b; text-align: right; width: 110px;">TOTAL (IDR)</th>
                  </tr>
                </thead>
                <tbody>
                  ${itemsRowsHtml}
                </tbody>
              </table>

              <!-- TAX STATUS & TOTALS BLOCK -->
              <table style="width: 100%; border-collapse: collapse; margin-bottom: 10px; page-break-inside: avoid;">
                <tr>
                  <td style="vertical-align: top; padding-right: 12px;">
                  </td>
                  <td style="vertical-align: top; width: 260px;">
                    <table style="width: 100%; border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 4px; border-collapse: collapse; font-size: 9.5px;">
                      <tr>
                        <td style="padding: 4px 8px; color: #475569;">Subtotal Barang:</td>
                        <td style="padding: 4px 8px; text-align: right; font-family: monospace; font-weight: bold; color: #0f172a;">${formatRupiah(po.subtotal)}</td>
                      </tr>
                      ${taxSectionHtml}
                      <tr style="border-top: 1.5px solid #0f172a; background-color: #f1f5f9;">
                        <td style="padding: 5px 8px; font-weight: 900; font-size: 10.5px; color: #0f172a;">TOTAL AKHIR PO:</td>
                        <td style="padding: 5px 8px; text-align: right; font-family: monospace; font-weight: 900; font-size: 12px; color: #0369a1;">${formatRupiah(po.grandTotal)}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              ${receiptListTableHtml}

              <!-- LEMBAR OTORISASI & PENGESAHAN DOKUMEN PENGADAAN GMCC (4 COLS BULLETPROOF TABLE) -->
              <div style="border-top: 2px solid #0f172a; padding-top: 6px; page-break-inside: avoid;">
                <div style="font-size: 9px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.8px; color: #334155; text-align: center; margin-bottom: 6px;">
                  LEMBAR OTORISASI &amp; PENGESAHAN DOKUMEN PENGADAAN GMCC
                </div>
                <table style="width: 100%; border-collapse: separate; border-spacing: 6px 0; table-layout: fixed;">
                  <tr>
                    <td style="width: 25%; vertical-align: top; border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 4px; padding: 6px; text-align: center;">
                      <div style="font-size: 8px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 4px;">
                        DIAJUKAN (PEMOHON)
                      </div>
                      <div style="height: 44px; display: flex; align-items: center; justify-content: center;">
                        <img src="${reqSig}" style="max-height: 42px; max-width: 100%; object-fit: contain; display: block; margin: 0 auto;" alt="TTD Pemohon" />
                      </div>
                      <div style="border-top: 1px solid #cbd5e1; padding-top: 3px; margin-top: 3px;">
                        <div style="font-size: 9px; font-weight: 800; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                          ${escapeHtml(reqName)}
                        </div>
                        <div style="font-size: 8px; color: #64748b;">Requestor Dept</div>
                      </div>
                    </td>

                    <td style="width: 25%; vertical-align: top; border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 4px; padding: 6px; text-align: center;">
                      <div style="font-size: 8px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 4px;">
                        DISIAPKAN (PURCHASING)
                      </div>
                      <div style="height: 44px; display: flex; align-items: center; justify-content: center;">
                        <img src="${purSig}" style="max-height: 42px; max-width: 100%; object-fit: contain; display: block; margin: 0 auto;" alt="TTD Purchasing" />
                      </div>
                      <div style="border-top: 1px solid #cbd5e1; padding-top: 3px; margin-top: 3px;">
                        <div style="font-size: 9px; font-weight: 800; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                          ${escapeHtml(purName)}
                        </div>
                        <div style="font-size: 8px; color: #64748b;">Purchasing Officer</div>
                      </div>
                    </td>

                    <td style="width: 25%; vertical-align: top; border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 4px; padding: 6px; text-align: center;">
                      <div style="font-size: 8px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 4px;">
                        VERIFIKASI (FINANCE)
                      </div>
                      <div style="height: 44px; display: flex; align-items: center; justify-content: center;">
                        <img src="${finSig}" style="max-height: 42px; max-width: 100%; object-fit: contain; display: block; margin: 0 auto;" alt="TTD Finance" />
                      </div>
                      <div style="border-top: 1px solid #cbd5e1; padding-top: 3px; margin-top: 3px;">
                        <div style="font-size: 9px; font-weight: 800; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                          ${escapeHtml(finName)}
                        </div>
                        <div style="font-size: 8px; color: #64748b;">Dept Head Finance</div>
                      </div>
                    </td>

                    <td style="width: 25%; vertical-align: top; border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 4px; padding: 6px; text-align: center;">
                      <div style="font-size: 8px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 4px;">
                        DISETUJUI (GM)
                      </div>
                      <div style="height: 44px; display: flex; align-items: center; justify-content: center;">
                        <img src="${gmSig}" style="max-height: 42px; max-width: 100%; object-fit: contain; display: block; margin: 0 auto;" alt="TTD GM" />
                      </div>
                      <div style="border-top: 1px solid #cbd5e1; padding-top: 3px; margin-top: 3px;">
                        <div style="font-size: 9px; font-weight: 800; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                          ${escapeHtml(gmName)}
                        </div>
                        <div style="font-size: 8px; color: #64748b;">General Manager</div>
                      </div>
                    </td>
                  </tr>
                </table>
              </div>

              <!-- FOOTER STAMP -->
              <div style="margin-top: 8px; text-align: center; font-size: 8px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                Dokumen sah terverifikasi GMCC Enterprise Hub • Dicetak dari sistem pengadaan resmi GOLO MORI CONVENTION CENTER by ITDC
              </div>

              ${receiptAppendixHtml}
            </div>
          </body>
        </html>
      `);
      doc.close();

      setTimeout(() => {
        printIframe.contentWindow?.focus();
        printIframe.contentWindow?.print();
        setTimeout(() => {
          if (document.body.contains(printIframe)) {
            document.body.removeChild(printIframe);
          }
        }, 1200);
      }, 350);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-950/85 backdrop-blur-sm overflow-y-auto print:p-0 print:bg-white print:static">
      <div className="bg-white text-slate-900 rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden border border-slate-300 animate-in fade-in zoom-in-95 duration-150 my-6 print:border-none print:shadow-none print:my-0 print:max-w-none max-h-[92vh] flex flex-col">
        
        {/* Top Control Bar with Print and Close */}
        <div className="print:hidden bg-slate-900 text-white px-3 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 text-xs font-bold min-w-0">
            <div className="w-7 h-7 rounded-md bg-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <div className="truncate">
              <span className="text-white">Purchase Order (PO) Resmi GMCC</span>
              <span className="text-slate-400 font-mono ml-2 text-[11px] hidden sm:inline">[{po.poNumber}]</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {linkedReceipts.length > 0 && (
              <label className="flex items-center gap-1.5 cursor-pointer bg-slate-800 px-2.5 py-1.5 rounded-lg border border-slate-700 text-[11px] font-bold text-cyan-300 hover:bg-slate-700/80 transition-colors">
                <input
                  type="checkbox"
                  checked={includeReceiptAppendix}
                  onChange={(e) => setIncludeReceiptAppendix(e.target.checked)}
                  className="rounded text-cyan-500 focus:ring-cyan-500 w-3.5 h-3.5 cursor-pointer"
                />
                <span>Sertakan Nota ({linkedReceipts.length})</span>
              </label>
            )}
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs shadow transition-colors cursor-pointer min-h-[38px]"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">Cetak Dokumen PO</span>
              <span className="sm:hidden">Cetak</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* PO DOCUMENT SHEET - Interactive Preview matching Print Output */}
        <div id="po-official-sheet" className="p-4 sm:p-8 space-y-4 text-slate-900 bg-white font-sans text-xs overflow-y-auto flex-1">
          
          {/* Header Row: GMCC Logo + Address Left, PO Number Right */}
          <div className="flex flex-col sm:flex-row items-start justify-between border-b-2 border-slate-900 pb-3 gap-3">
            <div className="flex items-center gap-3.5">
              <img 
                src={GMCC_LOGO_DARK} 
                alt="GMCC Logo" 
                className="h-11 sm:h-12 w-auto object-contain shrink-0" 
              />
              <div>
                <h1 className="text-sm md:text-base font-black text-slate-900 tracking-tight uppercase leading-none">
                  GOLO MORI CONVENTION CENTER
                </h1>
                <p className="text-[10px] text-slate-600 font-semibold mt-1">
                  Kawasan Pariwisata The Golo Mori by ITDC, Labuan Bajo, NTT 86763
                </p>
                <p className="text-[9px] text-slate-500">
                  Email: procurement@golomori.id • Telp: (0385) 244-9900
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right shrink-0">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                PURCHASE ORDER (PO)
              </div>
              <div className="text-base font-black text-slate-900 font-mono mt-0.5">
                {po.poNumber}
              </div>
              <div className="text-[9.5px] text-slate-500 mt-0.5">
                Ref PR: <span className="font-mono font-bold text-slate-700">{po.prNumber}</span>
              </div>
            </div>
          </div>

          {/* Metadata Box: Vendor Left (Synced to Master Data), Order Info Right */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 p-3 rounded-lg bg-slate-50 border border-slate-300 text-[10.5px]">
            <div className="space-y-0.5">
              <div className="uppercase font-bold text-slate-500 text-[9px] tracking-wider">VENDOR / REKANAN:</div>
              <div className="font-black text-slate-900 text-xs">{vendorInfo.name !== '-' ? vendorInfo.name : po.vendorName}</div>
              <div className="text-slate-700 leading-snug">
                {vendorInfo.address}{vendorInfo.contactPerson ? ` • ${vendorInfo.contactPerson}` : ''}
              </div>
              <div className="text-slate-600">
                Telp: {vendorInfo.phone}{vendorInfo.email ? ` • ${vendorInfo.email}` : ''}
              </div>
              {vendorInfo.bankAccount && (
                <div className="text-[10px] text-slate-600 font-mono">
                  {vendorInfo.bankName || 'Bank'}: {vendorInfo.bankAccount}
                  {vendorInfo.bankAccountName ? ` (a.n. ${vendorInfo.bankAccountName})` : ''}
                </div>
              )}
            </div>

            <div className="space-y-0.5 sm:text-right">
              <div>
                <span className="text-slate-500 font-bold">Tgl Order: </span>
                <span className="font-mono font-bold text-slate-900">{po.orderDate}</span>
                <span className="text-slate-400 mx-1.5">|</span>
                <span className="text-slate-500 font-bold">Batas Kirim: </span>
                <span className="font-mono font-bold text-slate-900">{po.expectedDeliveryDate}</span>
              </div>
              <div>
                <span className="text-slate-500 font-bold">Syarat Bayar: </span>
                <span className="font-semibold text-slate-800">{po.paymentTerms}</span>
              </div>
              <div>
                <span className="text-slate-500 font-bold">Cost Center Pembebanan: </span>
                <span className="font-bold text-cyan-800">{poCostCenter}</span>
              </div>
              <div className="text-slate-700">
                <span className="font-bold text-slate-500">Kirim Ke: </span>
                <span>{OFFICIAL_GMCC_ADDRESS}</span>
              </div>
            </div>
          </div>

          {/* Table of Items */}
          <div className="border border-slate-300 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-left text-[10px]">
                <thead className="bg-slate-100 text-slate-900 uppercase font-bold text-[9px] border-b border-slate-300">
                  <tr>
                    <th className="px-2.5 py-2 w-8 text-center border-r border-slate-200">NO</th>
                    <th className="px-3 py-2 border-r border-slate-200">DESKRIPSI BARANG &amp; SPESIFIKASI DETAIL</th>
                    <th className="px-2.5 py-2 text-center w-16 border-r border-slate-200">SATUAN</th>
                    <th className="px-2.5 py-2 text-center w-16 border-r border-slate-200">QTY</th>
                    <th className="px-3 py-2 text-right w-28 border-r border-slate-200">HARGA (IDR)</th>
                    <th className="px-3 py-2 text-right w-32">TOTAL (IDR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {po.items.map((item, idx) => {
                    const qty = toSafeNumber(item.quantityOrdered);
                    const effectiveUnitPrice = resolveLineUnitPrice(item.unitPrice, item.totalPrice, qty);
                    const effectiveTotalPrice = toSafeNumber(item.totalPrice) || qty * effectiveUnitPrice;
                    return (
                    <tr key={item.id || `${item.itemId}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="px-2.5 py-2 text-center font-mono text-slate-600 font-bold border-r border-slate-100">{idx + 1}</td>
                      <td className="px-3 py-2 border-r border-slate-100">
                        <div className="font-bold text-slate-900 text-[10.5px]">{item.itemName}</div>
                        {item.specification && (
                          <div className="text-[9px] text-slate-600 font-normal leading-snug mt-0.5">
                            Spesifikasi: {item.specification}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-center text-slate-700 font-semibold border-r border-slate-100">{item.unit}</td>
                      <td className="px-2.5 py-2 text-center font-mono font-bold text-slate-900 border-r border-slate-100">{qty}</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-700 border-r border-slate-100">{formatRupiah(effectiveUnitPrice)}</td>
                      <td className="px-3 py-2 text-right font-mono font-black text-slate-900">{formatRupiah(effectiveTotalPrice)}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Subtotal, Tax, and Grand Total */}
          <div className="flex flex-col sm:flex-row justify-between items-start gap-3 pt-1">
            <div className="text-[10px] text-slate-500 max-w-sm">
            </div>
            <div className="w-full sm:w-72 space-y-1 p-2.5 rounded-lg bg-slate-50 border border-slate-300 text-[10.5px]">
              <div className="flex justify-between text-slate-700">
                <span>Subtotal Barang:</span>
                <span className="font-mono font-bold">{formatRupiah(po.subtotal)}</span>
              </div>
              {po.taxPpn && po.taxPpn > 0 ? (
                <div className="flex justify-between text-slate-700 border-b border-slate-300 pb-1">
                  <span>PPN (11% PKP):</span>
                  <span className="font-mono font-bold">{formatRupiah(po.taxPpn)}</span>
                </div>
              ) : null}
              <div className="flex justify-between pt-1 font-black text-xs text-slate-900 border-t border-slate-200">
                <span>TOTAL AKHIR PO:</span>
                <span className="font-mono text-cyan-800 text-sm font-black">{formatRupiah(po.grandTotal)}</span>
              </div>
            </div>
          </div>

          {/* Daftar Nota & Bukti Pengeluaran Terkait PO (Sesuai Petty Cash) */}
          {linkedReceipts.length > 0 && (
            <div className="space-y-2 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-cyan-700" />
                  <span>Daftar Nota &amp; Bukti Pengeluaran Terkait PO (Sesuai Petty Cash)</span>
                </div>
                <div className="text-[10px] font-mono font-bold text-cyan-800 bg-cyan-50 px-2 py-0.5 rounded border border-cyan-200">
                  {linkedReceipts.length} Nota • Nilai Audit: {formatRupiah(linkedGrnAuditedTotal)}
                </div>
              </div>
              <div className="border border-slate-300 rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-[10px]">
                    <thead className="bg-slate-100 text-slate-800 uppercase font-bold text-[8.5px] border-b border-slate-300">
                      <tr>
                        <th className="px-2 py-1.5 text-center border-r border-slate-200 w-10">NO</th>
                        <th className="px-2 py-1.5 text-center border-r border-slate-200 w-20">TANGGAL</th>
                        <th className="px-2.5 py-1.5 border-r border-slate-200 w-32">NO. NOTA / REF</th>
                        <th className="px-2.5 py-1.5 border-r border-slate-200">KETERANGAN / CATATAN NOTA</th>
                        <th className="px-2 py-1.5 text-center border-r border-slate-200 w-20">AKUN</th>
                        <th className="px-2.5 py-1.5 text-right border-r border-slate-200 w-28">NILAI (IDR)</th>
                        <th className="px-2 py-1.5 text-center w-20">STATUS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {linkedReceipts.map((r) => (
                        <tr key={r.key} className="hover:bg-slate-50">
                          <td className="px-2 py-1.5 text-center font-mono font-bold text-slate-700 border-r border-slate-100">#{r.index}</td>
                          <td className="px-2 py-1.5 text-center font-mono text-slate-600 border-r border-slate-100">{r.date}</td>
                          <td className="px-2.5 py-1.5 font-mono font-bold text-slate-900 border-r border-slate-100">{r.receiptNumber}</td>
                          <td className="px-2.5 py-1.5 border-r border-slate-100">
                            <span className="font-semibold text-slate-900">{r.caption || r.description}</span>
                            {r.caption && <span className="text-slate-500"> — {r.description}</span>}
                          </td>
                          <td className="px-2 py-1.5 text-center font-mono text-slate-700 border-r border-slate-100">{r.glAccountCode}</td>
                          <td className="px-2.5 py-1.5 text-right font-mono font-bold text-slate-900 border-r border-slate-100">
                            {r.amount > 0 ? formatRupiah(r.amount) : 'Gabungan'}
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <span className="px-1.5 py-0.5 rounded text-[8.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-300">
                              {r.statusLabel}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Lembar Otorisasi & Pengesahan Dokumen Pengadaan GMCC (4 Columns) */}
          <div className="pt-2 border-t-2 border-slate-900">
            <div className="text-[9.5px] text-slate-700 uppercase font-extrabold text-center tracking-wider mb-2">
              LEMBAR OTORISASI &amp; PENGESAHAN DOKUMEN PENGADAAN GMCC
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-[9px]">
              {/* Box 1: Pemohon / Requestor */}
              <div className="border border-slate-300 rounded p-1.5 bg-slate-50 flex flex-col justify-between min-h-[96px]">
                <div className="uppercase font-bold text-slate-700 text-[8.5px]">
                  Diajukan (Pemohon)
                </div>
                <div className="h-11 flex items-center justify-center my-0.5">
                  <img 
                    src={reqSig} 
                    alt="TTD Pemohon" 
                    className="max-h-10 max-w-full object-contain" 
                  />
                </div>
                <div className="border-t border-slate-300 pt-1">
                  <div className="font-bold text-slate-900 truncate">{reqName}</div>
                  <div className="text-[8px] text-slate-500">Requestor Dept</div>
                </div>
              </div>

              {/* Box 2: Purchasing Officer */}
              <div className="border border-slate-300 rounded p-1.5 bg-slate-50 flex flex-col justify-between min-h-[96px]">
                <div className="uppercase font-bold text-slate-700 text-[8.5px]">
                  Disiapkan (Purchasing)
                </div>
                <div className="h-11 flex items-center justify-center my-0.5">
                  <img 
                    src={purSig} 
                    alt="TTD Purchasing" 
                    className="max-h-10 max-w-full object-contain" 
                  />
                </div>
                <div className="border-t border-slate-300 pt-1">
                  <div className="font-bold text-slate-900 truncate">{purName}</div>
                  <div className="text-[8px] text-slate-500">Purchasing Officer</div>
                </div>
              </div>

              {/* Box 3: Dept Head Finance */}
              <div className="border border-slate-300 rounded p-1.5 bg-slate-50 flex flex-col justify-between min-h-[96px]">
                <div className="uppercase font-bold text-slate-700 text-[8.5px]">
                  Verifikasi (Finance)
                </div>
                <div className="h-11 flex items-center justify-center my-0.5">
                  <img 
                    src={finSig} 
                    alt="TTD Finance" 
                    className="max-h-10 max-w-full object-contain" 
                  />
                </div>
                <div className="border-t border-slate-300 pt-1">
                  <div className="font-bold text-slate-900 truncate">{finName}</div>
                  <div className="text-[8px] text-slate-500">Dept Head Finance</div>
                </div>
              </div>

              {/* Box 4: General Manager */}
              <div className="border border-slate-300 rounded p-1.5 bg-slate-50 flex flex-col justify-between min-h-[96px]">
                <div className="uppercase font-bold text-slate-700 text-[8.5px]">
                  Disetujui (GM)
                </div>
                <div className="h-11 flex items-center justify-center my-0.5">
                  <img 
                    src={gmSig} 
                    alt="TTD GM" 
                    className="max-h-10 max-w-full object-contain" 
                  />
                </div>
                <div className="border-t border-slate-300 pt-1">
                  <div className="font-bold text-slate-900 truncate">{gmName}</div>
                  <div className="text-[8px] text-slate-500">General Manager</div>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-dashed border-slate-300 text-center text-[8.5px] text-slate-500 flex items-center justify-center gap-1.5">
            <CheckCircle className="w-3 h-3 text-cyan-600" />
            <span>Dokumen sah terverifikasi GMCC Enterprise Hub • Dicetak dari sistem pengadaan resmi GOLO MORI CONVENTION CENTER by ITDC</span>
          </div>

          {/* LAMPIRAN BUKTI FISIK NOTA DI DALAM PO (FORMAT SERAGAM PETTY CASH) */}
          {includeReceiptAppendix && linkedReceipts.length > 0 && (
            <div className="pt-6 border-t-2 border-slate-900 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b-2 border-slate-900 pb-3">
                <div className="flex items-center gap-3">
                  <img src={GMCC_LOGO_DARK} alt="GMCC Logo" className="h-8 w-auto object-contain shrink-0" />
                  <div>
                    <h2 className="text-xs sm:text-sm font-black uppercase text-slate-950 tracking-wide">
                      LAMPIRAN BUKTI FISIK NOTA, KWITANSI &amp; STRUK PENGELUARAN
                    </h2>
                    <div className="text-[9.5px] text-slate-600 font-medium">
                      GOLO MORI CONVENTION CENTER • Ref PO: {po.poNumber} • Vendor: {vendorInfo.name}
                    </div>
                  </div>
                </div>
                <div className="text-left sm:text-right">
                  <span className="px-2.5 py-1 rounded bg-slate-900 text-white font-mono text-[10px] font-bold uppercase">
                    TOTAL {linkedReceipts.length} NOTA
                  </span>
                  <div className="text-[10px] text-emerald-700 font-mono font-bold mt-1">
                    Nilai Audit: {formatRupiah(linkedGrnAuditedTotal)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {linkedReceipts.map((r) => (
                  <div
                    key={r.key}
                    className="border-2 border-slate-800 rounded-xl overflow-hidden bg-white shadow-sm flex flex-col justify-between"
                  >
                    <div className="bg-slate-900 text-white px-3 py-1.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-cyan-400 text-slate-950 font-black text-xs font-mono shrink-0">
                          #{r.index}
                        </span>
                        <span className="font-mono text-[10px] font-bold text-cyan-200 truncate">
                          {r.receiptNumber}
                        </span>
                      </div>
                      <span className="font-mono font-black text-amber-300 text-xs shrink-0">
                        {r.amount > 0 ? formatRupiah(r.amount) : formatRupiah(linkedGrnAuditedTotal)}
                      </span>
                    </div>

                    <div className="px-2.5 py-1 bg-slate-100 border-b border-slate-200 text-[9px] flex items-center justify-between text-slate-700 gap-2">
                      <div className="truncate">
                        <span>Tgl: <b className="font-mono">{r.date}</b></span>
                        <span className="mx-1">•</span>
                        <span className="font-semibold">{r.vendorName}</span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded text-[8.5px] font-bold bg-slate-200 text-slate-800 uppercase shrink-0">
                        {r.department} | {r.glAccountCode}
                      </span>
                    </div>

                    <div className="h-44 p-2 bg-slate-50 flex items-center justify-center border-b border-slate-200 relative overflow-hidden">
                      <img
                        src={r.imageUrl}
                        alt={`Bukti Nota #${r.index} - ${r.receiptNumber}`}
                        className="h-full w-full object-contain"
                      />
                      <div className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-emerald-600/90 text-white text-[8px] font-black uppercase tracking-wider shadow">
                        ✓ VALIDATED FINANCE
                      </div>
                    </div>

                    <div className="p-2 bg-slate-50/80 text-[9px] flex items-center justify-between text-slate-600 gap-2">
                      <div className="truncate">
                        <span className="font-semibold text-slate-900 block truncate">{r.caption || r.description}</span>
                        <span className="block text-[8px] text-slate-500 font-mono truncate">
                          PIC: {r.paidBy || '-'} • Ref: {r.refCode}
                        </span>
                      </div>
                      <span className="text-[8.5px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-300 shrink-0">
                        {r.statusLabel}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
