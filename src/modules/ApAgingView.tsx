import React, { useMemo, useState } from 'react';
import {
  GoodsReceipt,
  Vendor,
  UserAccount,
  ChartOfAccount,
  CostCenter,
  Department,
  ApAgingEntry,
  ApEntryType,
  toSafeNumber
} from '../types/procurement';
import {
  handleStrictNumericKeyDown,
  handleStrictNumericPaste,
  sanitizeStrictNumericInput
} from '../utils/numericInput';
import { getStoredBankAccounts } from '../utils/procurementStorage';
import {
  previewNextDocumentNumber,
  allocateDocumentNumber,
  recordUsedDocumentNumber
} from '../utils/documentNumbering';
import { optimizeReceiptImage } from '../utils/imageOptimizer';
import {
  DollarSign,
  Search,
  Building2,
  Clock,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  FileText,
  Receipt,
  Printer,
  CreditCard,
  X,
  Upload,
  ChevronRight,
  PlusCircle,
  UserCheck,
  Wallet,
  HandCoins,
  ClipboardPaste,
  Pencil,
  Trash2,
  ArrowDownRight,
  ArrowUpRight
} from 'lucide-react';

interface ApAgingViewProps {
  grns: GoodsReceipt[];
  vendors: Vendor[];
  users: UserAccount[];
  coas: ChartOfAccount[];
  costCenters: CostCenter[];
  departments: Department[];
  apEntries: ApAgingEntry[];
  currentUser: UserAccount;
  onUpdateGRN: (updatedGrn: GoodsReceipt) => void;
  onDeleteGRN?: (grnId: string) => void;
  onAddApEntry: (entry: ApAgingEntry) => void;
  onUpdateApEntry: (entry: ApAgingEntry) => void;
  onDeleteApEntry: (entryId: string) => void;
}

type AgingBucket = 'CURRENT' | '31_60' | '61_90' | 'OVER_90';
type TypeFilter = 'ALL' | 'GRN' | 'ADVANCE_KARYAWAN' | 'VENDOR_ADVANCE' | 'VENDOR_TALANGAN';

interface UnifiedApRow {
  id: string;
  source: 'GRN' | 'MANUAL_ENTRY';
  docNumber: string;
  subRef?: string;
  partnerType: 'VENDOR' | 'EMPLOYEE';
  partnerName: string;
  entryType: 'GRN' | ApEntryType;
  coaName: string;
  costCenterName: string;
  description: string;
  coveredByName?: string;
  relatedVendorName?: string;
  dateLabel: string;
  dueDateLabel: string;
  agingDays: number;
  category: AgingBucket;
  grossAmount: number;
  pph23Amount: number;
  signedAmount: number; // Negative (-) for Advances / Vendor Advance, Positive (+) for AP Payable / Hutang Talangan
  isSettled: boolean;
  settledDate?: string;
  settlementRef?: string;
  proofNumber?: string;
  proofImage?: string;
  settlementProofImage?: string;
  grn?: GoodsReceipt;
  apEntry?: ApAgingEntry;
}

export const ApAgingView: React.FC<ApAgingViewProps> = ({
  grns,
  vendors,
  users,
  coas,
  costCenters,
  departments,
  apEntries,
  currentUser,
  onUpdateGRN,
  onDeleteGRN,
  onAddApEntry,
  onUpdateApEntry,
  onDeleteApEntry
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPartnerFilter, setSelectedPartnerFilter] = useState('ALL');
  const [activeTab, setActiveTab] = useState<'SUMMARY' | 'DETAIL'>('SUMMARY');
  const [agingFilter, setAgingFilter] = useState<'ALL' | AgingBucket>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNPAID' | 'PAID'>('UNPAID');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [confirmDeleteGrnId, setConfirmDeleteGrnId] = useState<string | null>(null);
  const isGm = currentUser.role === 'GM';

  const availableBankAccounts = useMemo(
    () => getStoredBankAccounts().filter(b => b.isActive),
    []
  );
  const defaultBankString = availableBankAccounts[0]
    ? `${availableBankAccounts[0].bankName} - Rek. ${availableBankAccounts[0].accountNumber} (${availableBankAccounts[0].purpose})`
    : 'Bank Mandiri - Rek. 161-00-998877 (Operasional GMCC)';

  const activeCoas = useMemo(() => coas.filter(c => c.isActive !== false), [coas]);
  const activeUsers = useMemo(() => users.filter(u => u.status !== 'INACTIVE'), [users]);

  const defaultTravelCoa = useMemo(() => {
    const found = activeCoas.find(c => {
      const n = `${c.name} ${c.code} ${c.description || ''}`.toLowerCase();
      return n.includes('perjalanan dinas') || n.includes('dinas') || n.includes('travel') || n.includes('advance');
    });
    return found || activeCoas[0] || null;
  }, [activeCoas]);

  // Modal Tambah / Edit Advance & Vendor Talangan
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState<ApAgingEntry | null>(null);
  const [formEntryType, setFormEntryType] = useState<ApEntryType>('ADVANCE_KARYAWAN');
  const [formPartnerMode, setFormPartnerMode] = useState<'SELECT' | 'CUSTOM'>('SELECT');
  const [formTalanganPartnerKind, setFormTalanganPartnerKind] = useState<'VENDOR' | 'EMPLOYEE'>('VENDOR');
  const [formPartnerId, setFormPartnerId] = useState('');
  const [formPartnerName, setFormPartnerName] = useState('');
  const [formRelatedVendorName, setFormRelatedVendorName] = useState('');
  const [formCoveredByName, setFormCoveredByName] = useState('');
  const [formEntryNumber, setFormEntryNumber] = useState('');
  const [formTransactionDate, setFormTransactionDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [formDueDate, setFormDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().split('T')[0];
  });
  const [formCoaName, setFormCoaName] = useState('');
  const [formCostCenterName, setFormCostCenterName] = useState('');
  const [formDepartment, setFormDepartment] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formSourceBank, setFormSourceBank] = useState(defaultBankString);
  const [formProofNumber, setFormProofNumber] = useState('');
  const [formProofImage, setFormProofImage] = useState('');
  const [entryPasteNotice, setEntryPasteNotice] = useState<string | null>(null);
  const [entryFormError, setEntryFormError] = useState<string | null>(null);

  // Modal Pelunasan GRN
  const [payingGrn, setPayingGrn] = useState<GoodsReceipt | null>(null);
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [paymentAccount, setPaymentAccount] = useState(defaultBankString);
  const [paymentReferenceNo, setPaymentReferenceNo] = useState('');
  const [paymentProofNotes, setPaymentProofNotes] = useState('');
  const [paymentProofImage, setPaymentProofImage] = useState('');
  const [paymentPasteNotice, setPaymentPasteNotice] = useState<string | null>(null);

  // Modal Settlement / Pelunasan Entri Advance / Talangan
  const [settlingEntry, setSettlingEntry] = useState<ApAgingEntry | null>(null);
  const [settleDate, setSettleDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [settleReference, setSettleReference] = useState('');
  const [settleNotes, setSettleNotes] = useState('');
  const [settleProofImage, setSettleProofImage] = useState('');
  const [settlePasteNotice, setSettlePasteNotice] = useState<string | null>(null);

  // Modal Konfirmasi Hapus Entri Manual
  const [deletingEntry, setDeletingEntry] = useState<ApAgingEntry | null>(null);

  // Modal Preview Bukti Nota / Transfer
  const [selectedProofModal, setSelectedProofModal] = useState<{
    title: string;
    subtitle: string;
    proofImage?: string;
    settlementProofImage?: string;
  } | null>(null);

  const formatRupiah = (val?: number) => {
    const num = toSafeNumber(val);
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(Math.abs(num));
  };

  const formatSignedRupiah = (val?: number) => {
    const num = toSafeNumber(val);
    if (num < 0) return `-${formatRupiah(Math.abs(num))}`;
    return formatRupiah(num);
  };

  const calculateAgingDaysFromStr = (dateStr?: string): number => {
    try {
      if (!dateStr) return 0;
      const now = new Date();
      const cleaned = dateStr.split(' ')[0].replace(/,/g, '').trim();
      const slashParts = cleaned.split('/');
      let dateObj: Date;
      if (slashParts.length === 3) {
        dateObj = new Date(Number(slashParts[2]), Number(slashParts[1]) - 1, Number(slashParts[0]));
      } else {
        dateObj = new Date(cleaned);
      }
      if (isNaN(dateObj.getTime())) return 0;
      const diffMs = now.getTime() - dateObj.getTime();
      return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
    } catch {
      return 0;
    }
  };

  const getAgingBucket = (days: number): AgingBucket => {
    if (days <= 30) return 'CURRENT';
    if (days <= 60) return '31_60';
    if (days <= 90) return '61_90';
    return 'OVER_90';
  };

  // Build unified AP Aging rows (GRN Credit Payables + Employee Advances + Vendor Talangan)
  const unifiedRows = useMemo<UnifiedApRow[]>(() => {
    const grnRows: UnifiedApRow[] = grns
      .filter(g => {
        return (
          g.paymentStatus === 'UNPAID_AP' ||
          (g.paymentStatus !== 'PAID' && g.paymentMethod !== 'PETTY_CASH') ||
          g.paidDate !== undefined
        );
      })
      .map(g => {
        const days = calculateAgingDaysFromStr(g.receiptDate);
        const pph23 = g.taxPPh23Applicable
          ? g.taxPPh23Amount || Math.round(g.totalInvoiceAudited * 0.02)
          : 0;
        const netAmount =
          g.netPaymentAmount !== undefined
            ? g.netPaymentAmount
            : g.taxPPh23Applicable
            ? g.taxPPh23Method === 'DITAMBAHKAN'
              ? g.totalInvoiceAudited + pph23
              : g.totalInvoiceAudited - pph23
            : g.totalInvoiceAudited;

        return {
          id: `grn-${g.id}`,
          source: 'GRN',
          docNumber: g.grnNumber,
          subRef: `PO: ${g.poNumber}${g.deliveryOrderNumber ? ` • DO: ${g.deliveryOrderNumber}` : ''}`,
          partnerType: 'VENDOR',
          partnerName: g.vendorName,
          entryType: 'GRN',
          coaName: g.coaName || 'BPP',
          costCenterName: g.costCenterName || 'GMCC',
          description: g.notes || `Tagihan Penerimaan Barang ${g.poNumber}`,
          dateLabel: g.receiptDate.split(' ')[0],
          dueDateLabel: g.dueDate || g.termsOfPayment || '30 Hari',
          agingDays: days,
          category: getAgingBucket(days),
          grossAmount: g.totalInvoiceAudited,
          pph23Amount: pph23,
          signedAmount: Math.abs(netAmount),
          isSettled: g.paymentStatus === 'PAID' || !!g.paidDate,
          settledDate: g.paidDate,
          settlementRef: g.paymentReference,
          proofNumber: g.receiptProofNumber || g.deliveryOrderNumber,
          proofImage: g.receiptProofImage,
          settlementProofImage: g.paymentProofImage,
          grn: g
        };
      });

    const manualRows: UnifiedApRow[] = apEntries.map(entry => {
      const days = calculateAgingDaysFromStr(entry.transactionDate);
      const absAmount = Math.abs(Number(entry.amount) || 0);
      const isNegativeType =
        entry.entryType === 'ADVANCE_KARYAWAN' || entry.entryType === 'VENDOR_ADVANCE';
      const signed =
        typeof entry.signedAmount === 'number' && !isNaN(entry.signedAmount)
          ? entry.signedAmount
          : isNegativeType
          ? -absAmount
          : absAmount;

      return {
        id: `ap-${entry.id}`,
        source: 'MANUAL_ENTRY',
        docNumber: entry.entryNumber,
        subRef:
          entry.entryType === 'ADVANCE_KARYAWAN'
            ? 'Biaya Advance Karyawan'
            : entry.entryType === 'VENDOR_ADVANCE'
            ? 'Advance / Talangan Vendor'
            : 'Hutang Talangan Vendor',
        partnerType: entry.partnerType,
        partnerName: entry.partnerName,
        entryType: entry.entryType,
        coaName: entry.coaName || 'Perjalanan Dinas',
        costCenterName: entry.costCenterName || entry.department || 'GMCC',
        description: entry.description,
        coveredByName: entry.coveredByName,
        relatedVendorName: entry.relatedVendorName,
        dateLabel: entry.transactionDate,
        dueDateLabel: entry.dueDate || '14 Hari',
        agingDays: days,
        category: getAgingBucket(days),
        grossAmount: signed,
        pph23Amount: 0,
        signedAmount: signed,
        isSettled: entry.status === 'SETTLED',
        settledDate: entry.settledDate,
        settlementRef: entry.settlementReference,
        proofNumber: entry.proofNumber || entry.entryNumber,
        proofImage: entry.proofImage,
        settlementProofImage: entry.settlementProofImage,
        apEntry: entry
      };
    });

    return [...manualRows, ...grnRows];
  }, [grns, apEntries]);

  // Filtered List for Detail Tab
  const filteredList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return unifiedRows.filter(item => {
      const matchSearch =
        !q ||
        item.docNumber.toLowerCase().includes(q) ||
        item.partnerName.toLowerCase().includes(q) ||
        item.coaName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.subRef && item.subRef.toLowerCase().includes(q)) ||
        (item.coveredByName && item.coveredByName.toLowerCase().includes(q)) ||
        (item.relatedVendorName && item.relatedVendorName.toLowerCase().includes(q));

      const matchPartner =
        selectedPartnerFilter === 'ALL' || item.partnerName === selectedPartnerFilter;

      const matchAging = agingFilter === 'ALL' || item.category === agingFilter;

      const matchStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'UNPAID' && !item.isSettled) ||
        (statusFilter === 'PAID' && item.isSettled);

      const matchType = typeFilter === 'ALL' || item.entryType === typeFilter;

      return matchSearch && matchPartner && matchAging && matchStatus && matchType;
    });
  }, [unifiedRows, searchTerm, selectedPartnerFilter, agingFilter, statusFilter, typeFilter]);

  // Active / Open KPIs
  const openItems = useMemo(() => unifiedRows.filter(item => !item.isSettled), [unifiedRows]);
  const totalPayablePositive = useMemo(
    () => openItems.filter(i => i.signedAmount > 0).reduce((acc, cur) => acc + cur.signedAmount, 0),
    [openItems]
  );
  const totalAdvanceNegative = useMemo(
    () => openItems.filter(i => i.signedAmount < 0).reduce((acc, cur) => acc + cur.signedAmount, 0),
    [openItems]
  );
  const activeAdvanceCount = useMemo(
    () => openItems.filter(i => i.signedAmount < 0).length,
    [openItems]
  );
  const totalNetOutstanding = totalPayablePositive + totalAdvanceNegative;
  const currentTotal = useMemo(
    () => openItems.filter(i => i.category === 'CURRENT').reduce((acc, cur) => acc + cur.signedAmount, 0),
    [openItems]
  );
  const aging31to60Total = useMemo(
    () => openItems.filter(i => i.category === '31_60').reduce((acc, cur) => acc + cur.signedAmount, 0),
    [openItems]
  );
  const aging61to90Total = useMemo(
    () => openItems.filter(i => i.category === '61_90').reduce((acc, cur) => acc + cur.signedAmount, 0),
    [openItems]
  );
  const over90Total = useMemo(
    () => openItems.filter(i => i.category === 'OVER_90').reduce((acc, cur) => acc + cur.signedAmount, 0),
    [openItems]
  );

  // Rekap per Rekanan (Vendor & Karyawan Advance)
  const partnerSummaryList = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        partnerName: string;
        partnerType: 'VENDOR' | 'EMPLOYEE';
        hasAdvance: boolean;
        hasVendorTalangan: boolean;
        hasGrn: boolean;
        coaLabels: Set<string>;
        current: number;
        days31to60: number;
        days61to90: number;
        over90: number;
        total: number;
        docCount: number;
      }
    >();

    const sourceItems = openItems.filter(item => {
      if (typeFilter !== 'ALL' && item.entryType !== typeFilter) return false;
      if (agingFilter !== 'ALL' && item.category !== agingFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        return (
          item.partnerName.toLowerCase().includes(q) ||
          item.coaName.toLowerCase().includes(q) ||
          item.docNumber.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
        );
      }
      return true;
    });

    sourceItems.forEach(item => {
      const key = `${item.partnerType}::${item.partnerName.trim().toLowerCase()}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          partnerName: item.partnerName,
          partnerType: item.partnerType,
          hasAdvance: false,
          hasVendorTalangan: false,
          hasGrn: false,
          coaLabels: new Set<string>(),
          current: 0,
          days31to60: 0,
          days61to90: 0,
          over90: 0,
          total: 0,
          docCount: 0
        });
      }

      const rec = map.get(key)!;
      rec.total += item.signedAmount;
      rec.docCount += 1;
      if (item.coaName) rec.coaLabels.add(item.coaName);
      if (item.entryType === 'ADVANCE_KARYAWAN') rec.hasAdvance = true;
      if (item.entryType === 'VENDOR_ADVANCE' || item.entryType === 'VENDOR_TALANGAN') {
        rec.hasVendorTalangan = true;
      }
      if (item.entryType === 'GRN') rec.hasGrn = true;

      if (item.category === 'CURRENT') rec.current += item.signedAmount;
      else if (item.category === '31_60') rec.days31to60 += item.signedAmount;
      else if (item.category === '61_90') rec.days61to90 += item.signedAmount;
      else rec.over90 += item.signedAmount;
    });

    return Array.from(map.values()).sort((a, b) => {
      // Group employees/advances visibly alongside vendors, sorted by absolute magnitude
      return Math.abs(b.total) - Math.abs(a.total);
    });
  }, [openItems, typeFilter, agingFilter, searchTerm]);

  // Shared image upload & clipboard paste helper
  const processImageFile = async (
    file: File,
    onDone: (dataUrl: string) => void,
    onNotice: (msg: string) => void,
    sourceLabel: string
  ) => {
    try {
      const optimized = await optimizeReceiptImage(file);
      onDone(optimized);
      onNotice(`Bukti gambar berhasil ${sourceLabel}.`);
    } catch {
      const reader = new FileReader();
      reader.onload = ev => {
        if (ev.target?.result) {
          onDone(String(ev.target.result));
          onNotice(`Bukti gambar berhasil ${sourceLabel}.`);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleClipboardPasteEvent = async (
    e: React.ClipboardEvent,
    onDone: (dataUrl: string) => void,
    onNotice: (msg: string) => void
  ) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          await processImageFile(file, onDone, onNotice, 'ditempel dari clipboard (Ctrl+V)');
          return;
        }
      }
    }
  };

  const handleReadClipboardButton = async (
    onDone: (dataUrl: string) => void,
    onNotice: (msg: string) => void
  ) => {
    try {
      if (navigator.clipboard && 'read' in navigator.clipboard) {
        const clipItems = await navigator.clipboard.read();
        for (const clipItem of clipItems) {
          const imageType = clipItem.types.find(t => t.startsWith('image/'));
          if (imageType) {
            const blob = await clipItem.getType(imageType);
            const ext = imageType.split('/')[1] || 'png';
            const file = new File([blob], `pasted-bukti-${Date.now()}.${ext}`, { type: imageType });
            await processImageFile(file, onDone, onNotice, 'ditempel dari clipboard');
            return;
          }
        }
        onNotice('Tidak ada gambar di clipboard. Salin gambar/screenshot terlebih dahulu lalu tekan Ctrl+V.');
        return;
      }
    } catch {
      // Fallback hint below
    }
    onNotice('Tekan Ctrl+V (atau Cmd+V di Mac) langsung di dalam form untuk menempel gambar bukti.');
  };

  // Open Modal Tambah Advance / Talangan
  const openCreateEntryModal = (presetType: ApEntryType = 'ADVANCE_KARYAWAN') => {
    setEditingEntry(null);
    setFormEntryType(presetType);
    setFormPartnerMode('SELECT');
    setFormTalanganPartnerKind('VENDOR');

    const seqType = presetType === 'ADVANCE_KARYAWAN' ? 'ADV' : 'TLG';
    setFormEntryNumber(previewNextDocumentNumber(seqType, apEntries.map(e => e.entryNumber)));

    const today = new Date();
    const due = new Date();
    due.setDate(due.getDate() + (presetType === 'ADVANCE_KARYAWAN' ? 14 : 30));
    setFormTransactionDate(today.toISOString().split('T')[0]);
    setFormDueDate(due.toISOString().split('T')[0]);

    if (presetType === 'ADVANCE_KARYAWAN') {
      const firstEmp = activeUsers[0];
      setFormPartnerId(firstEmp?.id || '');
      setFormPartnerName(firstEmp?.name || '');
      setFormDepartment(firstEmp?.department || departments[0]?.name || '');
      setFormCoaName(defaultTravelCoa?.name || 'Perjalanan Dinas');
    } else {
      const firstVendor = vendors[0];
      setFormPartnerId(firstVendor?.id || '');
      setFormPartnerName(firstVendor?.name || '');
      setFormDepartment(departments[0]?.name || '');
      setFormCoaName(activeCoas[0]?.name || 'NON BPP');
    }

    setFormRelatedVendorName('');
    setFormCoveredByName('');
    setFormCostCenterName(costCenters[0]?.name || '');
    setFormAmount('');
    setFormDescription('');
    setFormSourceBank(defaultBankString);
    setFormProofNumber('');
    setFormProofImage('');
    setEntryPasteNotice(null);
    setEntryFormError(null);
    setShowEntryModal(true);
  };

  const openEditEntryModal = (entry: ApAgingEntry) => {
    setEditingEntry(entry);
    setFormEntryType(entry.entryType);
    setFormEntryNumber(entry.entryNumber);
    setFormTransactionDate(entry.transactionDate);
    setFormDueDate(entry.dueDate || entry.transactionDate);
    setFormCoaName(entry.coaName);
    setFormCostCenterName(entry.costCenterName || '');
    setFormDepartment(entry.department || '');
    setFormAmount(String(Math.abs(entry.amount)));
    setFormDescription(entry.description);
    setFormSourceBank(entry.sourceBank || defaultBankString);
    setFormProofNumber(entry.proofNumber || '');
    setFormProofImage(entry.proofImage || '');
    setFormRelatedVendorName(entry.relatedVendorName || '');
    setFormCoveredByName(entry.coveredByName || '');
    setEntryPasteNotice(null);
    setEntryFormError(null);

    if (entry.entryType === 'VENDOR_TALANGAN') {
      setFormTalanganPartnerKind(entry.partnerType);
    }

    const matchesExistingList =
      entry.partnerType === 'EMPLOYEE'
        ? activeUsers.some(u => u.name.toLowerCase() === entry.partnerName.toLowerCase())
        : vendors.some(v => v.name.toLowerCase() === entry.partnerName.toLowerCase());

    setFormPartnerMode(matchesExistingList ? 'SELECT' : 'CUSTOM');
    setFormPartnerId(entry.partnerId || '');
    setFormPartnerName(entry.partnerName);
    setShowEntryModal(true);
  };

  const handleSwitchFormEntryType = (nextType: ApEntryType) => {
    setFormEntryType(nextType);
    if (!editingEntry) {
      const seqType = nextType === 'ADVANCE_KARYAWAN' ? 'ADV' : 'TLG';
      setFormEntryNumber(previewNextDocumentNumber(seqType, apEntries.map(e => e.entryNumber)));
    }
    setFormPartnerMode('SELECT');
    if (nextType === 'ADVANCE_KARYAWAN') {
      const firstEmp = activeUsers[0];
      setFormPartnerId(firstEmp?.id || '');
      setFormPartnerName(firstEmp?.name || '');
      if (firstEmp?.department) setFormDepartment(firstEmp.department);
      if (defaultTravelCoa) setFormCoaName(defaultTravelCoa.name);
    } else {
      setFormTalanganPartnerKind('VENDOR');
      const firstVendor = vendors[0];
      setFormPartnerId(firstVendor?.id || '');
      setFormPartnerName(firstVendor?.name || '');
    }
  };

  const handleSaveEntrySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setEntryFormError(null);
    const parsedAmount = sanitizeStrictNumericInput(formAmount, false);
    const numericAmount = parsedAmount.valid ? parsedAmount.value : 0;
    if (!formPartnerName.trim()) {
      const msg = 'Nama rekanan (karyawan / vendor) wajib diisi.';
      setEntryFormError(msg);
      setFeedbackBanner({ type: 'error', text: msg });
      return;
    }
    if (!parsedAmount.valid || numericAmount <= 0) {
      const msg = 'Nominal transaksi hanya menerima angka bulat positif (> 0) tanpa huruf atau simbol.';
      setEntryFormError(msg);
      setFeedbackBanner({ type: 'error', text: msg });
      return;
    }

    const effectivePartnerType: 'EMPLOYEE' | 'VENDOR' =
      formEntryType === 'ADVANCE_KARYAWAN'
        ? 'EMPLOYEE'
        : formEntryType === 'VENDOR_ADVANCE'
        ? 'VENDOR'
        : formTalanganPartnerKind;

    const isNegative =
      formEntryType === 'ADVANCE_KARYAWAN' || formEntryType === 'VENDOR_ADVANCE';
    const signedAmount = isNegative ? -numericAmount : numericAmount;
    const expenseCategory: ApAgingEntry['expenseCategory'] =
      formEntryType === 'ADVANCE_KARYAWAN'
        ? 'BIAYA_ADVANCE'
        : formEntryType === 'VENDOR_ADVANCE'
        ? 'TALANGAN_VENDOR'
        : 'HUTANG_TALANGAN';

    const matchedCoa = activeCoas.find(
      c => c.name.toLowerCase() === formCoaName.trim().toLowerCase()
    );

    const payload: ApAgingEntry = {
      id: editingEntry ? editingEntry.id : `apent-${Date.now()}`,
      entryNumber:
        formEntryNumber.trim() ||
        allocateDocumentNumber(
          formEntryType === 'ADVANCE_KARYAWAN' ? 'ADV' : 'TLG',
          apEntries.map(x => x.entryNumber)
        ),
      entryType: formEntryType,
      partnerType: effectivePartnerType,
      partnerName: formPartnerName.trim(),
      partnerId: formPartnerId || undefined,
      relatedVendorName: formRelatedVendorName.trim() || undefined,
      coveredByName: formCoveredByName.trim() || undefined,
      transactionDate: formTransactionDate,
      dueDate: formDueDate || undefined,
      coaName: formCoaName.trim() || 'Perjalanan Dinas',
      coaCode: matchedCoa?.code,
      costCenterName: formCostCenterName || undefined,
      department: formDepartment || undefined,
      expenseCategory,
      amount: numericAmount,
      signedAmount,
      description:
        formDescription.trim() ||
        (formEntryType === 'ADVANCE_KARYAWAN'
          ? `Biaya Advance ${formCoaName || 'Perjalanan Dinas'} — ${formPartnerName.trim()}`
          : formEntryType === 'VENDOR_ADVANCE'
          ? `Uang Muka / Talangan Vendor — ${formPartnerName.trim()}`
          : `Hutang Talangan Vendor — ${formPartnerName.trim()}`),
      sourceBank: formSourceBank || undefined,
      proofNumber: formProofNumber.trim() || undefined,
      proofImage: formProofImage || undefined,
      status: editingEntry ? editingEntry.status : 'OPEN',
      settledDate: editingEntry?.settledDate,
      settlementReference: editingEntry?.settlementReference,
      settlementNotes: editingEntry?.settlementNotes,
      settlementProofImage: editingEntry?.settlementProofImage,
      settledBy: editingEntry?.settledBy,
      createdBy: editingEntry ? editingEntry.createdBy : currentUser.name,
      createdAt: editingEntry ? editingEntry.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    if (editingEntry) {
      onUpdateApEntry(payload);
      setFeedbackBanner({
        type: 'success',
        text: `Entri ${payload.entryNumber} (${payload.partnerName}) berhasil diperbarui.`
      });
    } else {
      onAddApEntry(payload);
      setFeedbackBanner({
        type: 'success',
        text: `${
          payload.entryType === 'ADVANCE_KARYAWAN'
            ? 'Biaya Advance Karyawan'
            : payload.entryType === 'VENDOR_ADVANCE'
            ? 'Talangan / Advance Vendor'
            : 'Hutang Talangan Vendor'
        } untuk ${payload.partnerName} (${formatSignedRupiah(payload.signedAmount)}) berhasil ditambahkan ke AP Aging.`
      });
    }
    setShowEntryModal(false);
    setEditingEntry(null);
  };

  // Confirm GRN Payment
  const handleConfirmGrnPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingGrn) return;

    const existingRefs = grns.map(g => g.paymentReference);
    const finalPaymentRef = paymentReferenceNo.trim()
      ? paymentReferenceNo.trim()
      : allocateDocumentNumber('TRF', existingRefs);
    recordUsedDocumentNumber('TRF', finalPaymentRef);

    const updatedGrn: GoodsReceipt = {
      ...payingGrn,
      paymentStatus: 'PAID',
      paidDate: paymentDate,
      paymentReference: finalPaymentRef,
      paymentSourceBank: paymentAccount,
      paymentProofImage: paymentProofImage || undefined,
      notes: `${payingGrn.notes ? payingGrn.notes + ' • ' : ''}Lunas via ${paymentAccount} tgl ${paymentDate} (${paymentProofNotes || 'Pelunasan Hutang Dagang'})`
    };

    onUpdateGRN(updatedGrn);
    setPayingGrn(null);
    setPaymentProofImage('');
    setPaymentProofNotes('');
    setPaymentPasteNotice(null);
    setFeedbackBanner({
      type: 'success',
      text: `Tagihan ${payingGrn.grnNumber} kepada ${payingGrn.vendorName} berhasil dicatat LUNAS.`
    });
  };

  // Confirm Settlement / Payment for Manual AP Entry
  const handleConfirmEntrySettlement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingEntry) return;

    const finalRef = settleReference.trim()
      ? settleReference.trim()
      : allocateDocumentNumber('TRF', [
          ...grns.map(g => g.paymentReference),
          ...apEntries.map(a => a.settlementReference)
        ]);
    recordUsedDocumentNumber('TRF', finalRef);

    const updated: ApAgingEntry = {
      ...settlingEntry,
      status: 'SETTLED',
      settledDate: settleDate,
      settlementReference: finalRef,
      settlementNotes: settleNotes.trim() || undefined,
      settlementProofImage: settleProofImage || undefined,
      settledBy: currentUser.name,
      updatedAt: new Date().toISOString()
    };

    onUpdateApEntry(updated);
    setSettlingEntry(null);
    setSettleNotes('');
    setSettleProofImage('');
    setSettlePasteNotice(null);
    setFeedbackBanner({
      type: 'success',
      text: `${updated.entryNumber} (${updated.partnerName}) berhasil ditandai ${
        updated.signedAmount < 0 ? 'SELESAI / SETTLED' : 'LUNAS'
      }.`
    });
  };

  const handleConfirmDeleteEntry = () => {
    if (!deletingEntry) return;
    onDeleteApEntry(deletingEntry.id);
    setFeedbackBanner({
      type: 'info',
      text: `Entri ${deletingEntry.entryNumber} (${deletingEntry.partnerName}) telah dihapus dari AP Aging.`
    });
    setDeletingEntry(null);
  };

  const handlePrint = () => {
    window.print();
  };

  const formNumericPreview = Math.abs(Number(String(formAmount).replace(/[^0-9.]/g, '')) || 0);
  const formIsMinus =
    formEntryType === 'ADVANCE_KARYAWAN' || formEntryType === 'VENDOR_ADVANCE';

  const currentPartnerSelectIsEmployee =
    formEntryType === 'ADVANCE_KARYAWAN' ||
    (formEntryType === 'VENDOR_TALANGAN' && formTalanganPartnerKind === 'EMPLOYEE');

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-white tracking-tight flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-amber-400 shrink-0" />
            <span>Accounts Payable (AP) Aging, Advance &amp; Vendor Talangan</span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Pantau hutang dagang rekanan (GRN), Biaya Advance karyawan (nilai minus, mis. Perjalanan Dinas), serta pembayaran vendor yang ditalangi dahulu
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => openCreateEntryModal('ADVANCE_KARYAWAN')}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-violet-600/20 transition-all"
          >
            <PlusCircle className="w-4 h-4" />
            <span>+ Tambah Advance / Talangan</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs flex items-center gap-2 transition-colors"
          >
            <Printer className="w-3.5 h-3.5 text-cyan-400" />
            <span>Cetak Laporan AP</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {feedbackBanner && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 print:hidden ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
              : feedbackBanner.type === 'error'
              ? 'bg-rose-950/50 border-rose-500/40 text-rose-200'
              : 'bg-cyan-950/50 border-cyan-500/40 text-cyan-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedbackBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="p-1 rounded hover:bg-slate-800/70 text-slate-300"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 6 KPI Cards: Netto AP, Biaya Advance (Minus), & 4 Aging Buckets */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Netto Saldo AP */}
        <div
          onClick={() => {
            setAgingFilter('ALL');
            setTypeFilter('ALL');
            setStatusFilter('UNPAID');
          }}
          className={`p-3.5 rounded-2xl border transition-all cursor-pointer shadow-lg ${
            agingFilter === 'ALL' && typeFilter === 'ALL' && statusFilter === 'UNPAID'
              ? 'bg-amber-950/40 border-amber-500/60 ring-1 ring-amber-500/30'
              : 'bg-slate-900 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Netto AP Aging
            </span>
            <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div
            className={`text-base sm:text-lg font-black font-mono ${
              totalNetOutstanding < 0 ? 'text-violet-300' : 'text-amber-300'
            }`}
          >
            {formatSignedRupiah(totalNetOutstanding)}
          </div>
          <span className="text-[10px] text-slate-400 mt-1 block leading-tight">
            {openItems.length} Aktif • Hutang {formatRupiah(totalPayablePositive)}
          </span>
        </div>

        {/* Total Biaya Advance / Talangan Minus */}
        <div
          onClick={() => {
            setAgingFilter('ALL');
            setTypeFilter(typeFilter === 'ADVANCE_KARYAWAN' ? 'ALL' : 'ADVANCE_KARYAWAN');
            setStatusFilter('UNPAID');
          }}
          className={`p-3.5 rounded-2xl border transition-all cursor-pointer shadow-lg ${
            typeFilter === 'ADVANCE_KARYAWAN' || typeFilter === 'VENDOR_ADVANCE'
              ? 'bg-violet-950/50 border-violet-500/60 ring-1 ring-violet-500/30'
              : 'bg-slate-900 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-bold text-violet-300 uppercase tracking-wider">
              Biaya Advance (-)
            </span>
            <ArrowDownRight className="w-3.5 h-3.5 text-violet-400" />
          </div>
          <div className="text-base sm:text-lg font-black text-violet-300 font-mono">
            {totalAdvanceNegative < 0 ? formatSignedRupiah(totalAdvanceNegative) : 'Rp 0'}
          </div>
          <span className="text-[10px] text-violet-300/80 mt-1 block leading-tight">
            {activeAdvanceCount} Advance / Talangan (-)
          </span>
        </div>

        {/* 0 - 30 Hari */}
        <div
          onClick={() => {
            setAgingFilter('CURRENT');
            setStatusFilter('UNPAID');
          }}
          className={`p-3.5 rounded-2xl border transition-all cursor-pointer shadow-lg ${
            agingFilter === 'CURRENT'
              ? 'bg-emerald-950/40 border-emerald-500/60 ring-1 ring-emerald-500/30'
              : 'bg-slate-900 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
              0 - 30 Hari
            </span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div
            className={`text-base sm:text-lg font-black font-mono ${
              currentTotal < 0 ? 'text-violet-300' : 'text-white'
            }`}
          >
            {formatSignedRupiah(currentTotal)}
          </div>
          <span className="text-[10px] text-emerald-400/80 mt-1 block">Lancar</span>
        </div>

        {/* 31 - 60 Hari */}
        <div
          onClick={() => {
            setAgingFilter('31_60');
            setStatusFilter('UNPAID');
          }}
          className={`p-3.5 rounded-2xl border transition-all cursor-pointer shadow-lg ${
            agingFilter === '31_60'
              ? 'bg-cyan-950/40 border-cyan-500/60 ring-1 ring-cyan-500/30'
              : 'bg-slate-900 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider">
              31 - 60 Hari
            </span>
            <Clock className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div
            className={`text-base sm:text-lg font-black font-mono ${
              aging31to60Total < 0 ? 'text-violet-300' : 'text-white'
            }`}
          >
            {formatSignedRupiah(aging31to60Total)}
          </div>
          <span className="text-[10px] text-cyan-400/80 mt-1 block">Jatuh Tempo</span>
        </div>

        {/* 61 - 90 Hari */}
        <div
          onClick={() => {
            setAgingFilter('61_90');
            setStatusFilter('UNPAID');
          }}
          className={`p-3.5 rounded-2xl border transition-all cursor-pointer shadow-lg ${
            agingFilter === '61_90'
              ? 'bg-amber-950/40 border-amber-500/60 ring-1 ring-amber-500/30'
              : 'bg-slate-900 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
              61 - 90 Hari
            </span>
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div
            className={`text-base sm:text-lg font-black font-mono ${
              aging61to90Total < 0 ? 'text-violet-300' : 'text-white'
            }`}
          >
            {formatSignedRupiah(aging61to90Total)}
          </div>
          <span className="text-[10px] text-amber-400/80 mt-1 block">Prioritas</span>
        </div>

        {/* > 90 Hari */}
        <div
          onClick={() => {
            setAgingFilter('OVER_90');
            setStatusFilter('UNPAID');
          }}
          className={`p-3.5 rounded-2xl border transition-all cursor-pointer shadow-lg ${
            agingFilter === 'OVER_90'
              ? 'bg-rose-950/40 border-rose-500/60 ring-1 ring-rose-500/30'
              : 'bg-slate-900 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-bold text-rose-400 uppercase tracking-wider">
              &gt; 90 Hari
            </span>
            <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <div
            className={`text-base sm:text-lg font-black font-mono ${
              over90Total < 0 ? 'text-violet-300' : 'text-rose-300'
            }`}
          >
            {formatSignedRupiah(over90Total)}
          </div>
          <span className="text-[10px] text-rose-400/80 mt-1 block">Overdue</span>
        </div>
      </div>

      {/* Tabs & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800 pb-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('SUMMARY')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              activeTab === 'SUMMARY'
                ? 'bg-amber-600 text-slate-950 shadow-md shadow-amber-600/30'
                : 'bg-slate-800 text-slate-400 hover:text-white border border-slate-700'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Rekap per Rekanan ({partnerSummaryList.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('DETAIL')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              activeTab === 'DETAIL'
                ? 'bg-amber-600 text-slate-950 shadow-md shadow-amber-600/30'
                : 'bg-slate-800 text-slate-400 hover:text-white border border-slate-700'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Buku Rincian Tagihan &amp; Advance ({filteredList.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Filter Jenis Transaksi */}
          <select
            value={typeFilter}
            onChange={e => setTypeFilter(e.target.value as TypeFilter)}
            className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs"
          >
            <option value="ALL">Semua Jenis AP</option>
            <option value="GRN">Hutang GRN / PO (+)</option>
            <option value="ADVANCE_KARYAWAN">Biaya Advance Karyawan (-)</option>
            <option value="VENDOR_ADVANCE">Vendor Ditalangi / Advance (-)</option>
            <option value="VENDOR_TALANGAN">Hutang Talangan Vendor (+)</option>
          </select>

          {/* Filter Status */}
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as 'ALL' | 'UNPAID' | 'PAID')}
            className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs"
          >
            <option value="UNPAID">Aktif / Belum Selesai</option>
            <option value="PAID">Lunas / Settled</option>
            <option value="ALL">Semua Status</option>
          </select>

          {/* Filter Aging Bucket */}
          <select
            value={agingFilter}
            onChange={e => setAgingFilter(e.target.value as 'ALL' | AgingBucket)}
            className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs"
          >
            <option value="ALL">Semua Umur</option>
            <option value="CURRENT">0 - 30 Hari</option>
            <option value="31_60">31 - 60 Hari</option>
            <option value="61_90">61 - 90 Hari</option>
            <option value="OVER_90">&gt; 90 Hari</option>
          </select>

          {/* Search */}
          <div className="relative flex-1 sm:flex-none">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Cari rekanan, COA, No. dokumen..."
              className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs w-full sm:w-52 focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>
      </div>

      {/* TAB 1: REKAPITULASI PER REKANAN (VENDOR & KARYAWAN ADVANCE) */}
      {activeTab === 'SUMMARY' && (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 shadow-xl overflow-hidden">
          <div className="p-4 bg-slate-800/60 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-amber-400" />
              <h2 className="font-bold text-white text-xs">
                Rekapitulasi Saldo AP per Rekanan (Vendor &amp; Karyawan Biaya Advance)
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <span className="text-slate-400">
                Hutang: <b className="text-amber-300 font-mono">{formatRupiah(totalPayablePositive)}</b>
              </span>
              <span className="text-slate-400">
                Advance (-): <b className="text-violet-300 font-mono">{totalAdvanceNegative < 0 ? formatSignedRupiah(totalAdvanceNegative) : 'Rp 0'}</b>
              </span>
              <span className="text-slate-300">
                Netto AP: <b className={`font-mono ${totalNetOutstanding < 0 ? 'text-violet-300' : 'text-emerald-300'}`}>{formatSignedRupiah(totalNetOutstanding)}</b>
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/70 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">Rekanan (Vendor / Karyawan)</th>
                  <th className="px-4 py-3 text-center">Dokumen</th>
                  <th className="px-4 py-3 text-right">0 - 30 Hari</th>
                  <th className="px-4 py-3 text-right">31 - 60 Hari</th>
                  <th className="px-4 py-3 text-right">61 - 90 Hari</th>
                  <th className="px-4 py-3 text-right">&gt; 90 Hari</th>
                  <th className="px-4 py-3 text-right text-amber-400">Netto Saldo AP</th>
                  <th className="px-4 py-3 text-center print:hidden">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {partnerSummaryList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                      <div className="space-y-2">
                        <p>Belum ada saldo AP Aging aktif (hutang vendor, advance karyawan, maupun vendor talangan).</p>
                        <button
                          type="button"
                          onClick={() => openCreateEntryModal('ADVANCE_KARYAWAN')}
                          className="px-3.5 py-1.5 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 font-bold text-xs inline-flex items-center gap-1.5"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          <span>Tambah Advance Karyawan / Vendor Talangan</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  partnerSummaryList.map(p => (
                    <tr key={p.key} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-white text-sm">{p.partnerName}</span>
                          {p.partnerType === 'EMPLOYEE' ? (
                            <span className="px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-500/40 text-violet-300 text-[10px] font-bold inline-flex items-center gap-1">
                              <UserCheck className="w-3 h-3" />
                              Karyawan • Biaya Advance
                            </span>
                          ) : p.hasVendorTalangan ? (
                            <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold inline-flex items-center gap-1">
                              <HandCoins className="w-3 h-3" />
                              Vendor • Talangan/Advance
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-400 text-[10px] font-semibold">
                              Vendor Rekanan
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          COA: {Array.from(p.coaLabels).join(', ') || '-'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono text-[11px] border border-slate-700">
                          {p.docCount} Dok
                        </span>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono ${
                          p.current < 0 ? 'text-violet-300 font-semibold' : 'text-emerald-400'
                        }`}
                      >
                        {p.current !== 0 ? formatSignedRupiah(p.current) : '-'}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono ${
                          p.days31to60 < 0 ? 'text-violet-300 font-semibold' : 'text-cyan-300'
                        }`}
                      >
                        {p.days31to60 !== 0 ? formatSignedRupiah(p.days31to60) : '-'}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono ${
                          p.days61to90 < 0 ? 'text-violet-300 font-semibold' : 'text-amber-400'
                        }`}
                      >
                        {p.days61to90 !== 0 ? formatSignedRupiah(p.days61to90) : '-'}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-bold ${
                          p.over90 < 0 ? 'text-violet-300' : 'text-rose-400'
                        }`}
                      >
                        {p.over90 !== 0 ? formatSignedRupiah(p.over90) : '-'}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-black text-sm ${
                          p.total < 0 ? 'text-violet-300' : 'text-amber-300'
                        }`}
                      >
                        {formatSignedRupiah(p.total)}
                      </td>
                      <td className="px-4 py-3 text-center print:hidden">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPartnerFilter(p.partnerName);
                            setActiveTab('DETAIL');
                          }}
                          className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-400 hover:text-white border border-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                        >
                          <span>Rincian</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="bg-slate-800/90 font-bold border-t-2 border-slate-700 text-white">
                <tr>
                  <td className="px-4 py-3 uppercase text-xs">Netto Seluruh Rekanan:</td>
                  <td className="px-4 py-3 text-center font-mono">
                    {partnerSummaryList.reduce((acc, r) => acc + r.docCount, 0)} Dok
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-400">
                    {formatSignedRupiah(partnerSummaryList.reduce((acc, r) => acc + r.current, 0))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-cyan-300">
                    {formatSignedRupiah(partnerSummaryList.reduce((acc, r) => acc + r.days31to60, 0))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-amber-400">
                    {formatSignedRupiah(partnerSummaryList.reduce((acc, r) => acc + r.days61to90, 0))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-rose-400">
                    {formatSignedRupiah(partnerSummaryList.reduce((acc, r) => acc + r.over90, 0))}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono text-sm font-black ${
                      partnerSummaryList.reduce((acc, r) => acc + r.total, 0) < 0
                        ? 'text-violet-300'
                        : 'text-amber-300'
                    }`}
                  >
                    {formatSignedRupiah(partnerSummaryList.reduce((acc, r) => acc + r.total, 0))}
                  </td>
                  <td className="print:hidden"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: BUKU RINCIAN TAGIHAN, ADVANCE & TALANGAN */}
      {activeTab === 'DETAIL' && (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 shadow-xl overflow-hidden">
          <div className="p-4 bg-slate-800/60 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-400" />
              <h2 className="font-bold text-white text-xs">
                Buku Rincian Tagihan GRN, Biaya Advance Karyawan &amp; Vendor Talangan
                {selectedPartnerFilter !== 'ALL' && (
                  <span className="text-amber-400 ml-1">({selectedPartnerFilter})</span>
                )}
              </h2>
            </div>
            {selectedPartnerFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedPartnerFilter('ALL')}
                className="text-[11px] text-cyan-400 hover:underline self-start sm:self-auto"
              >
                Tampilkan Semua Rekanan
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/70 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">No. Dokumen &amp; Jenis</th>
                  <th className="px-4 py-3">Rekanan &amp; COA</th>
                  <th className="px-4 py-3">Tgl / Batas Tempo</th>
                  <th className="px-4 py-3 text-center">Umur</th>
                  <th className="px-4 py-3 text-right">PPh 23</th>
                  <th className="px-4 py-3 text-right text-cyan-300">Nilai AP Aging</th>
                  <th className="px-4 py-3 text-center">Bukti</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right print:hidden">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {filteredList.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                      Tidak ada data AP Aging, Advance, atau Talangan yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredList.map(item => {
                    const agingCategoryColor =
                      item.category === 'CURRENT'
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : item.category === '31_60'
                        ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
                        : item.category === '61_90'
                        ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                        : 'bg-rose-500/10 text-rose-400 border-rose-500/30';

                    const isNegative = item.signedAmount < 0;

                    return (
                      <tr key={item.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="px-4 py-3">
                          <span className="font-mono font-bold text-white block">{item.docNumber}</span>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.entryType === 'ADVANCE_KARYAWAN' && (
                              <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-500/40 text-violet-200 text-[9px] font-bold">
                                BIAYA ADVANCE (-)
                              </span>
                            )}
                            {item.entryType === 'VENDOR_ADVANCE' && (
                              <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 text-[9px] font-bold">
                                TALANGAN VENDOR (-)
                              </span>
                            )}
                            {item.entryType === 'VENDOR_TALANGAN' && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[9px] font-bold">
                                HUTANG TALANGAN (+)
                              </span>
                            )}
                            {item.entryType === 'GRN' && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 text-[9px] font-bold">
                                GRN / PO
                              </span>
                            )}
                          </div>
                          {item.subRef && item.entryType === 'GRN' && (
                            <span className="text-[10px] text-slate-500 block mt-0.5 font-mono truncate max-w-[160px]">
                              {item.subRef}
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 max-w-[260px]">
                          <div className="font-bold text-white text-xs flex items-center gap-1.5">
                            {item.partnerType === 'EMPLOYEE' ? (
                              <UserCheck className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                            ) : (
                              <Building2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                            <span className="truncate">{item.partnerName}</span>
                          </div>
                          <span className="text-[10px] text-cyan-300 font-semibold block mt-0.5">
                            COA: {item.coaName} • {item.costCenterName}
                          </span>
                          <span className="text-[10px] text-slate-400 block truncate" title={item.description}>
                            {item.description}
                          </span>
                          {item.coveredByName && (
                            <span className="text-[10px] text-amber-300/90 block">
                              Ditalangi oleh: {item.coveredByName}
                            </span>
                          )}
                          {item.relatedVendorName && (
                            <span className="text-[10px] text-cyan-300/90 block">
                              Vendor terkait: {item.relatedVendorName}
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <div className="text-slate-300 font-mono text-[11px]">{item.dateLabel}</div>
                          <div className="text-[10px] text-amber-400 font-mono mt-0.5">
                            Batas: {item.dueDateLabel}
                          </div>
                        </td>

                        <td className="px-4 py-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border inline-block ${agingCategoryColor}`}
                          >
                            {item.agingDays} Hr
                          </span>
                        </td>

                        <td className="px-4 py-3 text-right font-mono text-amber-400">
                          {item.pph23Amount > 0 ? `- ${formatRupiah(item.pph23Amount)}` : '-'}
                        </td>

                        <td
                          className={`px-4 py-3 text-right font-mono font-black text-xs sm:text-sm ${
                            isNegative ? 'text-violet-300' : 'text-cyan-300'
                          }`}
                        >
                          {formatSignedRupiah(item.signedAmount)}
                        </td>

                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedProofModal({
                                title: `Bukti Dokumen: ${item.proofNumber || item.docNumber}`,
                                subtitle: `${item.partnerName} • COA ${item.coaName}`,
                                proofImage: item.proofImage,
                                settlementProofImage: item.settlementProofImage
                              })
                            }
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-slate-700 text-[10px] font-bold inline-flex items-center gap-1"
                          >
                            <Receipt className="w-3 h-3" />
                            <span>{item.proofImage || item.settlementProofImage ? 'Lihat' : 'Info'}</span>
                          </button>
                        </td>

                        <td className="px-4 py-3 text-center">
                          {item.isSettled ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
                              ✓ {isNegative ? 'Settled' : 'Lunas'} ({item.settledDate || 'OK'})
                            </span>
                          ) : (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${
                                isNegative
                                  ? 'bg-violet-500/20 text-violet-200 border-violet-500/40'
                                  : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                              }`}
                            >
                              {isNegative ? '⏳ Open Advance' : '⏳ Belum Dibayar'}
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right print:hidden">
                          <div className="inline-flex items-center gap-1.5">
                            {item.source === 'GRN' && item.grn && !item.isSettled && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayingGrn(item.grn!);
                                  setPaymentProofImage('');
                                  setPaymentProofNotes('');
                                  setPaymentPasteNotice(null);
                                  setPaymentReferenceNo(
                                    previewNextDocumentNumber(
                                      'TRF',
                                      grns.map(x => x.paymentReference)
                                    )
                                  );
                                }}
                                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1 shadow-sm"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                <span>Bayar</span>
                              </button>
                            )}

                            {item.source === 'MANUAL_ENTRY' && item.apEntry && (
                              <>
                                {!item.isSettled && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSettlingEntry(item.apEntry!);
                                      setSettleDate(new Date().toISOString().split('T')[0]);
                                      setSettleReference(
                                        previewNextDocumentNumber('TRF', [
                                          ...grns.map(x => x.paymentReference),
                                          ...apEntries.map(x => x.settlementReference)
                                        ])
                                      );
                                      setSettleNotes('');
                                      setSettleProofImage('');
                                      setSettlePasteNotice(null);
                                    }}
                                    className={`px-2.5 py-1.5 rounded-xl font-bold text-xs inline-flex items-center gap-1 shadow-sm ${
                                      isNegative
                                        ? 'bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 text-white'
                                        : 'bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-slate-950'
                                    }`}
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>{isNegative ? 'Settlement' : 'Bayar'}</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => openEditEntryModal(item.apEntry!)}
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-cyan-300 border border-slate-700"
                                  title="Edit Entri AP"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setDeletingEntry(item.apEntry!)}
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/70 text-slate-400 hover:text-rose-300 border border-slate-700"
                                  title="Hapus Entri AP"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                            {item.source === 'GRN' && item.isSettled && (
                              <span className="text-[10px] text-slate-500 font-mono">
                                Ref: {item.settlementRef || 'Transfer'}
                              </span>
                            )}

                            {item.source === 'GRN' && item.grn && isGm && onDeleteGRN && (
                              confirmDeleteGrnId === item.grn.id ? (
                                <div className="flex items-center gap-1 bg-rose-950/70 border border-rose-500/50 rounded-lg px-2 py-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteGRN(item.grn!.id);
                                      setConfirmDeleteGrnId(null);
                                      setFeedbackBanner({
                                        type: 'info',
                                        text: `Tagihan GRN ${item.docNumber} (${item.partnerName}) berhasil dihapus dari AP Aging & Receiving.`
                                      });
                                    }}
                                    className="text-[10px] font-bold text-white bg-rose-600 hover:bg-rose-500 px-2 py-0.5 rounded"
                                  >
                                    Ya, Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteGrnId(null)}
                                    className="text-[10px] font-semibold text-slate-300 hover:text-white px-1.5 py-0.5"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteGrnId(item.grn!.id)}
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/70 text-slate-400 hover:text-rose-300 border border-slate-700"
                                  title="Hapus Tagihan GRN (Khusus GM)"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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
      )}

      {/* MODAL TAMBAH / EDIT ADVANCE KARYAWAN & VENDOR TALANGAN */}
      {showEntryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md overflow-hidden">
          <div
            className="bg-slate-900 border border-slate-700 text-slate-100 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
            onPaste={e =>
              void handleClipboardPasteEvent(e, setFormProofImage, setEntryPasteNotice)
            }
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-800/80 shrink-0">
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-violet-400" />
                <div>
                  <h3 className="font-bold text-white text-sm">
                    {editingEntry
                      ? `Edit Entri AP Aging (${editingEntry.entryNumber})`
                      : 'Tambah Advance Karyawan / Vendor Talangan ke AP Aging'}
                  </h3>
                  <p className="text-[10px] text-slate-400">
                    Advance karyawan (seperti COA Perjalanan Dinas) &amp; talangan vendor otomatis tercatat minus (-), atau catat hutang talangan vendor (+)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowEntryModal(false);
                  setEditingEntry(null);
                }}
                className="p-1 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEntrySubmit} className="p-5 space-y-4 overflow-y-auto">
              {/* 3 Mode Cards */}
              <div>
                <label className="block text-slate-300 text-xs font-bold mb-2">
                  Pilih Jenis Pencatatan AP Aging *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleSwitchFormEntryType('ADVANCE_KARYAWAN')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      formEntryType === 'ADVANCE_KARYAWAN'
                        ? 'bg-violet-950/60 border-violet-500 ring-1 ring-violet-500/40'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <UserCheck className="w-4 h-4 text-violet-400" />
                      <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200">
                        NILAI MINUS (-)
                      </span>
                    </div>
                    <div className="text-xs font-bold text-white">Advance Karyawan</div>
                    <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                      Mis. COA Perjalanan Dinas. Rekanan = Karyawan, masuk Biaya Advance.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSwitchFormEntryType('VENDOR_ADVANCE')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      formEntryType === 'VENDOR_ADVANCE'
                        ? 'bg-cyan-950/60 border-cyan-500 ring-1 ring-cyan-500/40'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <HandCoins className="w-4 h-4 text-cyan-400" />
                      <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200">
                        NILAI MINUS (-)
                      </span>
                    </div>
                    <div className="text-xs font-bold text-white">Vendor Ditalangi / DP</div>
                    <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                      Uang muka / talangan bayar duluan ke Vendor (mengurangi hutang vendor).
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSwitchFormEntryType('VENDOR_TALANGAN')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      formEntryType === 'VENDOR_TALANGAN'
                        ? 'bg-amber-950/60 border-amber-500 ring-1 ring-amber-500/40'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <ArrowUpRight className="w-4 h-4 text-amber-400" />
                      <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">
                        NILAI PLUS (+)
                      </span>
                    </div>
                    <div className="text-xs font-bold text-white">Hutang Talangan Vendor</div>
                    <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                      Vendor sudah ditalangi staf/pihak lain, wajib diganti GMCC.
                    </div>
                  </button>
                </div>
              </div>

              {/* Partner Selection */}
              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-white">
                    {formEntryType === 'ADVANCE_KARYAWAN'
                      ? 'Rekanan Karyawan Penerima Advance *'
                      : formEntryType === 'VENDOR_ADVANCE'
                      ? 'Rekanan Vendor yang Ditalangi / Diberi DP *'
                      : 'Rekanan Hutang Talangan *'}
                  </label>
                  <div className="flex items-center gap-2">
                    {formEntryType === 'VENDOR_TALANGAN' && (
                      <div className="inline-flex rounded-lg bg-slate-800 p-0.5 border border-slate-700 text-[10px]">
                        <button
                          type="button"
                          onClick={() => {
                            setFormTalanganPartnerKind('VENDOR');
                            setFormPartnerMode('SELECT');
                            setFormPartnerId(vendors[0]?.id || '');
                            setFormPartnerName(vendors[0]?.name || '');
                          }}
                          className={`px-2 py-0.5 rounded-md font-bold ${
                            formTalanganPartnerKind === 'VENDOR'
                              ? 'bg-amber-500 text-slate-950'
                              : 'text-slate-400'
                          }`}
                        >
                          Vendor
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFormTalanganPartnerKind('EMPLOYEE');
                            setFormPartnerMode('SELECT');
                            setFormPartnerId(activeUsers[0]?.id || '');
                            setFormPartnerName(activeUsers[0]?.name || '');
                          }}
                          className={`px-2 py-0.5 rounded-md font-bold ${
                            formTalanganPartnerKind === 'EMPLOYEE'
                              ? 'bg-amber-500 text-slate-950'
                              : 'text-slate-400'
                          }`}
                        >
                          Karyawan Penanggung
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (formPartnerMode === 'SELECT') {
                          setFormPartnerMode('CUSTOM');
                          setFormPartnerId('');
                          setFormPartnerName('');
                        } else {
                          setFormPartnerMode('SELECT');
                          if (currentPartnerSelectIsEmployee) {
                            setFormPartnerId(activeUsers[0]?.id || '');
                            setFormPartnerName(activeUsers[0]?.name || '');
                          } else {
                            setFormPartnerId(vendors[0]?.id || '');
                            setFormPartnerName(vendors[0]?.name || '');
                          }
                        }
                      }}
                      className="text-[11px] font-semibold text-cyan-400 hover:underline"
                    >
                      {formPartnerMode === 'SELECT'
                        ? currentPartnerSelectIsEmployee
                          ? 'Ketik Nama Karyawan Lain'
                          : 'Ketik Nama Vendor Manual'
                        : currentPartnerSelectIsEmployee
                        ? 'Pilih dari Daftar Karyawan'
                        : 'Pilih dari Master Vendor'}
                    </button>
                  </div>
                </div>

                {formPartnerMode === 'SELECT' ? (
                  currentPartnerSelectIsEmployee ? (
                    <select
                      value={formPartnerName}
                      onChange={e => {
                        const selected = activeUsers.find(u => u.name === e.target.value);
                        setFormPartnerName(e.target.value);
                        setFormPartnerId(selected?.id || '');
                        if (selected?.department) setFormDepartment(selected.department);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-violet-500"
                      required
                    >
                      <option value="">-- Pilih Karyawan GMCC --</option>
                      {activeUsers.map(u => (
                        <option key={u.id} value={u.name}>
                          {u.name} — {u.department} {u.jobTitle ? `(${u.jobTitle})` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={formPartnerName}
                      onChange={e => {
                        const selected = vendors.find(v => v.name === e.target.value);
                        setFormPartnerName(e.target.value);
                        setFormPartnerId(selected?.id || '');
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-cyan-500"
                      required
                    >
                      <option value="">-- Pilih Vendor Rekanan --</option>
                      {vendors.map(v => (
                        <option key={v.id} value={v.name}>
                          {v.name} ({v.code}) — {v.category}
                        </option>
                      ))}
                    </select>
                  )
                ) : (
                  <input
                    type="text"
                    value={formPartnerName}
                    onChange={e => setFormPartnerName(e.target.value)}
                    placeholder={
                      currentPartnerSelectIsEmployee
                        ? 'Ketik nama lengkap karyawan penerima advance...'
                        : 'Ketik nama vendor rekanan...'
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-violet-500"
                    required
                  />
                )}

                {formEntryType !== 'ADVANCE_KARYAWAN' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-slate-400 text-[11px] font-semibold mb-1">
                        Ditalangi Oleh / PIC (Opsional)
                      </label>
                      <input
                        type="text"
                        value={formCoveredByName}
                        onChange={e => setFormCoveredByName(e.target.value)}
                        placeholder="Mis. Kas Operasional / Nama Staf"
                        className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                    {formEntryType === 'VENDOR_TALANGAN' && formTalanganPartnerKind === 'EMPLOYEE' && (
                      <div>
                        <label className="block text-slate-400 text-[11px] font-semibold mb-1">
                          Untuk Pembayaran Vendor (Opsional)
                        </label>
                        <input
                          type="text"
                          value={formRelatedVendorName}
                          onChange={e => setFormRelatedVendorName(e.target.value)}
                          placeholder="Nama vendor yang dibayarkan..."
                          className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Nomor Dokumen, Tanggal, COA, Cost Center */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Nomor Referensi / Voucher AP *
                  </label>
                  <input
                    type="text"
                    value={formEntryNumber}
                    onChange={e => setFormEntryNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono text-xs focus:outline-none focus:border-violet-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Akun COA *
                  </label>
                  <select
                    value={formCoaName}
                    onChange={e => setFormCoaName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-violet-500"
                    required
                  >
                    {activeCoas.map(c => (
                      <option key={c.id} value={c.name}>
                        {c.name} ({c.glAccountCode || c.code})
                      </option>
                    ))}
                    {!activeCoas.some(c => c.name.toLowerCase() === 'perjalanan dinas') && (
                      <option value="Perjalanan Dinas">Perjalanan Dinas (Biaya Advance)</option>
                    )}
                    {formCoaName &&
                      !activeCoas.some(c => c.name === formCoaName) &&
                      formCoaName !== 'Perjalanan Dinas' && (
                        <option value={formCoaName}>{formCoaName}</option>
                      )}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Tanggal Transaksi *
                  </label>
                  <input
                    type="date"
                    value={formTransactionDate}
                    onChange={e => setFormTransactionDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono text-xs focus:outline-none focus:border-violet-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    {formEntryType === 'ADVANCE_KARYAWAN'
                      ? 'Batas Pertanggungjawaban (Settlement)'
                      : 'Tanggal Jatuh Tempo'}
                  </label>
                  <input
                    type="date"
                    value={formDueDate}
                    onChange={e => setFormDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono text-xs focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Cost Center
                  </label>
                  <select
                    value={formCostCenterName}
                    onChange={e => setFormCostCenterName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-violet-500"
                  >
                    <option value="">-- Pilih Cost Center --</option>
                    {costCenters.map(cc => (
                      <option key={cc.id} value={cc.name}>
                        {cc.name} ({cc.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Nominal (IDR) *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formAmount}
                    onKeyDown={(e) =>
                      handleStrictNumericKeyDown(e, {
                        allowDecimal: false,
                        onInvalidInput: (msg) => setEntryFormError(msg)
                      })
                    }
                    onPaste={(e) =>
                      handleStrictNumericPaste(e, {
                        allowDecimal: false,
                        onInvalidInput: (msg) => setEntryFormError(msg)
                      })
                    }
                    onChange={e => {
                      const res = sanitizeStrictNumericInput(e.target.value, false);
                      if (!res.valid) {
                        setEntryFormError('Kolom Nominal hanya menerima angka bulat positif (0-9) tanpa huruf atau simbol.');
                        return;
                      }
                      setEntryFormError(null);
                      setFormAmount(res.cleaned);
                    }}
                    placeholder="Contoh: 5000000"
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono font-bold text-xs focus:outline-none focus:border-violet-500"
                    required
                  />
                </div>
              </div>

              {entryFormError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{entryFormError}</span>
                </div>
              )}

              {/* Live Accounting Preview Box */}
              <div
                className={`p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  formIsMinus
                    ? 'bg-violet-950/40 border-violet-500/40'
                    : 'bg-amber-950/40 border-amber-500/40'
                }`}
              >
                <div>
                  <div className="font-bold text-white">
                    {formEntryType === 'ADVANCE_KARYAWAN'
                      ? 'Masuk Biaya Advance (Saldo Minus di AP Aging)'
                      : formEntryType === 'VENDOR_ADVANCE'
                      ? 'Masuk Talangan / Advance Vendor (Saldo Minus di AP Aging)'
                      : 'Masuk Hutang Talangan Vendor (Saldo Plus di AP Aging)'}
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    Rekanan: <b>{formPartnerName || '(Belum dipilih)'}</b> • COA:{' '}
                    <b>{formCoaName || 'Perjalanan Dinas'}</b>
                  </div>
                </div>
                <div
                  className={`text-base font-black font-mono shrink-0 ${
                    formIsMinus ? 'text-violet-300' : 'text-amber-300'
                  }`}
                >
                  {formNumericPreview > 0
                    ? formatSignedRupiah(formIsMinus ? -formNumericPreview : formNumericPreview)
                    : formIsMinus
                    ? '-Rp 0'
                    : 'Rp 0'}
                </div>
              </div>

              {/* Sumber Dana & Keterangan */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Sumber Dana / Rekening
                  </label>
                  <select
                    value={formSourceBank}
                    onChange={e => setFormSourceBank(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs"
                  >
                    {availableBankAccounts.map(b => (
                      <option
                        key={b.id}
                        value={`${b.bankName} - Rek. ${b.accountNumber} (${b.purpose})`}
                      >
                        {b.bankName} - Rek. {b.accountNumber} ({b.purpose})
                      </option>
                    ))}
                    <option value="Kas Kecil Operasional GMCC">Kas Kecil Operasional GMCC</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    No. Bukti Transfer / Nota (Opsional • bisa Ctrl+V foto)
                  </label>
                  <input
                    type="text"
                    value={formProofNumber}
                    onChange={e => setFormProofNumber(e.target.value)}
                    placeholder="Contoh: TRF-CA-001 atau NOTA-01"
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono text-xs focus:outline-none focus:border-violet-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 text-xs font-semibold mb-1">
                  Keterangan / Keperluan *
                </label>
                <textarea
                  value={formDescription}
                  onChange={e => setFormDescription(e.target.value)}
                  placeholder={
                    formEntryType === 'ADVANCE_KARYAWAN'
                      ? 'Contoh: Uang muka perjalanan dinas ke Jakarta untuk koordinasi ITDC...'
                      : 'Contoh: Talangan DP vendor sound system event / pelunasan awal vendor...'
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-violet-500"
                  rows={2}
                  required
                />
              </div>

              {/* Bukti Gambar: Upload + Paste Ctrl+V */}
              <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-300">
                    Bukti Transfer / Nota (Opsional — Unggah atau Ctrl+V)
                  </span>
                  <div className="flex items-center gap-2">
                    <label className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Pilih File</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={e => {
                          const file = e.target.files?.[0];
                          if (file) {
                            void processImageFile(
                              file,
                              setFormProofImage,
                              setEntryPasteNotice,
                              'diunggah'
                            );
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        void handleReadClipboardButton(setFormProofImage, setEntryPasteNotice)
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 text-[11px] font-bold inline-flex items-center gap-1.5"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>Tempel Gambar (Ctrl+V)</span>
                    </button>
                  </div>
                </div>

                {entryPasteNotice && (
                  <p className="text-[11px] text-emerald-400">{entryPasteNotice}</p>
                )}

                {formProofImage && (
                  <div className="relative inline-block mt-1">
                    <img
                      src={formProofImage}
                      alt="Bukti Advance / Talangan"
                      className="max-h-32 rounded-lg border border-slate-700 object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setFormProofImage('')}
                      className="absolute -top-2 -right-2 p-1 rounded-full bg-rose-600 text-white shadow"
                      title="Hapus gambar"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setShowEntryModal(false);
                    setEditingEntry(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 text-white font-bold text-xs shadow-lg flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{editingEntry ? 'Simpan Perubahan' : 'Simpan ke AP Aging'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL SETTLEMENT / PELUNASAN ADVANCE & TALANGAN */}
      {settlingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md overflow-hidden">
          <div
            className="bg-slate-900 border border-slate-700 text-slate-100 rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
            onPaste={e =>
              void handleClipboardPasteEvent(e, setSettleProofImage, setSettlePasteNotice)
            }
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-800/80 shrink-0">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-violet-400" />
                <div>
                  <h3 className="font-bold text-white text-sm">
                    {settlingEntry.signedAmount < 0
                      ? 'Pertanggungjawaban / Settlement Advance'
                      : 'Pelunasan Hutang Talangan Vendor'}
                  </h3>
                  <div className="text-[10px] text-slate-400 font-mono">
                    {settlingEntry.entryNumber} • Rekanan: {settlingEntry.partnerName}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSettlingEntry(null)}
                className="p-1 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmEntrySettlement} className="p-5 space-y-4 overflow-y-auto">
              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Rekanan:</span>
                  <span className="font-bold text-white">{settlingEntry.partnerName}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Akun COA:</span>
                  <span className="text-cyan-300 font-semibold">{settlingEntry.coaName}</span>
                </div>
                <div className="flex justify-between text-sm font-bold pt-2 border-t border-slate-800">
                  <span className="text-slate-300">Nilai Saldo AP:</span>
                  <span
                    className={`font-mono font-black ${
                      settlingEntry.signedAmount < 0 ? 'text-violet-300' : 'text-amber-300'
                    }`}
                  >
                    {formatSignedRupiah(settlingEntry.signedAmount)}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Tanggal {settlingEntry.signedAmount < 0 ? 'Settlement' : 'Pelunasan'} *
                  </label>
                  <input
                    type="date"
                    value={settleDate}
                    onChange={e => setSettleDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono text-xs"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    No. Referensi Settlement / Transfer *
                  </label>
                  <input
                    type="text"
                    value={settleReference}
                    onChange={e => setSettleReference(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono text-xs"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Catatan Pertanggungjawaban / Realisasi
                  </label>
                  <textarea
                    value={settleNotes}
                    onChange={e => setSettleNotes(e.target.value)}
                    placeholder="Contoh: Nota perjalanan dinas lengkap diterima & sisa kas sudah dikembalikan..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs"
                    rows={2}
                  />
                </div>

                <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-300">
                      Bukti Settlement / Transfer (Ctrl+V atau File)
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1">
                        <Upload className="w-3 h-3" />
                        <span>Pilih File</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={e => {
                            const f = e.target.files?.[0];
                            if (f) {
                              void processImageFile(
                                f,
                                setSettleProofImage,
                                setSettlePasteNotice,
                                'diunggah'
                              );
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          void handleReadClipboardButton(
                            setSettleProofImage,
                            setSettlePasteNotice
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <ClipboardPaste className="w-3 h-3" />
                        <span>Tempel (Ctrl+V)</span>
                      </button>
                    </div>
                  </div>
                  {settlePasteNotice && (
                    <p className="text-[11px] text-emerald-400">{settlePasteNotice}</p>
                  )}
                  {settleProofImage && (
                    <img
                      src={settleProofImage}
                      alt="Bukti Settlement"
                      className="max-h-32 rounded-lg border border-slate-700 object-contain"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setSettlingEntry(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {settlingEntry.signedAmount < 0
                      ? 'Konfirmasi Selesai (Settled)'
                      : 'Konfirmasi Pelunasan'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PELUNASAN TAGIHAN GRN VENDOR */}
      {payingGrn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md overflow-hidden">
          <div
            className="bg-slate-900 border border-slate-700 text-slate-100 rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
            onPaste={e =>
              void handleClipboardPasteEvent(e, setPaymentProofImage, setPaymentPasteNotice)
            }
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-800/80 shrink-0">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="font-bold text-white text-sm">
                    Pelunasan Hutang Dagang Rekanan (AP Payment)
                  </h3>
                  <div className="text-[10px] text-slate-400 font-mono">
                    {payingGrn.grnNumber} • Rekanan: {payingGrn.vendorName}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPayingGrn(null)}
                className="p-1 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmGrnPayment} className="p-5 space-y-4 overflow-y-auto">
              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Nomor Dokumen Penerimaan:</span>
                  <span className="font-mono text-white font-bold">{payingGrn.grnNumber}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Ref PO &amp; DO Vendor:</span>
                  <span className="font-mono text-white">
                    {payingGrn.poNumber} • {payingGrn.deliveryOrderNumber || '-'}
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Total Bruto Nota:</span>
                  <span className="font-mono text-white">
                    {formatRupiah(payingGrn.totalInvoiceAudited)}
                  </span>
                </div>
                {payingGrn.taxPPh23Applicable && (
                  <div className="flex justify-between text-amber-400">
                    <span>Potongan PPh 23 (2%):</span>
                    <span className="font-mono font-bold">
                      -{' '}
                      {formatRupiah(
                        payingGrn.taxPPh23Amount || Math.round(payingGrn.totalInvoiceAudited * 0.02)
                      )}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-base font-bold text-white pt-2 border-t border-slate-800">
                  <span className="text-cyan-300">Total Netto Yang Dibayarkan:</span>
                  <span className="font-mono text-cyan-300 font-black">
                    {formatRupiah(
                      payingGrn.netPaymentAmount ||
                        (payingGrn.taxPPh23Applicable
                          ? payingGrn.totalInvoiceAudited -
                            (payingGrn.taxPPh23Amount ||
                              Math.round(payingGrn.totalInvoiceAudited * 0.02))
                          : payingGrn.totalInvoiceAudited)
                    )}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Tanggal Pelunasan / Transfer *
                  </label>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={e => setPaymentDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono text-xs focus:outline-none focus:border-amber-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Rekening Sumber Pembayaran (Bank GMCC) *
                  </label>
                  <select
                    value={paymentAccount}
                    onChange={e => setPaymentAccount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-amber-500"
                  >
                    {availableBankAccounts.map(b => (
                      <option
                        key={b.id}
                        value={`${b.bankName} - Rek. ${b.accountNumber} (${b.purpose})`}
                      >
                        {b.bankName} - Rek. {b.accountNumber} ({b.accountHolder}) — {b.purpose}
                      </option>
                    ))}
                    {availableBankAccounts.length === 0 && (
                      <option value="Bank Mandiri - Rek. 161-00-998877 (Operasional GMCC)">
                        Bank Mandiri - Rek. 161-00-998877 (Operasional GMCC)
                      </option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Nomor Referensi Transfer / No. Cek *
                  </label>
                  <input
                    type="text"
                    value={paymentReferenceNo}
                    onChange={e => setPaymentReferenceNo(e.target.value)}
                    placeholder="Contoh: TRF/GMCC/2026/11/001"
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono text-xs focus:outline-none focus:border-amber-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-300 text-xs font-semibold mb-1">
                    Catatan Pembayaran (Opsional)
                  </label>
                  <textarea
                    value={paymentProofNotes}
                    onChange={e => setPaymentProofNotes(e.target.value)}
                    placeholder="Keterangan transfer atau catatan finance..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-none focus:border-amber-500"
                    rows={2}
                  />
                </div>

                <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-300">
                      Bukti Transfer (Unggah atau Ctrl+V)
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1">
                        <Upload className="w-3 h-3" />
                        <span>Pilih File</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={e => {
                            const f = e.target.files?.[0];
                            if (f) {
                              void processImageFile(
                                f,
                                setPaymentProofImage,
                                setPaymentPasteNotice,
                                'diunggah'
                              );
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          void handleReadClipboardButton(
                            setPaymentProofImage,
                            setPaymentPasteNotice
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-200 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <ClipboardPaste className="w-3 h-3" />
                        <span>Tempel (Ctrl+V)</span>
                      </button>
                    </div>
                  </div>
                  {paymentPasteNotice && (
                    <p className="text-[11px] text-emerald-400">{paymentPasteNotice}</p>
                  )}
                  {paymentProofImage && (
                    <img
                      src={paymentProofImage}
                      alt="Bukti Transfer"
                      className="max-h-32 rounded-lg border border-slate-700 object-contain"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setPayingGrn(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 flex items-center gap-1.5 transition-all"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Konfirmasi Pelunasan &amp; Catat Lunas</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL KONFIRMASI HAPUS ENTRI MANUAL */}
      {deletingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
          <div className="bg-slate-900 border border-rose-500/40 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Hapus Entri AP Aging?</h3>
                <p className="text-xs text-slate-400 font-mono">{deletingEntry.entryNumber}</p>
              </div>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Entri untuk rekanan <b>{deletingEntry.partnerName}</b> (COA {deletingEntry.coaName}) sebesar{' '}
              <b className="font-mono">{formatSignedRupiah(deletingEntry.signedAmount)}</b> akan dihapus dari data AP Aging.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setDeletingEntry(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteEntry}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PREVIEW BUKTI NOTA / TRANSFER */}
      {selectedProofModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md overflow-hidden">
          <div className="bg-slate-900 border border-slate-700 text-slate-100 rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800 bg-slate-800/80">
              <div>
                <span className="font-bold text-white text-xs flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-emerald-400" />
                  {selectedProofModal.title}
                </span>
                <span className="text-[10px] text-slate-400 block mt-0.5">
                  {selectedProofModal.subtitle}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProofModal(null)}
                className="p-1 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4 bg-slate-950 overflow-y-auto">
              {selectedProofModal.proofImage ? (
                <div className="space-y-1.5 text-center">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Bukti Nota / Pencairan Awal
                  </span>
                  <img
                    src={selectedProofModal.proofImage}
                    alt="Bukti Dokumen"
                    className="max-h-[360px] mx-auto w-auto object-contain rounded-lg shadow-lg"
                  />
                </div>
              ) : (
                <div className="text-center p-6 text-slate-500 text-xs">
                  Belum ada lampiran gambar bukti awal yang diunggah untuk dokumen ini.
                </div>
              )}

              {selectedProofModal.settlementProofImage && (
                <div className="space-y-1.5 text-center pt-3 border-t border-slate-800">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block">
                    Bukti Pelunasan / Settlement
                  </span>
                  <img
                    src={selectedProofModal.settlementProofImage}
                    alt="Bukti Settlement"
                    className="max-h-[360px] mx-auto w-auto object-contain rounded-lg shadow-lg"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
