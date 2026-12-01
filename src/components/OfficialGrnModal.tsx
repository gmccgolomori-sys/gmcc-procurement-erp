import React, { useState, useEffect } from 'react';
import {
  GoodsReceipt,
  PurchaseOrder,
  PurchaseRequisition,
  UserAccount,
  Vendor,
  resolveVendorContact,
  toSafeNumber,
  resolveLineUnitPrice
} from '../types/procurement';
import { generateReceiptSvg } from '../data/pettyCashMock';
import { OFFICIAL_GMCC_ADDRESS, SAMPLE_SIGNATURES } from '../data/procurementMock';
import { GMCC_LOGO_DARK } from '../data/gmccLogo';
import { getSpecimenSignature } from '../utils/signatureUtils';
import { resolveReceiptImageSrc, sanitizeDateString } from '../utils/imageOptimizer';
import { Printer, X, Building2, CheckCircle, FileCheck } from 'lucide-react';

interface OfficialGrnModalProps {
  grn: GoodsReceipt;
  onClose: () => void;
  users?: UserAccount[];
  vendors?: Vendor[];
  pos?: PurchaseOrder[];
  prs?: PurchaseRequisition[];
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

export const OfficialGrnModal: React.FC<OfficialGrnModalProps> = ({
  grn,
  onClose,
  users = [],
  vendors = [],
  pos = [],
  prs = []
}) => {
  const [includeReceiptProof, setIncludeReceiptProof] = useState(true);

  const vendorInfo = resolveVendorContact(vendors, {
    vendorName: grn.vendorName
  });

  const formatRupiah = (val?: number | string) => {
    const num = toSafeNumber(val);
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(num);
  };

  const cleanReceiptDate = sanitizeDateString(grn.receiptDate) || '-';
  const cleanDueDate = sanitizeDateString(grn.dueDate) || '-';

  const auditedTotal = toSafeNumber(grn.totalInvoiceAudited);
  const isPph23Added = grn.taxPPh23Method === 'DITAMBAHKAN';
  const pph23Amount = grn.taxPPh23Applicable
    ? toSafeNumber(grn.taxPPh23Amount) || Math.round(auditedTotal * 0.02)
    : 0;
  const netPayable =
    grn.netPaymentAmount !== undefined && grn.netPaymentAmount !== null
      ? toSafeNumber(grn.netPaymentAmount)
      : grn.taxPPh23Applicable
        ? isPph23Added
          ? auditedTotal + pph23Amount
          : auditedTotal - pph23Amount
        : auditedTotal;

  const paymentStatusLabel =
    grn.paymentStatus === 'UNPAID_AP'
      ? `AP Tempo (Due: ${cleanDueDate})`
      : 'Lunas (Kas Kecil)';

  // Resolve linked PO & PR so the Requestor signature ALWAYS matches the real PR/PO creator
  const linkedPo = pos.find(
    (p) => (grn.poId && p.id === grn.poId) || (grn.poNumber && p.poNumber === grn.poNumber)
  );
  const linkedPr = prs.find(
    (pr) =>
      (linkedPo?.prId && pr.id === linkedPo.prId) ||
      (linkedPo?.prNumber && pr.prNumber === linkedPo.prNumber)
  );
  const grnCostCenter = (
    grn.costCenterName ||
    linkedPo?.costCenterName ||
    linkedPr?.costCenterName ||
    grn.department ||
    '-'
  ).trim();

  // Resolve digital signatures using authentic User Management profiles
  const receiverName = grn.receivedBy || 'Petugas Receiving GMCC';
  const receiverBaseName = receiverName.split('(')[0].trim();
  const receiverUser = users.find(
    (u) => u.name.trim().toLowerCase() === receiverBaseName.toLowerCase()
  );
  const receiverSig =
    receiverUser?.signatureUrl ||
    getSpecimenSignature(
      users,
      { name: receiverBaseName, role: 'PURCHASING' },
      SAMPLE_SIGNATURES.PURCHASING
    );

  const resolvedRequestorName = (
    grn.requesterName ||
    linkedPo?.signatures?.requestor?.name ||
    linkedPr?.requesterName ||
    ''
  ).trim();
  const resolvedRequestorId = grn.requesterId || linkedPr?.requesterId;
  const matchedRequestorUser = users.find(
    (u) =>
      (resolvedRequestorId && u.id === resolvedRequestorId) ||
      (resolvedRequestorName &&
        u.name.trim().toLowerCase() === resolvedRequestorName.toLowerCase()) ||
      (resolvedRequestorName &&
        (u.name.trim().toLowerCase().includes(resolvedRequestorName.toLowerCase()) ||
          resolvedRequestorName.toLowerCase().includes(u.name.trim().toLowerCase())))
  );

  const requestorName =
    matchedRequestorUser?.name ||
    resolvedRequestorName ||
    'Pemohon Barang (Requestor Dept)';
  const requestorDepartment =
    grn.department || linkedPo?.department || linkedPr?.department || matchedRequestorUser?.department || '';
  const requestorSubtitle = matchedRequestorUser?.jobTitle
    ? `${matchedRequestorUser.jobTitle}${requestorDepartment ? ` • ${requestorDepartment}` : ''}`
    : requestorDepartment
      ? `Pemohon • ${requestorDepartment}`
      : 'Otorisasi Penerimaan Barang';

  const requestorSig =
    matchedRequestorUser?.signatureUrl ||
    linkedPo?.signatures?.requestor?.signatureUrl ||
    getSpecimenSignature(
      users,
      {
        id: matchedRequestorUser?.id || resolvedRequestorId,
        name: requestorName,
        role: matchedRequestorUser?.role
      },
      SAMPLE_SIGNATURES.CHEF
    );

  // Resolve all physical receipt proofs safely via resolveReceiptImageSrc
  const buildFallbackSvg = () =>
    generateReceiptSvg(
      grn.vendorName,
      grn.receiptProofNumber || grn.deliveryOrderNumber || 'NOTA-01',
      cleanReceiptDate.split(' ')[0] || cleanReceiptDate,
      grn.totalInvoiceAudited || 0,
      grn.items.map(i => `${i.qtyReceived} ${i.unit} ${i.itemName}`).slice(0, 3).join(', ')
    );

  const proofList =
    grn.receiptProofItems && grn.receiptProofItems.length > 0
      ? grn.receiptProofItems.map((p, idx) => ({
          id: p.id || `proof-${idx}`,
          orderIndex: p.orderIndex || idx + 1,
          proofNumber: p.proofNumber || `${grn.receiptProofNumber || grn.deliveryOrderNumber || 'NOTA'}-${String(idx + 1).padStart(2, '0')}`,
          imageUrl: resolveReceiptImageSrc(p.imageUrl, buildFallbackSvg),
          caption: p.caption || `Foto Nota Fisik #${p.orderIndex || idx + 1}`
        }))
      : grn.receiptProofImages && grn.receiptProofImages.length > 0
        ? grn.receiptProofImages.map((img, idx) => ({
            id: `proof-${idx}`,
            orderIndex: idx + 1,
            proofNumber: `${grn.receiptProofNumber || grn.deliveryOrderNumber || 'NOTA'}-${String(idx + 1).padStart(2, '0')}`,
            imageUrl: resolveReceiptImageSrc(img, buildFallbackSvg),
            caption: `Foto Nota Fisik #${idx + 1}`
          }))
        : [
            {
              id: 'default-proof',
              orderIndex: 1,
              proofNumber: grn.receiptProofNumber || grn.deliveryOrderNumber || 'NOTA-01',
              imageUrl: resolveReceiptImageSrc(grn.receiptProofImage, buildFallbackSvg),
              caption: `Nota Fisik Utama (${grn.vendorName})`
            }
          ];

  // Isolated hidden iframe print engine — 100% matching OfficialPoModal A4 portrait layout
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
    if (!doc) {
      if (document.body.contains(printIframe)) {
        document.body.removeChild(printIframe);
      }
      return;
    }

    const itemsRowsHtml = grn.items
      .map((item, idx) => {
        const qtyRecv = toSafeNumber(item.qtyReceived);
        const unitPrice = resolveLineUnitPrice(
          toSafeNumber(item.unitPriceNota) > 0 ? item.unitPriceNota : item.unitPricePO,
          item.totalPriceNota,
          qtyRecv
        );
        const lineTotal = toSafeNumber(item.totalPriceNota) || unitPrice * qtyRecv;
        return `
          <tr style="border-bottom: 1px solid #cbd5e1; page-break-inside: avoid;">
            <td style="padding: 6px 6px; text-align: center; font-family: monospace; font-weight: bold; color: #475569; border-right: 1px solid #e2e8f0; width: 28px;">${idx + 1}</td>
            <td style="padding: 6px 8px; border-right: 1px solid #e2e8f0;">
              <div style="font-weight: 800; font-size: 10.5px; color: #0f172a;">${escapeHtml(item.itemName)}</div>
              ${item.specification ? `<div style="font-size: 8.5px; color: #475569; margin-top: 2px; line-height: 1.25;">Spesifikasi: ${escapeHtml(item.specification)}</div>` : ''}
              ${item.remarks ? `<div style="font-size: 8.5px; color: #64748b; margin-top: 1px; font-style: italic;">Catatan: ${escapeHtml(item.remarks)}</div>` : ''}
            </td>
            <td style="padding: 6px 6px; text-align: center; color: #334155; font-weight: 600; border-right: 1px solid #e2e8f0; width: 48px;">${escapeHtml(item.unit)}</td>
            <td style="padding: 6px 5px; text-align: center; font-family: monospace; color: #475569; border-right: 1px solid #e2e8f0; width: 38px;">${toSafeNumber(item.qtyOrdered)}</td>
            <td style="padding: 6px 5px; text-align: center; font-family: monospace; font-weight: 800; color: #047857; border-right: 1px solid #e2e8f0; width: 42px;">${qtyRecv}</td>
            <td style="padding: 6px 5px; text-align: center; font-family: monospace; font-weight: 700; color: ${toSafeNumber(item.qtyRejected) > 0 ? '#be123c' : '#64748b'}; border-right: 1px solid #e2e8f0; width: 38px;">${toSafeNumber(item.qtyRejected)}</td>
            <td style="padding: 6px 6px; text-align: right; font-family: monospace; color: #334155; border-right: 1px solid #e2e8f0; width: 88px;">${formatRupiah(unitPrice)}</td>
            <td style="padding: 6px 6px; text-align: right; font-family: monospace; font-weight: 800; color: #0f172a; border-right: 1px solid #e2e8f0; width: 96px;">${formatRupiah(lineTotal)}</td>
            <td style="padding: 6px 6px; text-align: center; width: 72px;">
              <span style="display: inline-block; padding: 2px 5px; border-radius: 3px; background-color: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; font-size: 8px; font-weight: 700;">
                ${escapeHtml(item.condition || 'Baik')}
              </span>
            </td>
          </tr>
        `;
      })
      .join('');

    const pph23RowHtml = grn.taxPPh23Applicable
      ? `
        <tr>
          <td style="padding: 3px 8px; color: #b45309; font-weight: 600;">${isPph23Added ? 'Tambahan PPh 23 (+2%):' : 'Potongan PPh 23 (-2%):'}</td>
          <td style="padding: 3px 8px; text-align: right; font-family: monospace; font-weight: bold; color: #b45309;">${isPph23Added ? '+' : '-'} ${formatRupiah(pph23Amount)}</td>
        </tr>
      `
      : '';

    const proofPagesHtml = includeReceiptProof
      ? `
        <div style="page-break-before: always; break-before: page; padding-top: 4px;">
          <!-- ATTACHMENT HEADER (MATCHING PO/GRN CORPORATE HEADER) -->
          <table style="width: 100%; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; border-collapse: collapse;">
            <tr>
              <td style="vertical-align: middle; width: 75px; padding-right: 12px;">
                <img src="${GMCC_LOGO_DARK}" style="height: 44px; width: auto; object-fit: contain; display: block;" alt="GMCC Logo" />
              </td>
              <td style="vertical-align: middle;">
                <div style="font-size: 13px; font-weight: 900; letter-spacing: -0.2px; text-transform: uppercase; color: #0f172a; line-height: 1.15;">
                  LAMPIRAN BUKTI FISIK NOTA &amp; SURAT JALAN SUPPLIER
                </div>
                <div style="font-size: 9px; font-weight: 600; color: #475569; margin-top: 2px;">
                  GOLO MORI CONVENTION CENTER by ITDC • Audit Penerimaan Barang (${proofList.length} Lampiran Nota)
                </div>
              </td>
              <td style="vertical-align: middle; text-align: right; width: 210px;">
                <div style="font-size: 9px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 0.6px;">
                  LAMPIRAN GRN
                </div>
                <div style="font-size: 12px; font-weight: 900; font-family: monospace; color: #0f172a; margin-top: 2px;">
                  ${escapeHtml(grn.grnNumber)}
                </div>
                <div style="font-size: 8.5px; color: #64748b; margin-top: 1px;">
                  Ref PO: <span style="font-family: monospace; font-weight: bold; color: #334155;">${escapeHtml(grn.poNumber)}</span>
                </div>
              </td>
            </tr>
          </table>

          ${proofList
            .map(
              (proof) => `
                <div style="border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; margin-bottom: 12px; page-break-inside: avoid; break-inside: avoid; background: #ffffff;">
                  <table style="width: 100%; border-collapse: collapse; background-color: #f1f5f9; border-bottom: 1px solid #cbd5e1;">
                    <tr>
                      <td style="padding: 6px 10px; font-size: 9.5px; font-weight: 800; color: #0f172a;">
                        NOTA #${proof.orderIndex} DARI ${proofList.length} &nbsp;•&nbsp;
                        <span style="font-family: monospace; color: #0369a1;">${escapeHtml(proof.proofNumber)}</span>
                      </td>
                      <td style="padding: 6px 10px; text-align: right; font-size: 9px; color: #475569; font-weight: 600;">
                        ${escapeHtml(proof.caption)}
                      </td>
                    </tr>
                  </table>
                  <div style="padding: 5px 10px; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0; font-size: 8.5px; color: #475569;">
                    Rekanan: <strong style="color: #0f172a;">${escapeHtml(grn.vendorName)}</strong>
                    &nbsp;|&nbsp; Tgl Terima: <strong style="font-family: monospace; color: #0f172a;">${escapeHtml(cleanReceiptDate)}</strong>
                    &nbsp;|&nbsp; Petugas: <strong style="color: #0f172a;">${escapeHtml(receiverName)}</strong>
                  </div>
                  <div style="padding: 10px; background: #ffffff; text-align: center;">
                    <img
                      src="${proof.imageUrl}"
                      alt="Bukti Fisik Nota ${escapeHtml(proof.proofNumber)}"
                      style="max-width: 100%; max-height: 360px; width: auto; height: auto; object-fit: contain; display: block; margin: 0 auto;"
                    />
                  </div>
                </div>
              `
            )
            .join('')}

          <div style="margin-top: 8px; text-align: center; font-size: 8px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 4px;">
            Seluruh lampiran bukti fisik telah diaudit dan diarsipkan pada sistem GMCC Enterprise Hub • GOLO MORI CONVENTION CENTER by ITDC
          </div>
        </div>
      `
      : '';

    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>GRN_${grn.grnNumber.replace(/[\/\\]/g, '_')}</title>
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
            .grn-sheet {
              width: 100%;
              max-width: 100%;
              margin: 0 auto;
            }
          </style>
        </head>
        <body>
          <div class="grn-sheet">
            <!-- HEADER TABLE (IDENTICAL TO OFFICIAL PO LAYOUT) -->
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
                    GOODS RECEIPT NOTE (GRN)
                  </div>
                  <div style="font-size: 14px; font-weight: 900; font-family: monospace; color: #0f172a; margin-top: 2px;">
                    ${escapeHtml(grn.grnNumber)}
                  </div>
                  <div style="font-size: 9px; color: #64748b; margin-top: 2px;">
                    Ref PO: <span style="font-family: monospace; font-weight: bold; color: #334155;">${escapeHtml(grn.poNumber)}</span>
                  </div>
                </td>
              </tr>
            </table>

            <!-- METADATA BOX (2-COLUMNS TABLE MATCHING PO LAYOUT) -->
            <table style="width: 100%; border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 6px; border-collapse: collapse; margin-bottom: 10px;">
              <tr>
                <td style="width: 52%; padding: 8px 12px; vertical-align: top; border-right: 1px solid #e2e8f0;">
                  <div style="font-size: 8.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b; margin-bottom: 2px;">
                    VENDOR / REKANAN:
                  </div>
                  <div style="font-size: 12px; font-weight: 900; color: #0f172a; margin-bottom: 2px;">
                    ${escapeHtml(vendorInfo.name !== '-' ? vendorInfo.name : grn.vendorName)}
                  </div>
                  ${
                    vendorInfo.address && vendorInfo.address !== '-'
                      ? `<div style="font-size: 9px; color: #334155; line-height: 1.3; margin-bottom: 1px;">${escapeHtml(vendorInfo.address)}${vendorInfo.contactPerson ? ` • ${escapeHtml(vendorInfo.contactPerson)}` : ''}</div>`
                      : ''
                  }
                  ${
                    vendorInfo.phone && vendorInfo.phone !== '-'
                      ? `<div style="font-size: 9px; color: #64748b; margin-bottom: 3px;">Telp: ${escapeHtml(vendorInfo.phone)}</div>`
                      : ''
                  }
                  <div style="font-size: 9.5px; color: #334155; line-height: 1.35;">
                    <span style="font-weight: bold; color: #475569;">No. Surat Jalan:</span>
                    <span style="font-family: monospace; font-weight: bold; color: #0f172a;">${escapeHtml(grn.deliveryOrderNumber || '-')}</span>
                  </div>
                  ${
                    grn.receiptProofNumber
                      ? `<div style="font-size: 9px; color: #64748b; margin-top: 2px;">
                          <span style="font-weight: bold;">No. Nota Fisik:</span>
                          <span style="font-family: monospace; font-weight: 600; color: #334155;">${escapeHtml(grn.receiptProofNumber)}</span>
                        </div>`
                      : ''
                  }
                </td>
                <td style="width: 48%; padding: 8px 12px; vertical-align: top; text-align: right;">
                  <div style="font-size: 9.5px; line-height: 1.5; color: #334155;">
                    <span style="font-weight: bold; color: #475569;">Tgl Penerimaan:</span>
                    <span style="font-family: monospace; font-weight: bold; color: #0f172a;">${escapeHtml(cleanReceiptDate)}</span>
                  </div>
                  <div style="font-size: 9.5px; line-height: 1.5; color: #334155; margin-top: 2px;">
                    <span style="font-weight: bold; color: #475569;">Petugas Pemeriksa:</span>
                    <span style="font-weight: 700; color: #0f172a;">${escapeHtml(receiverName)}</span>
                  </div>
                  <div style="font-size: 9.5px; line-height: 1.5; color: #334155; margin-top: 2px;">
                    <span style="font-weight: bold; color: #475569;">Cost Center Pembebanan:</span>
                    <span style="font-weight: 800; color: #0369a1;">${escapeHtml(grnCostCenter)}</span>
                  </div>
                  <div style="font-size: 9px; color: #475569; line-height: 1.3; margin-top: 3px;">
                    <span style="font-weight: bold;">Pos Terima:</span>
                    <span>${escapeHtml(OFFICIAL_GMCC_ADDRESS)}</span>
                  </div>
                </td>
              </tr>
            </table>

            <!-- ITEMS TABLE (MATCHING PO BORDER & TYPOGRAPHY) -->
            <table style="width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1; margin-bottom: 10px;">
              <thead>
                <tr style="background-color: #f1f5f9; border-bottom: 2px solid #0f172a;">
                  <th style="padding: 6px 6px; font-size: 8px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: center; width: 28px;">NO</th>
                  <th style="padding: 6px 8px; font-size: 8px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: left;">DESKRIPSI BARANG &amp; SPESIFIKASI</th>
                  <th style="padding: 6px 6px; font-size: 8px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: center; width: 48px;">SATUAN</th>
                  <th style="padding: 6px 5px; font-size: 8px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: center; width: 38px;">PO</th>
                  <th style="padding: 6px 5px; font-size: 8px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: center; width: 42px;">TERIMA</th>
                  <th style="padding: 6px 5px; font-size: 8px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: center; width: 38px;">TOLAK</th>
                  <th style="padding: 6px 6px; font-size: 8px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: right; width: 88px;">HARGA (IDR)</th>
                  <th style="padding: 6px 6px; font-size: 8px; font-weight: 800; text-transform: uppercase; color: #1e293b; border-right: 1px solid #cbd5e1; text-align: right; width: 96px;">TOTAL (IDR)</th>
                  <th style="padding: 6px 6px; font-size: 8px; font-weight: 800; text-transform: uppercase; color: #1e293b; text-align: center; width: 72px;">KONDISI</th>
                </tr>
              </thead>
              <tbody>
                ${itemsRowsHtml}
              </tbody>
            </table>

            <!-- NOTES & TOTALS BLOCK (MATCHING PO TOTALS LAYOUT) -->
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px; page-break-inside: avoid;">
              <tr>
                <td style="vertical-align: top; padding-right: 12px;">
                  ${
                    grn.notes
                      ? `<div style="border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 4px; padding: 6px 8px; font-size: 9px; color: #334155; margin-bottom: 6px;">
                          <div style="font-size: 8px; font-weight: 800; text-transform: uppercase; color: #64748b; margin-bottom: 2px;">CATATAN GUDANG RECEIVING:</div>
                          <div>${escapeHtml(grn.notes)}</div>
                        </div>`
                      : ''
                  }
                  <div style="font-size: 9px; color: #475569;">
                    <span style="font-weight: 800; text-transform: uppercase; font-size: 8px; color: #64748b;">Status Pembayaran:</span>
                    <span style="display: inline-block; margin-left: 4px; padding: 2px 6px; border-radius: 3px; font-weight: 700; font-size: 8.5px; ${
                      grn.paymentStatus === 'UNPAID_AP'
                        ? 'background-color: #fef3c7; border: 1px solid #fcd34d; color: #92400e;'
                        : 'background-color: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46;'
                    }">
                      ${escapeHtml(paymentStatusLabel)}
                    </span>
                  </div>
                </td>
                <td style="vertical-align: top; width: 270px;">
                  <table style="width: 100%; border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 4px; border-collapse: collapse; font-size: 9.5px;">
                    <tr>
                      <td style="padding: 4px 8px; color: #475569;">Subtotal Nota Diaudit:</td>
                      <td style="padding: 4px 8px; text-align: right; font-family: monospace; font-weight: bold; color: #0f172a;">${formatRupiah(grn.totalInvoiceAudited)}</td>
                    </tr>
                    ${pph23RowHtml}
                    <tr style="border-top: 1.5px solid #0f172a; background-color: #f1f5f9;">
                      <td style="padding: 5px 8px; font-weight: 900; font-size: 10px; color: #0f172a;">TOTAL BERSIH (NETTO):</td>
                      <td style="padding: 5px 8px; text-align: right; font-family: monospace; font-weight: 900; font-size: 12px; color: #0369a1;">${formatRupiah(netPayable)}</td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>

            <!-- LEMBAR OTORISASI & PENGESAHAN (MATCHING PO SIGNATURE CARDS) -->
            <div style="border-top: 2px solid #0f172a; padding-top: 6px; page-break-inside: avoid;">
              <div style="font-size: 9px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.8px; color: #334155; text-align: center; margin-bottom: 6px;">
                LEMBAR OTORISASI &amp; PENGESAHAN PENERIMAAN BARANG GMCC
              </div>
              <table style="width: 100%; border-collapse: separate; border-spacing: 8px 0; table-layout: fixed;">
                <tr>
                  <td style="width: 50%; vertical-align: top; border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 4px; padding: 6px 8px; text-align: center;">
                    <div style="font-size: 8px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 4px;">
                      PETUGAS PENERIMAAN (PURCHASING &amp; RECEIVING)
                    </div>
                    <div style="height: 44px; display: flex; align-items: center; justify-content: center;">
                      <img src="${receiverSig}" style="max-height: 42px; max-width: 100%; object-fit: contain; display: block; margin: 0 auto;" alt="TTD Petugas Receiving" />
                    </div>
                    <div style="border-top: 1px solid #cbd5e1; padding-top: 3px; margin-top: 3px;">
                      <div style="font-size: 9px; font-weight: 800; color: #0f172a;">
                        ${escapeHtml(receiverName)}
                      </div>
                      <div style="font-size: 8px; color: #64748b;">Diverifikasi Fisik Gudang GMCC</div>
                    </div>
                  </td>

                  <td style="width: 50%; vertical-align: top; border: 1px solid #cbd5e1; background-color: #f8fafc; border-radius: 4px; padding: 6px 8px; text-align: center;">
                    <div style="font-size: 8px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 4px;">
                      DEPT REQUEST / PEMOHON BARANG
                    </div>
                    <div style="height: 44px; display: flex; align-items: center; justify-content: center;">
                      <img src="${requestorSig}" style="max-height: 42px; max-width: 100%; object-fit: contain; display: block; margin: 0 auto;" alt="TTD Pemohon Dept" />
                    </div>
                    <div style="border-top: 1px solid #cbd5e1; padding-top: 3px; margin-top: 3px;">
                      <div style="font-size: 9px; font-weight: 800; color: #0f172a;">
                        ${escapeHtml(requestorName)}
                      </div>
                      <div style="font-size: 8px; color: #64748b;">${escapeHtml(requestorSubtitle)}</div>
                    </div>
                  </td>
                </tr>
              </table>
            </div>

            <!-- FOOTER STAMP (IDENTICAL TO OFFICIAL PO) -->
            <div style="margin-top: 8px; text-align: center; font-size: 8px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 4px;">
              Dokumen sah terverifikasi GMCC Enterprise Hub • Dicetak dari sistem pengadaan resmi GOLO MORI CONVENTION CENTER by ITDC
            </div>

            ${proofPagesHtml}
          </div>
        </body>
      </html>
    `);
    doc.close();

    // Wait for all images inside the iframe (logo, signatures, receipt scans) to finish decoding before printing
    let printed = false;
    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      printIframe.contentWindow?.focus();
      printIframe.contentWindow?.print();
      setTimeout(() => {
        if (document.body.contains(printIframe)) {
          document.body.removeChild(printIframe);
        }
      }, 1500);
    };

    const imgs = Array.from(doc.images || []);
    if (imgs.length === 0) {
      setTimeout(triggerPrint, 250);
    } else {
      let remaining = imgs.length;
      const done = () => {
        remaining -= 1;
        if (remaining <= 0) {
          setTimeout(triggerPrint, 200);
        }
      };
      imgs.forEach((img) => {
        if (img.complete) {
          done();
        } else {
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        }
      });
      // Fallback safety timer if an image stalls
      setTimeout(triggerPrint, 1800);
    }
  };

  // Close modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/85 backdrop-blur-sm overflow-hidden">
      <div className="bg-white text-slate-900 rounded-2xl max-w-4xl w-full shadow-2xl border border-slate-300 animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[94vh] overflow-hidden">
        {/* Top Control Bar — Matching OfficialPoModal */}
        <div className="bg-slate-900 text-white px-3 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 text-xs font-bold min-w-0">
            <div className="w-7 h-7 rounded-md bg-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
            <div className="truncate">
              <span className="text-white">Goods Receipt Note (GRN) Resmi GMCC</span>
              <span className="text-slate-400 font-mono ml-2 text-[11px] hidden sm:inline">[{grn.grnNumber}]</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <label className="flex items-center gap-1.5 cursor-pointer bg-slate-800 hover:bg-slate-700 px-2.5 py-2 rounded-lg border border-slate-700 text-[11px] font-semibold text-cyan-300 transition-colors min-h-[38px]">
              <input
                type="checkbox"
                checked={includeReceiptProof}
                onChange={(e) => setIncludeReceiptProof(e.target.checked)}
                className="rounded text-cyan-500 focus:ring-cyan-400 w-3.5 h-3.5 cursor-pointer"
              />
              <FileCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="hidden sm:inline">Sertakan Bukti Nota</span>
              <span className="sm:hidden">Nota</span>
            </label>

            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs shadow transition-colors cursor-pointer min-h-[38px]"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">Cetak Dokumen GRN</span>
              <span className="sm:hidden">Cetak</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
              title="Tutup Jendela GRN"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Document Preview — Matching OfficialPoModal Layout */}
        <div id="official-grn-document" className="overflow-y-auto flex-1 p-4 sm:p-8 space-y-4 text-slate-900 bg-white font-sans text-xs">
          {/* Header Row: GMCC Logo + Address Left, GRN Number Right (Identical to PO) */}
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
                GOODS RECEIPT NOTE (GRN)
              </div>
              <div className="text-base font-black text-slate-900 font-mono mt-0.5">
                {grn.grnNumber}
              </div>
              <div className="text-[9.5px] text-slate-500 mt-0.5">
                Ref PO: <span className="font-mono font-bold text-slate-700">{grn.poNumber}</span>
              </div>
            </div>
          </div>

          {/* Metadata Box: Vendor Left, Receiving Info Right (Identical to PO) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 p-3 rounded-lg bg-slate-50 border border-slate-300 text-[10.5px]">
            <div className="space-y-0.5">
              <div className="uppercase font-bold text-slate-500 text-[9px] tracking-wider">VENDOR / REKANAN:</div>
              <div className="font-black text-slate-900 text-xs">{vendorInfo.name !== '-' ? vendorInfo.name : grn.vendorName}</div>
              {vendorInfo.address && vendorInfo.address !== '-' && (
                <div className="text-[10px] text-slate-700 leading-snug">
                  {vendorInfo.address}{vendorInfo.contactPerson ? ` • ${vendorInfo.contactPerson}` : ''}
                </div>
              )}
              {vendorInfo.phone && vendorInfo.phone !== '-' && (
                <div className="text-[10px] text-slate-600">Telp: {vendorInfo.phone}</div>
              )}
              <div className="text-slate-700">
                <span className="font-bold text-slate-500">No. Surat Jalan: </span>
                <span className="font-mono font-bold text-slate-900">{grn.deliveryOrderNumber || '-'}</span>
              </div>
              {grn.receiptProofNumber && (
                <div className="text-slate-600">
                  <span className="font-bold text-slate-500">No. Nota Fisik: </span>
                  <span className="font-mono font-semibold">{grn.receiptProofNumber}</span>
                </div>
              )}
            </div>

            <div className="space-y-0.5 sm:text-right">
              <div>
                <span className="text-slate-500 font-bold">Tgl Penerimaan: </span>
                <span className="font-mono font-bold text-slate-900">{cleanReceiptDate}</span>
              </div>
              <div>
                <span className="text-slate-500 font-bold">Petugas Pemeriksa: </span>
                <span className="font-semibold text-slate-800">{receiverName}</span>
              </div>
              <div>
                <span className="text-slate-500 font-bold">Cost Center Pembebanan: </span>
                <span className="font-bold text-cyan-800">{grnCostCenter}</span>
              </div>
              <div className="text-slate-700">
                <span className="font-bold text-slate-500">Pos Terima: </span>
                <span>{OFFICIAL_GMCC_ADDRESS}</span>
              </div>
            </div>
          </div>

          {/* Table of Received Items (Horizontally scrollable on mobile, exact PO styling) */}
          <div className="border border-slate-300 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[10px]">
                <thead className="bg-slate-100 text-slate-900 uppercase font-bold text-[9px] border-b border-slate-300">
                  <tr>
                    <th className="px-2 py-2 w-8 text-center border-r border-slate-200">NO</th>
                    <th className="px-2.5 py-2 border-r border-slate-200">DESKRIPSI BARANG &amp; SPESIFIKASI</th>
                    <th className="px-2 py-2 text-center w-14 border-r border-slate-200">SATUAN</th>
                    <th className="px-2 py-2 text-center w-12 border-r border-slate-200">PO</th>
                    <th className="px-2 py-2 text-center w-14 border-r border-slate-200">TERIMA</th>
                    <th className="px-2 py-2 text-center w-12 border-r border-slate-200">TOLAK</th>
                    <th className="px-2.5 py-2 text-right w-24 border-r border-slate-200">HARGA (IDR)</th>
                    <th className="px-2.5 py-2 text-right w-28 border-r border-slate-200">TOTAL (IDR)</th>
                    <th className="px-2 py-2 text-center w-20">KONDISI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {grn.items.map((it, idx) => {
                    const qtyRecv = toSafeNumber(it.qtyReceived);
                    const unitPrice = resolveLineUnitPrice(
                      toSafeNumber(it.unitPriceNota) > 0 ? it.unitPriceNota : it.unitPricePO,
                      it.totalPriceNota,
                      qtyRecv
                    );
                    const lineTotal = toSafeNumber(it.totalPriceNota) || unitPrice * qtyRecv;
                    return (
                      <tr key={it.poItemId || `${it.itemId}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="px-2 py-2 text-center font-mono text-slate-600 font-bold border-r border-slate-100">{idx + 1}</td>
                        <td className="px-2.5 py-2 border-r border-slate-100">
                          <div className="font-bold text-slate-900 text-[10.5px]">{it.itemName}</div>
                          {it.specification && (
                            <div className="text-[9px] text-slate-600 font-normal leading-snug mt-0.5">
                              Spesifikasi: {it.specification}
                            </div>
                          )}
                          {it.remarks && (
                            <div className="text-[9px] text-slate-500 italic mt-0.5">Catatan: {it.remarks}</div>
                          )}
                        </td>
                        <td className="px-2 py-2 text-center text-slate-700 font-semibold border-r border-slate-100">{it.unit}</td>
                        <td className="px-2 py-2 text-center font-mono text-slate-600 border-r border-slate-100">{toSafeNumber(it.qtyOrdered)}</td>
                        <td className="px-2 py-2 text-center font-mono font-bold text-emerald-700 border-r border-slate-100">{qtyRecv}</td>
                        <td className={`px-2 py-2 text-center font-mono font-bold border-r border-slate-100 ${toSafeNumber(it.qtyRejected) > 0 ? 'text-rose-700' : 'text-slate-400'}`}>
                          {toSafeNumber(it.qtyRejected)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono text-slate-700 border-r border-slate-100">
                          {formatRupiah(unitPrice)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-black text-slate-900 border-r border-slate-100">
                          {formatRupiah(lineTotal)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold text-[9px]">
                            {it.condition || 'Baik'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Notes + Subtotal, PPh 23, and Net Total (Identical to PO Totals Block) */}
          <div className="flex flex-col sm:flex-row justify-between items-start gap-3 pt-1">
            <div className="space-y-2 flex-1 max-w-md w-full">
              {grn.notes && (
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-300 text-[10px] text-slate-700">
                  <div className="text-[9px] uppercase font-bold text-slate-500 mb-0.5">Catatan Gudang Receiving:</div>
                  <div>{grn.notes}</div>
                </div>
              )}
              <div className="flex items-center gap-2 text-[10px]">
                <span className="font-bold uppercase text-[9px] text-slate-500">Status Pembayaran:</span>
                <span
                  className={`px-2 py-0.5 rounded text-[9.5px] font-bold ${
                    grn.paymentStatus === 'UNPAID_AP'
                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                      : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                  }`}
                >
                  {paymentStatusLabel}
                </span>
              </div>
            </div>

            <div className="w-full sm:w-72 space-y-1 p-2.5 rounded-lg bg-slate-50 border border-slate-300 text-[10.5px]">
              <div className="flex justify-between text-slate-700">
                <span>Subtotal Nota Diaudit:</span>
                <span className="font-mono font-bold">{formatRupiah(grn.totalInvoiceAudited)}</span>
              </div>
              {grn.taxPPh23Applicable && (
                <div className="flex justify-between text-amber-700 border-b border-slate-300 pb-1">
                  <span>{isPph23Added ? 'Tambahan PPh 23 (+2%):' : 'Potongan PPh 23 (-2%):'}</span>
                  <span className="font-mono font-bold">{isPph23Added ? '+' : '-'} {formatRupiah(pph23Amount)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 font-black text-xs text-slate-900 border-t border-slate-200">
                <span>TOTAL BERSIH (NETTO):</span>
                <span className="font-mono text-cyan-800 text-sm font-black">{formatRupiah(netPayable)}</span>
              </div>
            </div>
          </div>

          {/* Lembar Otorisasi & Pengesahan (Matching OfficialPoModal Signature Cards) */}
          <div className="pt-2 border-t-2 border-slate-900">
            <div className="text-[9.5px] text-slate-700 uppercase font-extrabold text-center tracking-wider mb-2">
              LEMBAR OTORISASI &amp; PENGESAHAN PENERIMAAN BARANG GMCC
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-center text-[9px]">
              <div className="border border-slate-300 rounded p-2 bg-slate-50 flex flex-col justify-between min-h-[100px]">
                <div className="uppercase font-bold text-slate-700 text-[8.5px]">
                  Petugas Penerimaan (Purchasing &amp; Receiving)
                </div>
                <div className="h-12 flex items-center justify-center my-0.5">
                  <img
                    src={receiverSig}
                    alt="TTD Petugas Receiving"
                    className="max-h-11 max-w-full object-contain"
                  />
                </div>
                <div className="border-t border-slate-300 pt-1">
                  <div className="font-bold text-slate-900 truncate">{receiverName}</div>
                  <div className="text-[8px] text-slate-500">Diverifikasi Fisik Gudang GMCC</div>
                </div>
              </div>

              <div className="border border-slate-300 rounded p-2 bg-slate-50 flex flex-col justify-between min-h-[100px]">
                <div className="uppercase font-bold text-slate-700 text-[8.5px]">
                  Dept Request / Pemohon Barang
                </div>
                <div className="h-12 flex items-center justify-center my-0.5">
                  <img
                    src={requestorSig}
                    alt="TTD Pemohon Dept"
                    className="max-h-11 max-w-full object-contain"
                  />
                </div>
                <div className="border-t border-slate-300 pt-1">
                  <div className="font-bold text-slate-900 truncate">{requestorName}</div>
                  <div className="text-[8px] text-slate-500 truncate">{requestorSubtitle}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Footer Note (Identical to PO) */}
          <div className="text-center text-[8.5px] text-slate-500 border-t border-dashed border-slate-300 pt-2 flex items-center justify-center gap-1.5">
            <CheckCircle className="w-3 h-3 text-cyan-600 shrink-0" />
            <span>Dokumen sah terverifikasi GMCC Enterprise Hub • Dicetak dari sistem pengadaan resmi GOLO MORI CONVENTION CENTER by ITDC</span>
          </div>

          {/* Optional Attachment Preview: Physical Receipt Scans */}
          {includeReceiptProof && (
            <div className="pt-5 border-t-2 border-slate-900 mt-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-300 pb-2">
                <div>
                  <h2 className="text-xs font-black text-slate-900 uppercase">
                    Lampiran Bukti Fisik Nota &amp; Surat Jalan Supplier
                  </h2>
                  <p className="text-[9.5px] text-slate-500">
                    {proofList.length} dokumen arsip fisik terlampir (akan dicetak otomatis pada halaman lampiran)
                  </p>
                </div>
                <span className="font-mono text-[10px] font-bold text-slate-700">
                  GRN Ref: {grn.grnNumber}
                </span>
              </div>

              <div className="space-y-3">
                {proofList.map((proof) => (
                  <div key={proof.id} className="border border-slate-300 rounded-lg overflow-hidden bg-white">
                    <div className="bg-slate-100 border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                      <div className="font-bold text-slate-900">
                        NOTA #{proof.orderIndex} DARI {proofList.length} •{' '}
                        <span className="font-mono text-cyan-800">{proof.proofNumber}</span>
                      </div>
                      <span className="text-slate-600">{proof.caption}</span>
                    </div>
                    <div className="p-3 bg-slate-50 flex items-center justify-center min-h-[220px] max-h-[380px]">
                      <img
                        src={proof.imageUrl}
                        alt={`Bukti Fisik Nota ${proof.proofNumber}`}
                        className="max-h-[340px] max-w-full object-contain"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Sticky Bar */}
        <div className="bg-slate-100 border-t border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-slate-600 font-mono truncate">
            No. GRN: <span className="font-bold text-slate-900">{grn.grnNumber}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs flex items-center gap-1.5 shadow transition-colors min-h-[40px]"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak / PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center gap-1.5 shadow transition-colors min-h-[40px]"
            >
              <X className="w-4 h-4" />
              <span>Tutup</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
