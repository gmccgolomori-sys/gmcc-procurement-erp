import React, { useState } from 'react';
import { 
  PurchaseRequisition, 
  PurchaseOrder, 
  UserAccount, 
  Vendor,
  POItemLine,
  isStrictBppCoa,
  isEventCoa,
  OutletDestination,
  canApprovePRStage,
  isFinanceDeptHead,
  findFinanceDeptHeadUser,
  isPurchasingApprover,
  findPurchasingApproverUser,
  resolveVendorContact,
  toSafeNumber,
  resolveLineUnitPrice
} from '../types/procurement';
import { OFFICIAL_GMCC_ADDRESS, SAMPLE_SIGNATURES } from '../data/procurementMock';
import { allocateDocumentNumber } from '../utils/documentNumbering';
import { 
  CheckCircle2, 
  XCircle, 
  Clock, 
  ShieldCheck, 
  AlertCircle, 
  ArrowRight, 
  UserCheck, 
  Package,
  FileCheck,
  Building2,
  DollarSign,
  RefreshCw
} from 'lucide-react';

interface ApprovalCenterViewProps {
  prs: PurchaseRequisition[];
  pos?: PurchaseOrder[];
  vendors?: Vendor[];
  currentUser: UserAccount;
  allUsers: UserAccount[];
  onUpdatePRStatus: (updatedPr: PurchaseRequisition) => void;
  onCreatePOFromApprovedPR: (newPO: PurchaseOrder) => void;
}

export const ApprovalCenterView: React.FC<ApprovalCenterViewProps> = ({
  prs,
  pos = [],
  vendors = [],
  currentUser,
  allUsers,
  onUpdatePRStatus,
  onCreatePOFromApprovedPR
}) => {
  const [selectedPrForAction, setSelectedPrForAction] = useState<PurchaseRequisition | null>(null);
  const [actionType, setActionType] = useState<'PURCHASING' | 'FINANCE' | 'HOD' | 'GM' | null>(null);
  const [approvalNotes, setApprovalNotes] = useState('');
  const [isConfirmingApproval, setIsConfirmingApproval] = useState(false);
  const [activeApprovalTab, setActiveApprovalTab] = useState<'PENDING' | 'REJECTED' | 'APPROVED'>('PENDING');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [prForRejection, setPrForRejection] = useState<PurchaseRequisition | null>(null);
  const [rejectionReasonInput, setRejectionReasonInput] = useState('');

  const formatRupiah = (val?: number | string) => {
    const num = toSafeNumber(val);
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(num);
  };

  const pendingPrs = prs.filter(p => p.status === 'WAITING_PURCHASING' || p.status === 'WAITING_FINANCE' || p.status === 'WAITING_HOD' || p.status === 'WAITING_GM');
  const rejectedPrs = prs.filter(p => p.status === 'REJECTED');
  const approvedPrs = prs.filter(p => p.status === 'APPROVED' || p.status === 'PO_CREATED');

  const getStageForPRStatus = (status: PurchaseRequisition['status']): 'PURCHASING' | 'FINANCE' | 'GM' | null => {
    if (status === 'WAITING_PURCHASING') return 'PURCHASING';
    if (status === 'WAITING_FINANCE' || status === 'WAITING_HOD') return 'FINANCE';
    if (status === 'WAITING_GM') return 'GM';
    return null;
  };

  const getStageLabel = (stage: 'PURCHASING' | 'FINANCE' | 'HOD' | 'GM'): string => {
    if (stage === 'PURCHASING') return 'Purchasing Officer';
    if (stage === 'FINANCE' || stage === 'HOD') return 'Finance Dept Head';
    return 'General Manager';
  };

  const openApprovalModal = (pr: PurchaseRequisition, stage: 'PURCHASING' | 'FINANCE' | 'HOD' | 'GM') => {
    if (!canApprovePRStage(currentUser, stage)) {
      setFeedbackBanner({
        type: 'error',
        message: `Akses ditolak: Tahap ${getStageLabel(stage)} hanya dapat disetujui oleh akun ${getStageLabel(stage)} yang berwenang.`
      });
      return;
    }
    setFeedbackBanner(null);
    setSelectedPrForAction(pr);
    setActionType(stage);
    setApprovalNotes('');
    setIsConfirmingApproval(true);
  };

  // Direct approval execution - strict per-stage authorization guard
  const executeApprovalDirectly = () => {
    if (!selectedPrForAction || !actionType) return;

    if (!canApprovePRStage(currentUser, actionType)) {
      setFeedbackBanner({
        type: 'error',
        message: `Akses ditolak: Akun Anda (${currentUser.name} - ${currentUser.role}) tidak memiliki wewenang untuk menyetujui tahap ${getStageLabel(actionType)}.`
      });
      setIsConfirmingApproval(false);
      setSelectedPrForAction(null);
      setActionType(null);
      return;
    }

    const pr = selectedPrForAction;
    const expectedStage = getStageForPRStatus(pr.status);
    if (
      (actionType === 'PURCHASING' && expectedStage !== 'PURCHASING') ||
      ((actionType === 'FINANCE' || actionType === 'HOD') && expectedStage !== 'FINANCE') ||
      (actionType === 'GM' && expectedStage !== 'GM')
    ) {
      setFeedbackBanner({
        type: 'error',
        message: `Status PR ${pr.prNumber} sudah berubah dan tidak lagi berada pada tahap ${getStageLabel(actionType)}.`
      });
      setIsConfirmingApproval(false);
      setSelectedPrForAction(null);
      setActionType(null);
      return;
    }

    const nowStr = new Date().toLocaleString('id-ID', { hour12: false });

    let nextStatus = pr.status;
    if (actionType === 'PURCHASING') {
      nextStatus = 'WAITING_FINANCE';
    } else if (actionType === 'FINANCE' || actionType === 'HOD') {
      nextStatus = 'WAITING_GM';
    } else if (actionType === 'GM') {
      nextStatus = 'PO_CREATED';
    }

    const updatedPr: PurchaseRequisition = {
      ...pr,
      status: nextStatus,
      approvalHistory: [
        ...pr.approvalHistory,
        {
          stage: actionType,
          approverName: currentUser.name,
          approverRole: currentUser.role,
          approvedAt: `${nowStr} WITA`,
          notes: approvalNotes || `Disetujui oleh ${currentUser.name} (${getStageLabel(actionType)})`,
          signatureUrl: currentUser.signatureUrl || (
            actionType === 'PURCHASING' ? SAMPLE_SIGNATURES.PURCHASING :
            actionType === 'FINANCE' || actionType === 'HOD' ? SAMPLE_SIGNATURES.FINANCE :
            actionType === 'GM' ? SAMPLE_SIGNATURES.ARI_GM : SAMPLE_SIGNATURES.CHEF
          )
        }
      ]
    };

    onUpdatePRStatus(updatedPr);

    // If GM approves, auto-create the official PO with authentic approver signatures per stage
    if (actionType === 'GM') {
      const isPrBpp = isStrictBppCoa(pr.coaName, pr.coaCode);
      const isPrEvent = isEventCoa(pr.coaName, pr.coaCode);

      const poItems: POItemLine[] = pr.items.map((it, idx) => {
        const itemCoa = it.coaName || pr.coaName;
        const itemCoaCode = it.coaCode || pr.coaCode;
        const isItemBpp = isStrictBppCoa(itemCoa, itemCoaCode);
        const isItemEvent = isEventCoa(itemCoa, itemCoaCode);
        const initialOutlet: OutletDestination | undefined = isItemBpp
          ? (it.outletDestination === 'MICE' ? 'MICE' : 'NUKA')
          : (isItemEvent ? (it.outletDestination || 'NONE') : undefined);
        const qtyOrdered = toSafeNumber(it.quantityRequested);
        const unitPrice = resolveLineUnitPrice(it.estimatedPrice, it.totalEstimated, qtyOrdered);
        const totalPrice = toSafeNumber(it.totalEstimated) || Math.round(qtyOrdered * unitPrice);

        return {
          id: `poi-${Date.now()}-${idx}`,
          itemId: it.itemId,
          itemName: it.itemName,
          specification: it.specification,
          unit: it.unit,
          quantityOrdered: qtyOrdered,
          unitPrice,
          totalPrice,
          quantityReceived: 0,
          outletDestination: initialOutlet,
          coaName: itemCoa,
          coaCode: itemCoaCode,
          costCenterName: it.costCenterName || pr.costCenterName
        };
      });

      const subtotal = toSafeNumber(pr.subtotalEstimated) || poItems.reduce((sum, it) => sum + it.totalPrice, 0);
      const isTaxable = false;
      const taxRate = 0;
      const taxPpn = 0;
      const grandTotal = subtotal;
      const poNumber = allocateDocumentNumber('PO', pos.map(p => p.poNumber));
      const todayIso = new Date().toISOString().split('T')[0];

      // Resolve actual approvers from approvalHistory with strict role validation
      const requesterAccount = allUsers.find(u => u.id === pr.requesterId || u.name === pr.requesterName);

      const purchasingHistoryEntry = [...updatedPr.approvalHistory]
        .reverse()
        .find(h => h.stage === 'PURCHASING' && h.approverRole === 'PURCHASING');
      const purchasingHistoryUser = purchasingHistoryEntry
        ? allUsers.find(u => u.name.trim().toLowerCase() === purchasingHistoryEntry.approverName.trim().toLowerCase() && isPurchasingApprover(u))
        : undefined;
      const purchasingAccount = purchasingHistoryUser || findPurchasingApproverUser(allUsers);

      const financeHistoryEntry = [...updatedPr.approvalHistory]
        .reverse()
        .find(h => (h.stage === 'FINANCE' || h.stage === 'HOD') && h.approverRole === 'DEPT_HEAD');
      const financeHistoryUser = financeHistoryEntry
        ? allUsers.find(u => u.name.trim().toLowerCase() === financeHistoryEntry.approverName.trim().toLowerCase() && isFinanceDeptHead(u))
        : undefined;
      const financeAccount = financeHistoryUser || findFinanceDeptHeadUser(allUsers);

      const resolvedVendor = resolveVendorContact(vendors, {
        vendorId: pr.suggestedVendorId,
        vendorName: pr.suggestedVendorName
      });

      const newPO: PurchaseOrder = {
        id: `po-${Date.now()}`,
        poNumber,
        prId: pr.id,
        prNumber: pr.prNumber,
        orderDate: todayIso,
        expectedDeliveryDate: pr.requiredDate,
        vendorId: resolvedVendor.vendorId || pr.suggestedVendorId || '',
        vendorName: resolvedVendor.name !== '-' ? resolvedVendor.name : (pr.suggestedVendorName || 'Vendor GMCC'),
        vendorAddress: resolvedVendor.address,
        vendorPhone: resolvedVendor.phone,
        deliveryAddress: OFFICIAL_GMCC_ADDRESS,
        department: pr.department,
        costCenterName: pr.costCenterName,
        coaName: pr.coaName || pr.items[0]?.coaName,
        coaCode: pr.coaCode || pr.items[0]?.coaCode,
        outletDestination: (isPrBpp || isPrEvent) ? pr.outletDestination : undefined,
        items: poItems,
        subtotal,
        isTaxable,
        taxRate,
        taxPpn,
        grandTotal,
        paymentTerms: resolvedVendor.paymentTermsLabel,
        notes: pr.notes?.trim() || undefined,
        status: 'ISSUED',
        signatures: {
          requestor: { 
            name: pr.requesterName, 
            date: pr.requestDate, 
            signed: true,
            signatureUrl: requesterAccount?.signatureUrl || SAMPLE_SIGNATURES.CHEF
          },
          purchasingOfficer: { 
            name: purchasingAccount?.name || purchasingHistoryEntry?.approverName || 'Maria Eva', 
            date: todayIso, 
            signed: true,
            signatureUrl: purchasingAccount?.signatureUrl || purchasingHistoryEntry?.signatureUrl || SAMPLE_SIGNATURES.PURCHASING
          },
          financeManager: { 
            name: financeAccount?.name || 'I Made Arya Dwi Semara Putra', 
            date: todayIso, 
            signed: true,
            signatureUrl: financeAccount?.signatureUrl || (financeHistoryUser ? financeHistoryEntry?.signatureUrl : undefined) || SAMPLE_SIGNATURES.FINANCE
          },
          generalManager: { 
            name: currentUser.name, 
            date: todayIso, 
            signed: true,
            signatureUrl: currentUser.signatureUrl || SAMPLE_SIGNATURES.ARI_GM
          }
        }
      };

      onCreatePOFromApprovedPR(newPO);
      setFeedbackBanner({
        type: 'success',
        message: `PR ${pr.prNumber} disetujui penuh oleh General Manager dan Surat Pesanan resmi ${poNumber} telah otomatis diterbitkan.`
      });
    } else {
      setFeedbackBanner({
        type: 'success',
        message: `Persetujuan tahap ${getStageLabel(actionType)} oleh ${currentUser.name} berhasil dicatat. PR ${pr.prNumber} diteruskan ke tahap berikutnya.`
      });
    }

    setIsConfirmingApproval(false);
    setSelectedPrForAction(null);
    setActionType(null);
    setApprovalNotes('');
  };

  const openRejectModal = (pr: PurchaseRequisition) => {
    const stage = getStageForPRStatus(pr.status);
    if (!stage || !canApprovePRStage(currentUser, stage)) {
      setFeedbackBanner({
        type: 'error',
        message: 'Akses ditolak: Hanya approver resmi pada tahap aktif yang berwenang menolak PR ini.'
      });
      return;
    }
    setFeedbackBanner(null);
    setPrForRejection(pr);
    setRejectionReasonInput('Anggaran cost center tidak mencukupi atau spesifikasi item perlu diverifikasi ulang');
  };

  const confirmRejectPR = () => {
    if (!prForRejection) return;
    const stage = getStageForPRStatus(prForRejection.status);
    if (!stage || !canApprovePRStage(currentUser, stage)) {
      setPrForRejection(null);
      return;
    }
    const reason = rejectionReasonInput.trim();
    if (!reason) return;

    const nowStr = new Date().toLocaleString('id-ID', { hour12: false });
    const updatedPr: PurchaseRequisition = {
      ...prForRejection,
      status: 'REJECTED',
      rejectionReason: reason,
      approvalHistory: [
        ...prForRejection.approvalHistory,
        {
          stage: 'REQUISITION_REVISED',
          approverName: `${currentUser.name} (${currentUser.role})`,
          approverRole: currentUser.role,
          approvedAt: `${nowStr} WITA`,
          notes: `DITOLAK / DIKEMBALIKAN KE REQUESTER: ${reason}`
        }
      ]
    };
    onUpdatePRStatus(updatedPr);
    setFeedbackBanner({
      type: 'success',
      message: `PR ${prForRejection.prNumber} ditolak dan dikembalikan ke pemohon (${prForRejection.requesterName}) untuk revisi.`
    });
    setPrForRejection(null);
    setRejectionReasonInput('');
  };

  const handleResubmitPR = (pr: PurchaseRequisition) => {
    const nowStr = new Date().toLocaleString('id-ID', { hour12: false });
    const updatedPr: PurchaseRequisition = {
      ...pr,
      status: 'WAITING_PURCHASING',
      approvalHistory: [
        ...pr.approvalHistory,
        {
          stage: 'REQUISITION_REVISED',
          approverName: `${currentUser.name} (${currentUser.role})`,
          approverRole: currentUser.role,
          approvedAt: `${nowStr} WITA`,
          notes: 'Diajukan kembali oleh Requester ke antrian audit Purchasing setelah revisi dokumen'
        }
      ]
    };
    onUpdatePRStatus(updatedPr);
    setFeedbackBanner({
      type: 'success',
      message: `PR ${pr.prNumber} berhasil diajukan kembali ke antrian persetujuan Purchasing.`
    });
  };

  // Strict per-stage separation of duties:
  // Purchasing (Eva only), Finance Dept Head (Arya only), GM (General Manager only)
  const canApprovePurchasing = canApprovePRStage(currentUser, 'PURCHASING');
  const canApproveFinance = canApprovePRStage(currentUser, 'FINANCE');
  const canApproveGM = canApprovePRStage(currentUser, 'GM');

  const purchasingOwnerName = findPurchasingApproverUser(allUsers)?.name || 'Maria Eva';
  const financeDeptHeadName = findFinanceDeptHeadUser(allUsers)?.name || 'I Made Arya Dwi Semara Putra';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl font-extrabold text-white tracking-tight flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-amber-400" />
          Approval Center (Alur Persetujuan Bertingkat)
        </h1>
        <p className="text-xs text-slate-400">
          Otorisasi dikunci ketat per jabatan: Purchasing ({purchasingOwnerName}) → Finance Dept Head ({financeDeptHeadName}) → General Manager.
        </p>
      </div>

      {feedbackBanner && (
        <div className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
          feedbackBanner.type === 'success'
            ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
            : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
        }`}>
          <div className="flex items-center gap-2">
            {feedbackBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{feedbackBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="text-slate-300 hover:text-white font-bold px-1.5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Sequential Flow Indicator */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl text-xs">
        <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-800/80 border border-slate-700">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/20 text-cyan-400 font-bold flex items-center justify-center shrink-0">
            1
          </div>
          <div>
            <div className="font-bold text-white">Pengajuan Requestor</div>
            <div className="text-[10px] text-slate-400">Head Chef & Dept Staff</div>
          </div>
        </div>

        <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-800/80 border border-slate-700">
          <div className="w-7 h-7 rounded-lg bg-teal-500/20 text-teal-400 font-bold flex items-center justify-center shrink-0">
            2
          </div>
          <div>
            <div className="font-bold text-white">Audit Purchasing</div>
            <div className="text-[10px] text-slate-400">Verifikasi penawaran vendor</div>
          </div>
        </div>

        <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-800/80 border border-slate-700">
          <div className="w-7 h-7 rounded-lg bg-indigo-500/20 text-indigo-400 font-bold flex items-center justify-center shrink-0">
            3
          </div>
          <div>
            <div className="font-bold text-white">Persetujuan Finance</div>
            <div className="text-[10px] text-slate-400">Oleh Dept Head Finance</div>
          </div>
        </div>

        <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-800/80 border border-slate-700">
          <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 font-bold flex items-center justify-center shrink-0">
            4
          </div>
          <div>
            <div className="font-bold text-white">General Manager</div>
            <div className="text-[10px] text-slate-400">Otorisasi & Penerbitan PO</div>
          </div>
        </div>
      </div>

      {/* Tab Navigation: Menunggu, Ditolak/Revisi, Disetujui */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setActiveApprovalTab('PENDING')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
            activeApprovalTab === 'PENDING'
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-lg'
              : 'text-slate-400 hover:text-white bg-slate-900 border border-slate-800'
          }`}
        >
          <Clock className="w-3.5 h-3.5 text-amber-400" />
          <span>Menunggu Persetujuan ({pendingPrs.length})</span>
        </button>

        <button
          onClick={() => setActiveApprovalTab('REJECTED')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
            activeApprovalTab === 'REJECTED'
              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-lg'
              : 'text-slate-400 hover:text-white bg-slate-900 border border-slate-800'
          }`}
        >
          <XCircle className="w-3.5 h-3.5 text-rose-400" />
          <span>Ditolak / Dikembalikan ({rejectedPrs.length})</span>
        </button>

        <button
          onClick={() => setActiveApprovalTab('APPROVED')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
            activeApprovalTab === 'APPROVED'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-lg'
              : 'text-slate-400 hover:text-white bg-slate-900 border border-slate-800'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>Riwayat Disetujui / Terbit PO ({approvedPrs.length})</span>
        </button>
      </div>

      {/* Main List */}
      <div className="space-y-4">
        {activeApprovalTab === 'PENDING' && (
          pendingPrs.length === 0 ? (
            <div className="p-12 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-3">
              <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto opacity-70" />
              <div className="text-white font-bold text-base">Tidak Ada PR yang Menunggu Persetujuan</div>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Seluruh pengajuan barang telah diproses atau diterbitkan menjadi Purchase Order (PO).
              </p>
            </div>
          ) : (
            pendingPrs.map((pr) => {
              const isWaitingPurchasing = pr.status === 'WAITING_PURCHASING';
              const isWaitingFinance = pr.status === 'WAITING_FINANCE' || pr.status === 'WAITING_HOD';
              const isWaitingGM = pr.status === 'WAITING_GM';
              const canRejectCurrentPr = 
                (isWaitingPurchasing && canApprovePurchasing) ||
                (isWaitingFinance && canApproveFinance) ||
                (isWaitingGM && canApproveGM);

              return (
                <div 
                  key={pr.id} 
                  className="p-5 md:p-6 rounded-2xl bg-slate-900 border border-slate-800 hover:border-slate-700 transition-all shadow-xl space-y-4"
                >
                  {/* Top PR Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-cyan-400 font-bold text-sm bg-cyan-950 px-2.5 py-0.5 rounded border border-cyan-800">
                          {pr.prNumber}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          pr.urgency === 'CRITICAL' || pr.urgency === 'EVENT_CRITICAL'
                            ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20 animate-pulse'
                            : pr.urgency === 'URGENT'
                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                            : 'bg-slate-800 text-slate-300'
                        }`}>
                          Urgensi: {pr.urgency}
                        </span>
                        <span className="text-xs text-slate-400">• Tgl Pengajuan: {pr.requestDate}</span>
                      </div>
                      <div className="text-xs text-slate-300 flex items-center gap-1.5 font-medium">
                        <span>Pemohon:</span>
                        <span className="text-white font-bold">{pr.requesterName}</span>
                        <span className="text-slate-500">|</span>
                        <span>Dept: <b className="text-slate-200">{pr.department}</b></span>
                        <span className="text-slate-500">|</span>
                        <span>Cost Center: <b className="text-cyan-300">{pr.costCenterName || pr.costCenterCode}</b></span>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-[10px] uppercase font-bold text-slate-400">Total Estimasi Anggaran</div>
                      <div className="text-lg font-black text-cyan-400 font-mono">
                        {formatRupiah(pr.subtotalEstimated)}
                      </div>
                    </div>
                  </div>

                  {/* Purpose & Cost Center Info */}
                  <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs space-y-1">
                    <div className="text-slate-400 font-medium">Tujuan / Keperluan Pengadaan:</div>
                    <div className="text-slate-200 font-medium">{pr.purpose}</div>
                    {pr.notes && (
                      <div className="text-[11px] text-amber-200 pt-1.5 border-t border-slate-800 mt-1.5 whitespace-pre-wrap">
                        <b className="text-amber-300">Catatan / Note Pemohon:</b> {pr.notes}
                      </div>
                    )}
                    {pr.costControlReview && (
                      <div className="text-[11px] text-cyan-300 pt-1 border-t border-slate-800 mt-1">
                        <b>Verifikasi Anggaran:</b> {pr.costControlReview}
                      </div>
                    )}
                  </div>

                  {/* Items List Table */}
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950/80 text-slate-400 text-[11px] font-semibold">
                        <tr>
                          <th className="px-3 py-2">No</th>
                          <th className="px-3 py-2">Nama Barang &amp; Spesifikasi</th>
                          <th className="px-3 py-2 text-center">Satuan</th>
                          <th className="px-3 py-2 text-center">Qty</th>
                          <th className="px-3 py-2 text-right">Estimasi Harga</th>
                          <th className="px-3 py-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 text-slate-300">
                        {pr.items.map((item, idx) => (
                          <tr key={item.id} className="hover:bg-slate-800/30">
                            <td className="px-3 py-2 text-slate-500 font-mono">{idx + 1}</td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-white">{item.itemName}</div>
                              {item.specification && (
                                <div className="text-[10px] text-slate-400">{item.specification}</div>
                              )}
                            </td>
                            <td className="px-3 py-2 text-center">{item.unit}</td>
                            <td className="px-3 py-2 text-center font-mono font-bold text-white">{item.quantityRequested}</td>
                            <td className="px-3 py-2 text-right font-mono">{formatRupiah(item.estimatedPrice)}</td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-cyan-400">{formatRupiah(item.totalEstimated)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Approval Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-400">Status Saat Ini:</span>
                      <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs font-bold flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        {pr.status.replace('_', ' ')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Tolak & Kembalikan hanya untuk approver sah pada tahap persetujuan ini */}
                      {canRejectCurrentPr && (
                        <button
                          onClick={() => openRejectModal(pr)}
                          className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Tolak &amp; Kembalikan</span>
                        </button>
                      )}

                      {/* Step 1: Purchasing Approval (Hanya Purchasing / Eva) */}
                      {isWaitingPurchasing && (
                        <button
                          onClick={() => openApprovalModal(pr, 'PURCHASING')}
                          disabled={!canApprovePurchasing}
                          title={canApprovePurchasing ? 'Setujui tahap Purchasing' : `Khusus Purchasing (${purchasingOwnerName})`}
                          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md ${
                            canApprovePurchasing
                              ? 'bg-teal-600 hover:bg-teal-500 text-white shadow-teal-600/20'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {canApprovePurchasing ? 'Persetujuan Purchasing' : `Menunggu Purchasing (${purchasingOwnerName})`}
                          </span>
                        </button>
                      )}

                      {/* Step 2: Finance Dept Head Approval (Hanya Finance Dept Head / Arya) */}
                      {isWaitingFinance && (
                        <button
                          onClick={() => openApprovalModal(pr, 'FINANCE')}
                          disabled={!canApproveFinance}
                          title={canApproveFinance ? 'Setujui tahap Finance Dept Head' : `Khusus Finance Dept Head (${financeDeptHeadName})`}
                          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md ${
                            canApproveFinance
                              ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/20'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {canApproveFinance ? 'Persetujuan Finance Dept Head' : `Khusus Finance Dept Head (${financeDeptHeadName})`}
                          </span>
                        </button>
                      )}

                      {/* Step 3: GM Final Approval (Hanya General Manager) */}
                      {isWaitingGM && (
                        <button
                          onClick={() => openApprovalModal(pr, 'GM')}
                          disabled={!canApproveGM}
                          title={canApproveGM ? 'Setujui & Terbitkan PO resmi' : 'Khusus General Manager'}
                          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md ${
                            canApproveGM
                              ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/20'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                          }`}
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            {canApproveGM ? 'Persetujuan GM (Terbitkan PO)' : 'Khusus General Manager'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )
        )}

        {/* TAB 2: DITOLAK / DIKEMBALIKAN KE REQUESTER */}
        {activeApprovalTab === 'REJECTED' && (
          rejectedPrs.length === 0 ? (
            <div className="p-12 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-3">
              <CheckCircle2 className="w-12 h-12 text-slate-500 mx-auto opacity-70" />
              <div className="text-white font-bold text-base">Tidak Ada Dokumen PR yang Ditolak</div>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Seluruh pengadaan berjalan lancar tanpa penolakan atau revisi anggaran.
              </p>
            </div>
          ) : (
            rejectedPrs.map((pr) => (
              <div key={pr.id} className="p-5 md:p-6 rounded-2xl bg-slate-900 border border-rose-500/30 shadow-xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-rose-500/20 pb-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-rose-400 font-bold text-sm bg-rose-950/60 px-2.5 py-0.5 rounded border border-rose-800">
                        {pr.prNumber}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                        STATUS: DITOLAK / DIKEMBALIKAN KE REQUESTER
                      </span>
                      <span className="text-xs text-slate-400">• Tgl Pengajuan: {pr.requestDate}</span>
                    </div>
                    <div className="text-xs text-slate-300">
                      Pemohon: <b className="text-white">{pr.requesterName}</b> ({pr.department}) | Cost Center: <b className="text-cyan-300">{pr.costCenterName || pr.costCenterCode}</b>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase font-bold text-slate-400">Nilai Estimasi</div>
                    <div className="text-lg font-black text-rose-300 font-mono">{formatRupiah(pr.subtotalEstimated)}</div>
                  </div>
                </div>

                {/* Rejection Note Alert */}
                <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/30 text-xs space-y-1">
                  <div className="font-bold text-rose-300 flex items-center gap-1.5">
                    <XCircle className="w-4 h-4 text-rose-400" />
                    <span>Catatan Penolakan &amp; Arahan Revisi:</span>
                  </div>
                  <div className="text-slate-200 pl-5 font-medium leading-relaxed">
                    "{pr.rejectionReason || 'Spesifikasi atau anggaran belum sesuai SOP pengadaan.'}"
                  </div>
                </div>

                {/* Audit & Resubmit Actions */}
                <div className="flex items-center justify-between pt-2">
                  <div className="text-[11px] text-slate-400">
                    Dokumen ini tetap tersimpan di sistem untuk diaudit oleh pemohon dan tidak masuk ke daftar pembelian aktif.
                  </div>
                  <button
                    onClick={() => handleResubmitPR(pr)}
                    className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-cyan-600/20"
                    title="Audit selesai, ajukan ulang ke antrian audit Purchasing"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Ajukan Ulang ke Purchasing</span>
                  </button>
                </div>
              </div>
            ))
          )
        )}

        {/* TAB 3: RIWAYAT DISETUJUI */}
        {activeApprovalTab === 'APPROVED' && (
          approvedPrs.length === 0 ? (
            <div className="p-12 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-3">
              <div className="text-white font-bold text-base">Belum Ada Riwayat PR Disetujui</div>
            </div>
          ) : (
            approvedPrs.map((pr) => (
              <div key={pr.id} className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="font-mono text-cyan-400 font-bold text-xs">{pr.prNumber}</div>
                  <div className="text-xs text-white font-medium">{pr.purpose}</div>
                  <div className="text-[11px] text-slate-400">{pr.requesterName} • {pr.department}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold text-emerald-400 font-mono">{formatRupiah(pr.subtotalEstimated)}</div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                    PO Terbit / Disetujui
                  </span>
                </div>
              </div>
            ))
          )
        )}
      </div>

      {/* Confirmation Modal for Approval - FULL DATA & ITEMS LIST */}
      {isConfirmingApproval && selectedPrForAction && actionType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-slate-950/85 backdrop-blur-md overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-3xl w-full p-5 md:p-6 space-y-4 shadow-2xl animate-in fade-in zoom-in-95 my-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Konfirmasi Persetujuan Pengadaan Barang</h3>
                  <p className="text-xs text-slate-400">
                    Tahap: <b className="text-cyan-400 font-bold">{actionType}</b> • No: <span className="font-mono text-cyan-300 font-bold">{selectedPrForAction.prNumber}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsConfirmingApproval(false);
                  setSelectedPrForAction(null);
                  setActionType(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            {/* Comprehensive PR Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-slate-800/60 p-3.5 rounded-xl border border-slate-700/80">
              <div>
                <span className="text-slate-400 text-[11px] block">Pemohon & Departemen:</span>
                <span className="font-bold text-white text-xs">{selectedPrForAction.requesterName}</span>
                <span className="text-slate-400 text-[11px]"> ({selectedPrForAction.department})</span>
              </div>
              <div>
                <span className="text-slate-400 text-[11px] block">Cost Center Pembebanan:</span>
                <span className="font-bold text-cyan-300 text-xs">{selectedPrForAction.costCenterName || selectedPrForAction.costCenterCode}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[11px] block">Tanggal Pengajuan / Target Pakai:</span>
                <span className="font-mono text-slate-200">{selectedPrForAction.requestDate}</span>
                <span className="text-slate-400 mx-1">s/d</span>
                <span className="font-mono text-amber-300">{selectedPrForAction.requiredDate}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[11px] block">Usulan Rekanan Vendor:</span>
                <span className="font-bold text-emerald-300">{selectedPrForAction.suggestedVendorName || 'Belum Ditentukan'}</span>
              </div>
              <div className="sm:col-span-2 pt-1 border-t border-slate-700/60">
                <span className="text-slate-400 text-[11px] block">Keperluan / Alasan Pengadaan:</span>
                <span className="text-slate-200 italic font-medium">{selectedPrForAction.purpose}</span>
              </div>
            </div>

            {/* FULL DATA: Table of what is being purchased in this PR */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-white uppercase text-[11px]">Daftar Barang yang Diajukan:</span>
                <span className="text-[11px] text-slate-400">{selectedPrForAction.items.length} Item Barang</span>
              </div>
              <div className="border border-slate-700 rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-800 text-slate-400 uppercase text-[10px] font-bold sticky top-0">
                    <tr>
                      <th className="px-3 py-2 w-8 text-center">No</th>
                      <th className="px-3 py-2">Nama Barang & Spesifikasi Detail</th>
                      <th className="px-3 py-2 text-center w-16">Satuan</th>
                      <th className="px-3 py-2 text-center w-16">Qty</th>
                      <th className="px-3 py-2 text-right w-28">Harga Est.</th>
                      <th className="px-3 py-2 text-right w-32">Total Est.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-slate-300 bg-slate-900/50">
                    {selectedPrForAction.items.map((it, idx) => (
                      <tr key={it.id || idx} className="hover:bg-slate-800/40">
                        <td className="px-3 py-2 text-center font-mono text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-2">
                          <div className="font-bold text-white">{it.itemName}</div>
                          {it.specification && (
                            <div className="text-[10px] text-cyan-300 font-normal">Spesifikasi: {it.specification}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center font-mono text-slate-400">{it.unit}</td>
                        <td className="px-3 py-2 text-center font-mono font-bold text-white">{it.quantityRequested}</td>
                        <td className="px-3 py-2 text-right font-mono text-slate-400">{formatRupiah(it.estimatedPrice)}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-cyan-300">{formatRupiah(it.totalEstimated)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-800/90 font-bold border-t border-slate-700 text-white">
                    <tr>
                      <td colSpan={5} className="px-3 py-2 text-right uppercase text-[10px] text-slate-400">Total Estimasi Anggaran PR:</td>
                      <td className="px-3 py-2 text-right text-cyan-300 font-mono text-sm">{formatRupiah(selectedPrForAction.subtotalEstimated)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-xs">
              <div className="flex items-center gap-3">
                <div className="h-12 w-28 bg-white/5 rounded-lg border border-slate-700 flex items-center justify-center p-1 overflow-hidden">
                  <img
                    src={currentUser.signatureUrl || (
                      currentUser.role === 'GM' ? SAMPLE_SIGNATURES.GM :
                      currentUser.role === 'PURCHASING' ? SAMPLE_SIGNATURES.PURCHASING :
                      currentUser.role === 'DEPT_HEAD' ? SAMPLE_SIGNATURES.FINANCE : SAMPLE_SIGNATURES.CHEF
                    )}
                    alt="Tanda Tangan Digital"
                    className="h-full w-auto object-contain filter invert contrast-125"
                  />
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-semibold">Tanda Tangan Digital Resmi Terlampir</div>
                  <div className="text-white font-bold text-xs">{currentUser.name}</div>
                  <div className="text-cyan-400 text-[10px]">{currentUser.role} • {currentUser.department}</div>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Siap Otorisasi</span>
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Catatan Persetujuan (Opsional)
              </label>
              <textarea
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
                placeholder="Tuliskan catatan arahan, verifikasi penawaran harga, atau persetujuan..."
                rows={2}
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsConfirmingApproval(false);
                  setSelectedPrForAction(null);
                  setActionType(null);
                }}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeApprovalDirectly}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-600/30 flex items-center gap-1.5 transition-all"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Konfirmasi Setujui PR</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rejection Reason Modal */}
      {prForRejection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
          <div className="bg-slate-900 border border-rose-500/40 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 border border-rose-500/30 flex items-center justify-center shrink-0">
                  <XCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Tolak &amp; Kembalikan PR</h3>
                  <p className="text-[11px] text-slate-400 font-mono">{prForRejection.prNumber} • {prForRejection.requesterName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPrForRejection(null)}
                className="p-1 text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Alasan Penolakan / Arahan Revisi (Wajib):
              </label>
              <textarea
                value={rejectionReasonInput}
                onChange={(e) => setRejectionReasonInput(e.target.value)}
                rows={3}
                placeholder="Tuliskan alasan penolakan atau perbaikan yang diperlukan pemohon..."
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPrForRejection(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmRejectPR}
                disabled={!rejectionReasonInput.trim()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <XCircle className="w-4 h-4" />
                <span>Konfirmasi Tolak PR</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
