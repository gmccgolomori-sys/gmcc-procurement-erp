import React, { useState } from 'react';
import { PurchaseRequisition, UserAccount, PRItemLine, Vendor, MasterItem, CostCenter, MAX_PR_LIMIT, toSafeNumber, resolveLineUnitPrice } from '../types/procurement';
import {
  formatDecimalInputValue,
  handleStrictNumericKeyDown,
  handleStrictNumericPaste,
  sanitizeStrictNumericInput
} from '../utils/numericInput';
import { MasterItemAutocomplete } from '../components/MasterItemAutocomplete';
import { 
  FileText, 
  Search, 
  Plus, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  Eye, 
  ShieldCheck,
  Building2,
  Edit,
  Trash2,
  RotateCcw,
  PlusCircle,
  AlertTriangle,
  X
} from 'lucide-react';

interface RequisitionsListViewProps {
  prs: PurchaseRequisition[];
  currentUser: UserAccount;
  vendors?: Vendor[];
  items?: MasterItem[];
  costCenters?: CostCenter[];
  onNavigateToCreate: () => void;
  onNavigateToApproval: () => void;
  onEditPR?: (updatedPr: PurchaseRequisition) => void;
  onDeletePR?: (prId: string) => void;
}

export const RequisitionsListView: React.FC<RequisitionsListViewProps> = ({
  prs,
  currentUser,
  vendors = [],
  items = [],
  costCenters = [],
  onNavigateToCreate,
  onNavigateToApproval,
  onEditPR,
  onDeletePR
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [selectedPrForDetail, setSelectedPrForDetail] = useState<PurchaseRequisition | null>(null);

  // State for PR Editing (Purchasing review adjustment or Dept Head revising rejected PR)
  const [prToEdit, setPrToEdit] = useState<PurchaseRequisition | null>(null);
  const [editPurpose, setEditPurpose] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editUrgency, setEditUrgency] = useState<'NORMAL' | 'URGENT' | 'CRITICAL' | 'EVENT_CRITICAL'>('NORMAL');
  const [editRequiredDate, setEditRequiredDate] = useState('');
  const [editSuggestedVendorId, setEditSuggestedVendorId] = useState('');
  const [editCostCenterCode, setEditCostCenterCode] = useState('');
  const [editCostCenterName, setEditCostCenterName] = useState('');
  const [editItems, setEditItems] = useState<PRItemLine[]>([]);
  const [editRawNumericMap, setEditRawNumericMap] = useState<Record<string, string>>({});
  const [editModalError, setEditModalError] = useState<string | null>(null);
  const [listBanner, setListBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [confirmDeletePrId, setConfirmDeletePrId] = useState<string | null>(null);

  const formatRupiah = (val?: number | string) => {
    const num = toSafeNumber(val);
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(num);
  };

  const isGm = currentUser.role === 'GM';
  const isPurchasingOrAdmin = currentUser.role === 'PURCHASING' || currentUser.role === 'ADMIN';
  const isPrivileged = isPurchasingOrAdmin || isGm || currentUser.role === 'DEPT_HEAD';

  const visiblePrs = isPrivileged
    ? prs
    : prs.filter(p => 
        p.requesterId === currentUser.id ||
        p.requesterName.toLowerCase().includes(currentUser.name.toLowerCase()) ||
        currentUser.name.toLowerCase().includes(p.requesterName.toLowerCase()) ||
        (p.department && currentUser.department && (
          p.department.toLowerCase().includes(currentUser.department.toLowerCase()) || 
          currentUser.department.toLowerCase().includes(p.department.toLowerCase())
        ))
      );

  const filteredPrs = visiblePrs.filter((p) => {
    const matchesSearch = 
      p.prNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.purpose.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.requesterName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.department.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesFilter =
      filterStatus === 'ALL' ||
      p.status === filterStatus ||
      (filterStatus === 'WAITING_FINANCE' && p.status === 'WAITING_HOD');
    return matchesSearch && matchesFilter;
  });

  // Open Edit Modal
  const openEditModal = (pr: PurchaseRequisition) => {
    setPrToEdit(pr);
    setEditPurpose(pr.purpose);
    setEditNotes(pr.notes || '');
    setEditUrgency(pr.urgency);
    setEditRequiredDate(pr.requiredDate);
    setEditSuggestedVendorId(pr.suggestedVendorId || '');
    setEditCostCenterCode(pr.costCenterCode || '');
    setEditCostCenterName(pr.costCenterName || '');
    setEditItems(pr.items.map(it => ({ ...it })));
    setEditRawNumericMap({});
    setEditModalError(null);
  };

  const handleEditItemChange = (idx: number, field: keyof PRItemLine, value: any) => {
    const updated = [...editItems];
    const isNumericField = field === 'quantityRequested' || field === 'estimatedPrice';
    const normalizedVal = isNumericField ? Math.max(0, toSafeNumber(value)) : value;
    const item = { ...updated[idx], [field]: normalizedVal };
    
    if (isNumericField) {
      const qty = field === 'quantityRequested' ? Math.max(0, toSafeNumber(value)) : toSafeNumber(item.quantityRequested);
      const price = field === 'estimatedPrice' ? Math.max(0, toSafeNumber(value)) : toSafeNumber(item.estimatedPrice);
      item.quantityRequested = qty;
      item.estimatedPrice = price;
      item.totalEstimated = Math.round(qty * price);
    }
    
    updated[idx] = item;
    setEditItems(updated);
  };

  const handleEditNumericCellChange = (
    idx: number,
    field: 'quantityRequested' | 'estimatedPrice',
    rawValue: string,
    allowDecimal: boolean
  ) => {
    const result = sanitizeStrictNumericInput(rawValue, allowDecimal);
    if (result.hadInvalidChars) {
      setEditModalError(
        field === 'quantityRequested'
          ? 'Kolom Qty hanya menerima angka dan desimal (contoh: 0,5 atau 1,5) dan tidak menerima huruf atau simbol.'
          : 'Kolom Harga Satuan hanya menerima angka (0-9) dan tidak menerima huruf atau simbol.'
      );
      return;
    }
    setEditModalError(null);
    setEditRawNumericMap(prev => ({ ...prev, [`${idx}:${field}`]: result.cleaned }));
    handleEditItemChange(idx, field, result.value);
  };

  const handleAddNewItemLine = () => {
    const newLine: PRItemLine = {
      id: `pr-item-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      itemId: '',
      itemName: '',
      specification: '',
      unit: '',
      quantityRequested: 1,
      estimatedPrice: 0,
      totalEstimated: 0,
      costCenterName: editCostCenterName || 'F&B Culinary Central Kitchen'
    };
    setEditItems([...editItems, newLine]);
  };

  const handleSelectEditMasterItem = (idx: number, masterItem: MasterItem) => {
    const masterPrice = toSafeNumber(masterItem.lastPurchasePrice || masterItem.lastPrice);
    setEditItems(prev => {
      const next = [...prev];
      const curr = next[idx];
      if (!curr) return prev;
      const qty = toSafeNumber(curr.quantityRequested) > 0 ? toSafeNumber(curr.quantityRequested) : 1;
      next[idx] = {
        ...curr,
        itemId: masterItem.id,
        itemName: masterItem.name,
        specification: masterItem.specification || curr.specification || '',
        unit: masterItem.unit,
        quantityRequested: qty,
        estimatedPrice: masterPrice,
        totalEstimated: Math.round(qty * masterPrice)
      };
      return next;
    });
    setEditRawNumericMap(prev => {
      const copy = { ...prev };
      delete copy[`${idx}:estimatedPrice`];
      return copy;
    });
    setEditModalError(null);
  };

  const handleClearEditMasterItem = (idx: number) => {
    setEditItems(prev => {
      const next = [...prev];
      const curr = next[idx];
      if (!curr) return prev;
      next[idx] = {
        ...curr,
        itemId: '',
        itemName: '',
        specification: '',
        unit: '',
        estimatedPrice: 0,
        totalEstimated: 0
      };
      return next;
    });
  };

  const handleRemoveItemLine = (idx: number) => {
    if (editItems.length <= 1) {
      setEditModalError('PR minimal harus memiliki 1 baris barang.');
      return;
    }
    setEditRawNumericMap({});
    setEditItems(editItems.filter((_, i) => i !== idx));
  };

  const editSubtotal = editItems.reduce((acc, it) => acc + (Number(it.totalEstimated) || 0), 0);
  const isEditOverPrLimit = editSubtotal > MAX_PR_LIMIT;
  const editOverPrAmount = Math.max(0, editSubtotal - MAX_PR_LIMIT);

  const handleSaveEditedPR = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prToEdit || !onEditPR) return;
    setEditModalError(null);

    if (
      editItems.length === 0 ||
      editItems.some(it => !it.itemId || !it.itemName.trim() || !items.some(m => m.id === it.itemId))
    ) {
      setEditModalError('Setiap baris wajib memilih barang yang terdaftar di Master Data. Ketik nama barang lalu pilih dari daftar.');
      return;
    }
    const invalidQty = editItems.find(it => !Number.isFinite(toSafeNumber(it.quantityRequested)) || toSafeNumber(it.quantityRequested) <= 0);
    if (invalidQty) {
      setEditModalError(`Qty barang "${invalidQty.itemName}" harus berupa angka lebih besar dari 0.`);
      return;
    }
    const invalidPrice = editItems.find(it => !Number.isFinite(toSafeNumber(it.estimatedPrice)) || toSafeNumber(it.estimatedPrice) <= 0);
    if (invalidPrice) {
      setEditModalError(`Harga satuan barang "${invalidPrice.itemName}" harus berupa angka lebih besar dari Rp 0.`);
      return;
    }

    const subtotal = editItems.reduce((acc, it) => acc + toSafeNumber(it.quantityRequested) * toSafeNumber(it.estimatedPrice), 0);
    if (subtotal <= 0) {
      setEditModalError('Total estimasi PR harus lebih besar dari Rp 0.');
      return;
    }
    if (subtotal > MAX_PR_LIMIT) {
      setEditModalError(`Total pengajuan PR (${formatRupiah(subtotal)}) tidak boleh melebihi batas maksimal ${formatRupiah(MAX_PR_LIMIT)} agar Petty Cash Rp 50.000.000 tetap aman. Silakan sesuaikan qty/item atau pecah PR.`);
      return;
    }
    const selectedVendor = vendors.find(v => v.id === editSuggestedVendorId);

    // If PR was previously REJECTED, re-submitting resets status to WAITING_PURCHASING
    const isRevisingRejected = prToEdit.status === 'REJECTED';
    const nextStatus = isRevisingRejected ? 'WAITING_PURCHASING' : prToEdit.status;

    const updatedPR: PurchaseRequisition = {
      ...prToEdit,
      purpose: editPurpose,
      notes: editNotes.trim() || undefined,
      urgency: editUrgency,
      requiredDate: editRequiredDate,
      suggestedVendorId: editSuggestedVendorId || prToEdit.suggestedVendorId,
      suggestedVendorName: selectedVendor?.name || prToEdit.suggestedVendorName,
      costCenterCode: editCostCenterCode || prToEdit.costCenterCode,
      costCenterName: editCostCenterName || prToEdit.costCenterName,
      items: editItems.map(it => {
        const qty = toSafeNumber(it.quantityRequested);
        const price = resolveLineUnitPrice(it.estimatedPrice, it.totalEstimated, qty);
        return {
          ...it,
          quantityRequested: qty,
          estimatedPrice: price,
          totalEstimated: Math.round(qty * price)
        };
      }),
      subtotalEstimated: subtotal,
      status: nextStatus,
      rejectionReason: isRevisingRejected ? undefined : prToEdit.rejectionReason,
      approvalHistory: isRevisingRejected 
        ? [
            ...prToEdit.approvalHistory,
            {
              stage: 'REQUISITION_REVISED',
              approverName: currentUser.name,
              approvedAt: new Date().toLocaleString('id-ID', { hour12: false }) + ' WITA',
              notes: `PR direvisi dan diajukan ulang oleh ${currentUser.name}`
            }
          ]
        : prToEdit.approvalHistory
    };

    onEditPR(updatedPR);
    setPrToEdit(null);
    setEditRawNumericMap({});
    setEditModalError(null);
    setListBanner({
      type: 'success',
      text: isRevisingRejected
        ? `PR ${updatedPR.prNumber} berhasil disesuaikan dan dikirim ulang untuk approval Purchasing, Finance Dept Head & GM.`
        : `Perubahan data PR ${updatedPR.prNumber} berhasil disimpan.`
    });
  };

  const handleDeleteRejectedPR = (pr: PurchaseRequisition) => {
    if (!onDeletePR) return;
    onDeletePR(pr.id);
    setConfirmDeletePrId(null);
    setListBanner({
      type: 'info',
      text: `PR ${pr.prNumber} telah berhasil dihapus dari sistem.`
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-white tracking-tight flex items-center gap-2">
            <FileText className="w-5 h-5 text-cyan-400" />
            <span>Daftar Purchase Requisitions (PR)</span>
          </h1>
          <p className="text-xs text-slate-400">
            {isPrivileged 
              ? 'Seluruh pengajuan barang GOLO MORI CONVENTION CENTER (Purchasing, Dept Head, GM & Finance)'
              : `Menampilkan berkas PR khusus Departemen ${currentUser.department}`}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={onNavigateToApproval}
            className="px-4 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/30 text-amber-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Clock className="w-4 h-4" />
            <span>Approval Center</span>
          </button>
          <button
            onClick={onNavigateToCreate}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-sky-600 hover:from-cyan-500 hover:to-sky-500 text-white text-xs font-bold shadow-lg shadow-cyan-600/20 flex items-center gap-1.5 transition-all hover:scale-105"
          >
            <Plus className="w-4 h-4" />
            <span>Buat PR Baru</span>
          </button>
        </div>
      </div>

      {listBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            listBanner.type === 'success'
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
              : listBanner.type === 'error'
              ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
              : 'bg-cyan-950/50 border-cyan-500/40 text-cyan-200'
          }`}
        >
          <span>{listBanner.text}</span>
          <button
            type="button"
            onClick={() => setListBanner(null)}
            className="text-slate-300 hover:text-white font-bold px-1.5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Filter and Search */}
      <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nomor PR, keperluan, pemohon, atau departemen..."
            className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
        </div>

        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="px-3.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs text-slate-300 focus:outline-none focus:border-cyan-500"
        >
          <option value="ALL">Semua Status</option>
          <option value="WAITING_PURCHASING">Menunggu Purchasing</option>
          <option value="WAITING_FINANCE">Menunggu Finance Dept Head</option>
          <option value="WAITING_GM">Menunggu General Manager</option>
          <option value="PO_CREATED">PO Telah Diterbitkan</option>
          <option value="REJECTED">Ditolak (Perlu Revisi / Hapus)</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 shadow-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/80 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-700">
              <tr>
                <th className="px-5 py-3.5">Nomor PR</th>
                <th className="px-4 py-3.5">Tanggal</th>
                <th className="px-4 py-3.5">Keperluan & Alasan</th>
                <th className="px-4 py-3.5">Pemohon & Dept</th>
                <th className="px-4 py-3.5">Estimasi Total</th>
                <th className="px-4 py-3.5">Urgensi</th>
                <th className="px-4 py-3.5">Status Approval</th>
                <th className="px-5 py-3.5 text-right">Aksi & Opsi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300">
              {filteredPrs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-slate-500">
                    Tidak ditemukan dokumen PR pada departemen ini sesuai filter.
                  </td>
                </tr>
              ) : (
                filteredPrs.map((pr) => {
                  const isRejected = pr.status === 'REJECTED';
                  const isRequesterOfThisPr = 
                    currentUser.id === pr.requesterId ||
                    pr.requesterName.toLowerCase().includes(currentUser.name.toLowerCase()) ||
                    currentUser.name.toLowerCase().includes(pr.requesterName.toLowerCase()) ||
                    currentUser.role === 'ADMIN' ||
                    currentUser.role === 'DEPT_HEAD' ||
                    (currentUser.department && pr.department && currentUser.department.toLowerCase() === pr.department.toLowerCase());

                  const canRequesterModify = isRejected && isRequesterOfThisPr;

                  return (
                    <tr key={pr.id} className={`transition-colors ${isRejected ? 'bg-rose-950/20 hover:bg-rose-950/30' : 'hover:bg-slate-800/40'}`}>
                      <td className="px-5 py-3.5 font-mono font-bold text-cyan-400 whitespace-nowrap">
                        {pr.prNumber}
                      </td>

                      <td className="px-4 py-3.5 text-slate-400 font-mono whitespace-nowrap">
                        {pr.requestDate}
                      </td>

                      <td className="px-4 py-3.5 max-w-xs text-slate-200">
                        <div className="truncate font-medium">{pr.purpose}</div>
                        {isRejected && pr.rejectionReason && (
                          <div className="text-[10px] text-rose-300 bg-rose-950/60 px-2 py-0.5 rounded border border-rose-800/60 mt-1 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                            <span className="truncate">Alasan Tolak: {pr.rejectionReason}</span>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-white">{pr.requesterName}</div>
                        <div className="text-[10px] text-slate-400">{pr.department}</div>
                        <div className="flex items-center gap-1 flex-wrap mt-0.5">
                          {pr.coaName && (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              COA: {pr.coaName}
                            </span>
                          )}
                          {(pr.outletDestination === 'NUKA' || pr.outletDestination === 'MICE') && (
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                              pr.outletDestination === 'NUKA' 
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' 
                                : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                            }`}>
                              {pr.outletDestination === 'NUKA' ? '🏖️ NUKA' : '🏛️ MICE'}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 font-mono font-bold text-white whitespace-nowrap">
                        {formatRupiah(pr.subtotalEstimated)}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          pr.urgency === 'CRITICAL' || pr.urgency === 'EVENT_CRITICAL'
                            ? 'bg-rose-500/20 text-rose-300'
                            : pr.urgency === 'URGENT'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-slate-700 text-slate-300'
                        }`}>
                          {pr.urgency}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${
                          pr.status === 'PO_CREATED'
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : isRejected
                            ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                            : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                        }`}>
                          {pr.status === 'PO_CREATED' ? <CheckCircle2 className="w-3 h-3" /> : isRejected ? <XCircle className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                          {pr.status.replace('_', ' ')}
                        </span>
                      </td>

                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* View details */}
                          <button
                            onClick={() => setSelectedPrForDetail(pr)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-400 hover:text-white transition-colors"
                            title="Lihat Detail Item PR"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {/* Purchasing Edit adjustment */}
                          {isPurchasingOrAdmin && pr.status !== 'PO_CREATED' && (
                            <button
                              onClick={() => openEditModal(pr)}
                              className="px-2.5 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 text-[11px] font-semibold flex items-center gap-1 transition-colors"
                              title="Purchasing dapat menyesuaikan spesifikasi, qty, harga, atau vendor"
                            >
                              <Edit className="w-3 h-3" />
                              <span>Sesuaikan</span>
                            </button>
                          )}

                          {/* Requester workflow when PR is rejected: Edit & Re-submit */}
                          {canRequesterModify && (
                            <button
                              onClick={() => openEditModal(pr)}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-[11px] font-bold flex items-center gap-1 transition-colors"
                              title="Edit & Ajukan Kembali ke Purchasing"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Revisi &amp; Ajukan</span>
                            </button>
                          )}

                          {/* Delete PR: GM dapat menghapus PR status apa pun; Requester/Admin dapat menghapus PR yang ditolak */}
                          {onDeletePR && (canRequesterModify || isGm) && (
                            confirmDeletePrId === pr.id ? (
                              <div className="flex items-center gap-1 bg-rose-950/70 border border-rose-500/50 rounded-lg px-2 py-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRejectedPR(pr)}
                                  className="text-[10px] font-bold text-white bg-rose-600 hover:bg-rose-500 px-2 py-0.5 rounded"
                                >
                                  Ya, Hapus
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePrId(null)}
                                  className="text-[10px] font-semibold text-slate-300 hover:text-white px-1.5 py-0.5"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePrId(pr.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-[11px] font-bold flex items-center gap-1 transition-colors"
                                title={isGm ? 'Hapus dokumen PR (Wewenang GM)' : 'Hapus orderan PR yang ditolak'}
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>{isGm && !isRejected ? 'Hapus PR' : 'Hapus Orderan'}</span>
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* PR Detail Modal */}
      {selectedPrForDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 text-slate-100 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden p-6 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-white text-base">
                  Rincian PR: <span className="text-cyan-400 font-mono">{selectedPrForDetail.prNumber}</span>
                </h3>
                <p className="text-xs text-slate-400">
                  Diajukan oleh {selectedPrForDetail.requesterName} ({selectedPrForDetail.department}) pada {selectedPrForDetail.requestDate}
                </p>
              </div>
              <button
                onClick={() => setSelectedPrForDetail(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/60 text-xs space-y-1.5">
              <div><span className="text-slate-400 font-semibold">Tujuan Pengadaan: </span><span className="text-white font-medium">{selectedPrForDetail.purpose}</span></div>
              <div><span className="text-slate-400 font-semibold">Cost Center &amp; COA: </span><span className="font-mono text-cyan-300">{selectedPrForDetail.costCenterName || selectedPrForDetail.costCenterCode}</span> {selectedPrForDetail.coaName && <span className="text-emerald-300 font-bold">• COA: {selectedPrForDetail.coaName}</span>}</div>
              {(selectedPrForDetail.outletDestination === 'NUKA' || selectedPrForDetail.outletDestination === 'MICE') && (
                <div><span className="text-slate-400 font-semibold">Alokasi Outlet F&amp;B: </span><span className="font-bold text-amber-300">{selectedPrForDetail.outletDestination === 'NUKA' ? '🏖️ NUKA BEACH CLUB' : '🏛️ MICE BANQUET'} (Daily Food Flash)</span></div>
              )}
              {selectedPrForDetail.suggestedVendorName && (
                <div><span className="text-slate-400 font-semibold">Usulan Vendor: </span><span className="text-emerald-300">{selectedPrForDetail.suggestedVendorName}</span></div>
              )}
              {selectedPrForDetail.notes && (
                <div className="text-amber-200 bg-amber-950/30 p-2 rounded border border-amber-500/30 mt-1 whitespace-pre-wrap">
                  <b className="text-amber-300">Catatan / Note Manual:</b> {selectedPrForDetail.notes}
                </div>
              )}
              {selectedPrForDetail.rejectionReason && (
                <div className="text-rose-300 bg-rose-950/40 p-2 rounded border border-rose-800 mt-1">
                  <b>Alasan Penolakan:</b> {selectedPrForDetail.rejectionReason}
                </div>
              )}
            </div>

            {/* Items Table */}
            <div className="border border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-800 text-slate-400 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="px-3 py-2">Nama Barang & Spesifikasi</th>
                    <th className="px-3 py-2 text-center">Satuan</th>
                    <th className="px-3 py-2 text-center">Qty</th>
                    <th className="px-3 py-2 text-right">Harga Satuan</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-300">
                  {selectedPrForDetail.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2 font-medium text-white">
                        <div>{it.itemName}</div>
                        {it.specification && <div className="text-[10px] text-slate-400">Spesifikasi: {it.specification}</div>}
                      </td>
                      <td className="px-3 py-2 text-center text-slate-400">{it.unit}</td>
                      <td className="px-3 py-2 text-center font-bold text-white font-mono">{it.quantityRequested}</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-400">{formatRupiah(it.estimatedPrice)}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-cyan-400">{formatRupiah(it.totalEstimated)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-800/80 font-bold border-t border-slate-700 text-white">
                  <tr>
                    <td colSpan={4} className="px-3 py-2 text-right uppercase text-[10px] text-slate-400">Total Estimasi Anggaran:</td>
                    <td className="px-3 py-2 text-right text-cyan-300 font-mono text-sm">{formatRupiah(selectedPrForDetail.subtotalEstimated)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {selectedPrForDetail.status === 'REJECTED' && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-rose-950/40 border border-rose-500/30 rounded-xl">
                <div className="text-[11px] text-rose-300">
                  <span className="font-bold">Status: Orderan Ditolak / Perlu Revisi.</span> Anda dapat menyesuaikan data dan mengajukan kembali, atau menghapus orderan ini.
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      const pr = selectedPrForDetail;
                      setSelectedPrForDetail(null);
                      openEditModal(pr);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-xs font-bold flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Revisi &amp; Ajukan Ulang</span>
                  </button>
                  <button
                    onClick={() => {
                      const pr = selectedPrForDetail;
                      setSelectedPrForDetail(null);
                      handleDeleteRejectedPR(pr);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-xs font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Orderan</span>
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2">
              <div>
                {isGm && onDeletePR && selectedPrForDetail.status !== 'REJECTED' && (
                  confirmDeletePrId === `modal:${selectedPrForDetail.id}` ? (
                    <div className="flex items-center gap-1.5 bg-rose-950/70 border border-rose-500/50 rounded-xl px-3 py-1.5">
                      <span className="text-[11px] text-rose-200 font-semibold">Yakin hapus PR ini?</span>
                      <button
                        type="button"
                        onClick={() => {
                          const pr = selectedPrForDetail;
                          setSelectedPrForDetail(null);
                          handleDeleteRejectedPR(pr);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold"
                      >
                        Ya, Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePrId(null)}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePrId(`modal:${selectedPrForDetail.id}`)}
                      className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus PR (GM)</span>
                    </button>
                  )
                )}
              </div>
              <button
                onClick={() => setSelectedPrForDetail(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Comprehensive PR Edit Modal (Purchasing Review Adjustment or Dept Head Revising Rejected PR) */}
      {prToEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-slate-950/85 backdrop-blur-md overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 text-slate-100 rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden p-6 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-white text-base flex items-center gap-2">
                  <Edit className="w-4 h-4 text-cyan-400" />
                  <span>
                    {prToEdit.status === 'REJECTED' ? 'Revisi & Ajukan Kembali PR: ' : 'Sesuaikan & Review PR oleh Purchasing: '}
                    <span className="text-cyan-400 font-mono">{prToEdit.prNumber}</span>
                  </span>
                </h3>
                <p className="text-xs text-slate-400">
                  {prToEdit.status === 'REJECTED'
                    ? 'Perbaiki spesifikasi, jumlah, atau harga barang sebelum diajukan kembali ke alur persetujuan.'
                    : 'Purchasing dapat menyesuaikan spesifikasi barang, harga estimasi, kuantitas, dan vendor rekanan.'}
                </p>
              </div>
              <button
                onClick={() => setPrToEdit(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedPR} className="space-y-4">
              {editModalError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/50 text-rose-200 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{editModalError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditModalError(null)}
                    className="text-rose-300 hover:text-white font-bold px-1.5"
                  >
                    ✕
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-800/40 p-4 rounded-xl border border-slate-700/60">
                <div className="sm:col-span-2">
                  <label className="block text-slate-300 font-semibold mb-1">Keperluan & Alasan Pengadaan</label>
                  <input
                    type="text"
                    value={editPurpose}
                    onChange={(e) => setEditPurpose(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-cyan-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Tingkat Urgensi</label>
                  <select
                    value={editUrgency}
                    onChange={(e) => setEditUrgency(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-cyan-500"
                  >
                    <option value="NORMAL">NORMAL</option>
                    <option value="URGENT">URGENT</option>
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="EVENT_CRITICAL">EVENT CRITICAL</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Dibutuhkan Sebelum</label>
                  <input
                    type="date"
                    value={editRequiredDate}
                    onChange={(e) => setEditRequiredDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-cyan-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Usulan Rekanan / Vendor</label>
                  <select
                    value={editSuggestedVendorId}
                    onChange={(e) => setEditSuggestedVendorId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-cyan-500"
                  >
                    <option value="">Pilih Rekanan Vendor...</option>
                    {vendors.map(v => (
                      <option key={v.id} value={v.id}>{v.name} ({v.category})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Cost Center Pembebanan</label>
                  <select
                    value={editCostCenterName}
                    onChange={(e) => {
                      const cc = costCenters.find(c => c.name === e.target.value);
                      setEditCostCenterName(e.target.value);
                      if (cc) setEditCostCenterCode(cc.code);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-cyan-500"
                  >
                    {costCenters.map(c => (
                      <option key={c.id} value={c.name}>{c.name} ({c.code})</option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-slate-300 font-semibold mb-1">Catatan / Note Manual (Opsional)</label>
                  <textarea
                    rows={2}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Tulis catatan manual tambahan untuk Purchasing, Finance & GM..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 text-xs focus:outline-none focus:border-cyan-500 resize-y"
                  />
                </div>
              </div>

              {/* Items Table in Edit Modal */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-white uppercase text-[11px]">Daftar Item Barang (Dapat Disesuaikan):</span>
                  <button
                    type="button"
                    onClick={handleAddNewItemLine}
                    className="px-2.5 py-1 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 font-semibold flex items-center gap-1 text-[11px]"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Tambah Baris Barang</span>
                  </button>
                </div>

                <div className="border border-slate-700 rounded-xl overflow-x-auto max-h-60 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-800 text-slate-400 uppercase text-[10px] font-bold sticky top-0">
                      <tr>
                        <th className="px-3 py-2 min-w-[230px]">Cari &amp; Pilih Item Master (A–Z)</th>
                        <th className="px-3 py-2">Spesifikasi Detail (Merk/Grade)</th>
                        <th className="px-3 py-2 w-16 text-center">Satuan</th>
                        <th className="px-3 py-2 w-20 text-center">Qty</th>
                        <th className="px-3 py-2 w-28 text-right">Harga Satuan (IDR)</th>
                        <th className="px-3 py-2 w-28 text-right">Total Est.</th>
                        <th className="px-2 py-2 w-10 text-center">Hapus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 text-slate-300 bg-slate-900/60">
                      {editItems.map((it, idx) => (
                        <tr key={it.id || idx}>
                          <td className="px-2.5 py-2 align-top">
                            <MasterItemAutocomplete
                              items={items}
                              selectedItemId={it.itemId}
                              selectedItemName={it.itemName}
                              onSelectItem={(masterItem) => handleSelectEditMasterItem(idx, masterItem)}
                              onClearSelection={() => handleClearEditMasterItem(idx)}
                              placeholder="Ketik nama barang (A-Z)..."
                            />
                          </td>
                          <td className="px-2.5 py-2">
                            <input
                              type="text"
                              value={it.specification || ''}
                              onChange={(e) => handleEditItemChange(idx, 'specification', e.target.value)}
                              placeholder="Merk / Grade / Ukuran..."
                              className="w-full px-2 py-1 rounded bg-slate-800 border border-slate-700 text-white text-[11px]"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="text"
                              value={it.unit}
                              onChange={(e) => handleEditItemChange(idx, 'unit', e.target.value)}
                              className="w-full px-1.5 py-1 rounded bg-slate-800 border border-slate-700 text-white text-center text-xs font-mono"
                              required
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={editRawNumericMap[`${idx}:quantityRequested`] ?? formatDecimalInputValue(it.quantityRequested)}
                              placeholder="0,5 / 1,5"
                              onKeyDown={(e) =>
                                handleStrictNumericKeyDown(e, {
                                  allowDecimal: true,
                                  onInvalidInput: (msg) => setEditModalError(msg)
                                })
                              }
                              onPaste={(e) =>
                                handleStrictNumericPaste(e, {
                                  allowDecimal: true,
                                  onInvalidInput: (msg) => setEditModalError(msg)
                                })
                              }
                              onChange={(e) => handleEditNumericCellChange(idx, 'quantityRequested', e.target.value, true)}
                              onBlur={() => {
                                setEditRawNumericMap(prev => {
                                  const copy = { ...prev };
                                  delete copy[`${idx}:quantityRequested`];
                                  return copy;
                                });
                              }}
                              className={`w-full px-1.5 py-1 rounded bg-slate-800 border text-center text-xs font-bold font-mono ${
                                toSafeNumber(it.quantityRequested) <= 0
                                  ? 'border-rose-500 text-rose-300'
                                  : 'border-slate-700 text-white'
                              }`}
                              required
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={editRawNumericMap[`${idx}:estimatedPrice`] ?? String(it.estimatedPrice)}
                              onKeyDown={(e) =>
                                handleStrictNumericKeyDown(e, {
                                  allowDecimal: false,
                                  onInvalidInput: (msg) => setEditModalError(msg)
                                })
                              }
                              onPaste={(e) =>
                                handleStrictNumericPaste(e, {
                                  allowDecimal: false,
                                  onInvalidInput: (msg) => setEditModalError(msg)
                                })
                              }
                              onChange={(e) => handleEditNumericCellChange(idx, 'estimatedPrice', e.target.value, false)}
                              onBlur={() => {
                                setEditRawNumericMap(prev => {
                                  const copy = { ...prev };
                                  delete copy[`${idx}:estimatedPrice`];
                                  return copy;
                                });
                              }}
                              className={`w-full px-2 py-1 rounded bg-slate-800 border text-right text-xs font-mono font-bold ${
                                toSafeNumber(it.estimatedPrice) <= 0
                                  ? 'border-rose-500 text-rose-300'
                                  : 'border-slate-700 text-cyan-300'
                              }`}
                              required
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-white whitespace-nowrap">
                            {formatRupiah(it.totalEstimated)}
                          </td>
                          <td className="px-2 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItemLine(idx)}
                              className="p-1 rounded text-rose-400 hover:text-rose-300 hover:bg-rose-500/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className={`font-bold border-t border-slate-700 text-white ${isEditOverPrLimit ? 'bg-rose-950/50' : 'bg-slate-800/90'}`}>
                      <tr>
                        <td colSpan={5} className="px-3 py-2 text-right uppercase text-[10px] text-slate-400">
                          Total Baru Setelah Penyesuaian (Maks. {formatRupiah(MAX_PR_LIMIT)}):
                        </td>
                        <td className={`px-3 py-2 text-right font-mono text-sm whitespace-nowrap ${isEditOverPrLimit ? 'text-rose-400' : 'text-cyan-300'}`}>
                          {formatRupiah(editSubtotal)}
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {isEditOverPrLimit && (
                  <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/50 text-rose-200 text-[11px] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      Total PR melebihi batas maksimal <b>{formatRupiah(MAX_PR_LIMIT)}</b> (kelebihan <b>{formatRupiah(editOverPrAmount)}</b>). Kurangi jumlah/harga atau pecah pengajuan agar Petty Cash Rp 50.000.000 tetap aman.
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setPrToEdit(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isEditOverPrLimit}
                  className={`px-5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                    isEditOverPrLimit
                      ? 'bg-slate-700 text-slate-400 cursor-not-allowed opacity-70 border border-rose-500/40'
                      : 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-lg shadow-cyan-600/30'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isEditOverPrLimit
                      ? 'Melebihi Batas Maks. Rp 40 Juta'
                      : prToEdit.status === 'REJECTED'
                        ? 'Simpan Revisi & Ajukan Kembali PR'
                        : 'Simpan Penyesuaian Purchasing'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
