import React, { useState, useMemo } from 'react';
import { FoodFlashRecord, GoodsReceipt, UserAccount, isFoodFlashEligible } from '../types/procurement';
import { 
  Utensils, 
  TrendingUp, 
  DollarSign, 
  Edit3, 
  Save, 
  Plus, 
  AlertCircle, 
  CheckCircle2, 
  FileSpreadsheet,
  Calendar,
  Building2,
  RefreshCw,
  Sparkles,
  Filter,
  Layers,
  Trash2,
  X
} from 'lucide-react';

export type PeriodFilterMode = 'MTD' | 'YTD' | 'QTD' | 'SEMESTER' | 'MANUAL';

interface DailyFoodFlashViewProps {
  records: FoodFlashRecord[];
  grns: GoodsReceipt[];
  currentUser: UserAccount;
  onUpdateRecord: (record: FoodFlashRecord) => void;
  onAddRecord: (record: FoodFlashRecord) => void;
  onDeleteRecord?: (recordId: string) => void;
}

export const DailyFoodFlashView: React.FC<DailyFoodFlashViewProps> = ({
  records,
  grns,
  currentUser,
  onUpdateRecord,
  onAddRecord,
  onDeleteRecord
}) => {
  const [activeSegment, setActiveSegment] = useState<'GABUNGAN' | 'NUKA' | 'MICE'>('GABUNGAN');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editMiceRevenue, setEditMiceRevenue] = useState<string>('');
  const [editNukaRevenue, setEditNukaRevenue] = useState<string>('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [flashBanner, setFlashBanner] = useState<{ type: 'success' | 'info'; text: string } | null>(null);
  const isGm = currentUser.role === 'GM';

  // Period Filter States: MTD, YTD, QTD, SEMESTER, MANUAL
  const [periodMode, setPeriodMode] = useState<PeriodFilterMode>('MTD');
  // USER REQUEST: Default to current active month (e.g. 2026-11) instead of stuck on October
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const nowYm = new Date().toISOString().substring(0, 7);
    return nowYm || '2026-11';
  });
  const [selectedYear, setSelectedYear] = useState(2026);
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(4);
  const [selectedSemester, setSelectedSemester] = useState<1 | 2>(2);
  const [manualStartDate, setManualStartDate] = useState('2026-11-01');
  const [manualEndDate, setManualEndDate] = useState('2026-11-30');

  // New record form — starts cleanly at 0 (empty string with placeholder "0") to prevent input errors
  const [newDate, setNewDate] = useState(new Date().toISOString().split('T')[0]);
  const [manualMiceRevenue, setManualMiceRevenue] = useState<string>('');
  const [manualNukaRevenue, setManualNukaRevenue] = useState<string>('');
  const [newNotes, setNewNotes] = useState('');

  // Clean numeric input helper: strips non-digits and redundant leading zeros so typing starts cleanly from 0
  const sanitizeRevenueInput = (raw: string): string => {
    const digitsOnly = String(raw || '').replace(/\D/g, '');
    if (!digitsOnly) return '';
    return digitsOnly.replace(/^0+(?=\d)/, '');
  };

  // Safeguard number helper to avoid ANY NaN
  const safeNum = (val: any): number => {
    if (val === undefined || val === null || val === '') return 0;
    const cleaned = typeof val === 'string' ? val.replace(/[^\d.-]/g, '') : val;
    if (cleaned === '') return 0;
    const num = Number(cleaned);
    return isNaN(num) ? 0 : num;
  };

  const safePct = (cost: number, revenue: number): number => {
    const c = safeNum(cost);
    const r = safeNum(revenue);
    if (r <= 0 || c <= 0) return 0;
    const pct = (c / r) * 100;
    return isNaN(pct) ? 0 : Number(pct.toFixed(1));
  };

  const formatRupiah = (val?: number) => {
    const num = safeNum(val);
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(num);
  };

  // Helper to normalize any date string into YYYY-MM-DD
  const normalizeDateToYmd = (dateStr?: string): string => {
    if (!dateStr) return '';
    const cleaned = String(dateStr).trim();
    // Check if YYYY-MM-DD
    const ymdMatch = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (ymdMatch) {
      const y = ymdMatch[1];
      const m = ymdMatch[2].padStart(2, '0');
      const d = ymdMatch[3].padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    // Check if DD/MM/YYYY or D/M/YYYY or DD-MM-YYYY or DD.MM.YYYY
    const slashMatch = cleaned.match(/^(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})/);
    if (slashMatch) {
      const d = slashMatch[1].padStart(2, '0');
      const m = slashMatch[2].padStart(2, '0');
      const y = slashMatch[3];
      return `${y}-${m}-${d}`;
    }
    // Check if YYYY/MM/DD
    const ySlashMatch = cleaned.match(/^(\d{4})[\/\.](\d{1,2})[\/\.](\d{1,2})/);
    if (ySlashMatch) {
      const y = ySlashMatch[1];
      const m = ySlashMatch[2].padStart(2, '0');
      const d = ySlashMatch[3].padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    try {
      const parsed = new Date(cleaned);
      if (!isNaN(parsed.getTime())) {
        return parsed.toISOString().split('T')[0];
      }
    } catch (e) {
      // fallback
    }
    return '';
  };

  // Summary map of Food Costs directly from Goods Receipts (GRN)
  const grnDailySummaryMap = useMemo(() => {
    const map = new Map<string, {
      date: string;
      nukaCost: number;
      miceCost: number;
      totalCost: number;
      grnCount: number;
      grnNumbers: string[];
      vendorNames: string[];
      itemsCount: number;
    }>();

    (grns || []).forEach(grn => {
      const rawDate = grn.receiptProofDate || grn.receiptDate || (grn as any).receiptDateIso;
      const grnDate = normalizeDateToYmd(rawDate) || new Date().toISOString().split('T')[0];

      if (!map.has(grnDate)) {
        map.set(grnDate, {
          date: grnDate,
          nukaCost: 0,
          miceCost: 0,
          totalCost: 0,
          grnCount: 0,
          grnNumbers: [],
          vendorNames: [],
          itemsCount: 0
        });
      }

      const data = map.get(grnDate)!;
      let grnHasEligibleFood = false;

      (grn.items || []).forEach(it => {
        const itemCoaName = it.coaName || grn.coaName;
        const itemCoaCode = it.coaCode;
        const itemOutlet = it.outletDestination;

        // USER REQUEST:
        // 1. COA BPP: Hanya ada pilihan NUKA atau MICE -> Selalu masuk Daily Food Flash
        // 2. COA EVENT: Ada 3 pilihan (NUKA, MICE, dan TIDAK KEDUANYA) -> Masuk jika NUKA/MICE, diabaikan jika 'NONE'
        // 3. COA Lainnya (NON BPP, Transport, Rental, dll): DINONAKTIFKAN & TIDAK MASUK!
        const check = isFoodFlashEligible(itemCoaName, itemCoaCode, itemOutlet);
        if (!check.eligible || !check.outlet) {
          // Strictly skip non-BPP items or Event items marked as NONE
          return;
        }

        grnHasEligibleFood = true;
        data.itemsCount += 1;
        const itemCost = safeNum(it.totalPriceNota) || (safeNum(it.qtyReceived) * safeNum(it.unitPriceNota)) || 0;

        if (check.outlet === 'NUKA') {
          data.nukaCost += itemCost;
        } else if (check.outlet === 'MICE') {
          data.miceCost += itemCost;
        }
        data.totalCost += itemCost;
      });

      if (grnHasEligibleFood) {
        data.grnCount += 1;
        if (grn.grnNumber && !data.grnNumbers.includes(grn.grnNumber)) data.grnNumbers.push(grn.grnNumber);
        if (grn.vendorName && !data.vendorNames.includes(grn.vendorName)) data.vendorNames.push(grn.vendorName);
      }
    });

    // Hapus entri tanggal jika tidak ada nota BPP / Food Cost yang eligible
    Array.from(map.entries()).forEach(([dateKey, val]) => {
      if (val.itemsCount === 0 || val.totalCost === 0) {
        map.delete(dateKey);
      }
    });

    return map;
  }, [grns]);

  // USER REQUEST: INTEGRASI OTOMATIS PENERIMAAN BARANG (RECEIVING) KE DAILY FOOD FLASH
  // Menggabungkan data FoodFlashRecord dengan akumulasi Food Cost aktual dari seluruh GRN yang telah diterima
  const mergedRecords = useMemo(() => {
    const map = new Map<string, FoodFlashRecord>();

    // 1. Masukkan semua rekapan manual yang tersimpan
    (records || []).forEach(rec => {
      if (rec.date) {
        const normDate = normalizeDateToYmd(rec.date) || rec.date;
        map.set(normDate, { ...rec, date: normDate });
      }
    });

    // 2. Sinkronkan dengan data penerimaan barang fisik (GRN)
    grnDailySummaryMap.forEach((grnData, date) => {
      if (map.has(date)) {
        const existing = map.get(date)!;
        const nukaCost = grnData.nukaCost > 0 ? grnData.nukaCost : safeNum(existing.nukaFoodCost);
        const miceCost = grnData.miceCost > 0 ? grnData.miceCost : safeNum(existing.miceFoodCost);
        const combinedCost = nukaCost + miceCost;
        const nukaRev = safeNum(existing.nukaRevenue);
        const miceRev = safeNum(existing.miceRevenue);
        const totalRev = nukaRev + miceRev;

        map.set(date, {
          ...existing,
          nukaFoodCost: nukaCost,
          nukaFoodCostPercentage: safePct(nukaCost, nukaRev),
          miceFoodCost: miceCost,
          miceFoodCostPercentage: safePct(miceCost, miceRev),
          combinedFoodCost: combinedCost,
          combinedRevenue: totalRev,
          combinedFoodCostPercentage: safePct(combinedCost, totalRev),
          notes: existing.notes || `Otomatis sinkron dari ${grnData.grnCount} nota GRN (${grnData.vendorNames.join(', ')})`
        });
      } else {
        // Otomatis buat entri baru berdasarkan receiving pada tanggal tersebut
        const nukaCost = grnData.nukaCost;
        const miceCost = grnData.miceCost;
        const combinedCost = grnData.totalCost;

        map.set(date, {
          id: `ff-auto-${date}`,
          date,
          nukaRevenue: 0,
          nukaFoodCost: nukaCost,
          nukaFoodCostPercentage: 0,
          miceRevenue: 0,
          miceFoodCost: miceCost,
          miceFoodCostPercentage: 0,
          combinedRevenue: 0,
          combinedFoodCost: combinedCost,
          combinedFoodCostPercentage: 0,
          targetFoodCostPercentage: 32.0,
          notes: `Otomatis ditarik dari ${grnData.grnCount} nota GRN (${grnData.vendorNames.join(', ')})`
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [records, grnDailySummaryMap]);

  // Helper to calculate Food Cost from Goods Receipts for a specific date
  const calculateFoodCostFromReceiving = (targetDate: string) => {
    const norm = normalizeDateToYmd(targetDate);
    const summary = grnDailySummaryMap.get(norm);
    if (summary && summary.totalCost > 0) {
      return {
        nukaCost: summary.nukaCost,
        miceCost: summary.miceCost,
        combinedCost: summary.totalCost
      };
    }
    return { nukaCost: 0, miceCost: 0, combinedCost: 0 };
  };

  const startEdit = (rec: FoodFlashRecord) => {
    setEditingId(rec.id);
    const miceVal = safeNum(rec.miceRevenue);
    const nukaVal = safeNum(rec.nukaRevenue);
    setEditMiceRevenue(miceVal > 0 ? String(miceVal) : '');
    setEditNukaRevenue(nukaVal > 0 ? String(nukaVal) : '');
  };

  const saveEdit = (rec: FoodFlashRecord) => {
    const nukaCost = safeNum(rec.nukaFoodCost);
    const miceCost = safeNum(rec.miceFoodCost);
    const combinedCost = nukaCost + miceCost;

    const nukaRev = safeNum(editNukaRevenue);
    const miceRev = safeNum(editMiceRevenue);
    const totalRev = nukaRev + miceRev;

    const nukaPct = safePct(nukaCost, nukaRev);
    const micePct = safePct(miceCost, miceRev);
    const combinedPct = safePct(combinedCost, totalRev);

    const updated: FoodFlashRecord = {
      ...rec,
      nukaRevenue: nukaRev,
      nukaFoodCost: nukaCost,
      nukaFoodCostPercentage: nukaPct,
      miceRevenue: miceRev,
      miceFoodCost: miceCost,
      miceFoodCostPercentage: micePct,
      combinedRevenue: totalRev,
      combinedFoodCost: combinedCost,
      combinedFoodCostPercentage: combinedPct
    };

    const isAlreadyInRecords = (records || []).some(r => r.id === rec.id || r.date === rec.date);
    if (isAlreadyInRecords) {
      onUpdateRecord(updated);
    } else {
      onAddRecord(updated);
    }
    setEditingId(null);
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const { nukaCost, miceCost, combinedCost } = calculateFoodCostFromReceiving(newDate);

    const nukaRev = safeNum(manualNukaRevenue);
    const miceRev = safeNum(manualMiceRevenue);
    const totalRev = nukaRev + miceRev;

    const nukaPct = safePct(nukaCost, nukaRev);
    const micePct = safePct(miceCost, miceRev);
    const combinedPct = safePct(combinedCost, totalRev);

    const newRec: FoodFlashRecord = {
      id: `ff-${newDate}`,
      date: newDate,
      nukaRevenue: nukaRev,
      nukaFoodCost: nukaCost,
      nukaFoodCostPercentage: nukaPct,
      miceRevenue: miceRev,
      miceFoodCost: miceCost,
      miceFoodCostPercentage: micePct,
      combinedRevenue: totalRev,
      combinedFoodCost: combinedCost,
      combinedFoodCostPercentage: combinedPct,
      targetFoodCostPercentage: 32.0,
      notes: newNotes || 'Rekapan omset manual & biaya makanan otomatis dari Receiving'
    };

    onAddRecord(newRec);
    setManualNukaRevenue('');
    setManualMiceRevenue('');
    setNewNotes('');
    setShowAddModal(false);
  };

  // Compute active date range and descriptive label
  const { rangeStart, rangeEnd, periodLabel } = useMemo(() => {
    let start = '2026-10-01';
    let end = '2026-10-31';
    let label = 'Month to Date (MTD)';

    const monthNames: Record<string, string> = {
      '01': 'Januari', '02': 'Februari', '03': 'Maret', '04': 'April',
      '05': 'Mei', '06': 'Juni', '07': 'Juli', '08': 'Agustus',
      '09': 'September', '10': 'Oktober', '11': 'November', '12': 'Desember'
    };

    if (periodMode === 'MTD') {
      start = `${selectedMonth}-01`;
      end = `${selectedMonth}-31`;
      const [y, m] = selectedMonth.split('-');
      const mName = monthNames[m] || m;
      label = `Month to Date (MTD) - ${mName} ${y}`;
    } else if (periodMode === 'YTD') {
      start = `${selectedYear}-01-01`;
      end = `${selectedYear}-12-31`;
      label = `Year to Date (YTD) - Tahun ${selectedYear}`;
    } else if (periodMode === 'QTD') {
      if (selectedQuarter === 1) {
        start = `${selectedYear}-01-01`;
        end = `${selectedYear}-03-31`;
      } else if (selectedQuarter === 2) {
        start = `${selectedYear}-04-01`;
        end = `${selectedYear}-06-30`;
      } else if (selectedQuarter === 3) {
        start = `${selectedYear}-07-01`;
        end = `${selectedYear}-09-30`;
      } else {
        start = `${selectedYear}-10-01`;
        end = `${selectedYear}-12-31`;
      }
      label = `Quarter to Date (Q${selectedQuarter} ${selectedYear}: ${start} s/d ${end})`;
    } else if (periodMode === 'SEMESTER') {
      if (selectedSemester === 1) {
        start = `${selectedYear}-01-01`;
        end = `${selectedYear}-06-30`;
      } else {
        start = `${selectedYear}-07-01`;
        end = `${selectedYear}-12-31`;
      }
      label = `Semester ${selectedSemester} Tahun ${selectedYear} (${start} s/d ${end})`;
    } else if (periodMode === 'MANUAL') {
      start = manualStartDate;
      end = manualEndDate;
      label = `Rentang Manual (${manualStartDate} s/d ${manualEndDate})`;
    }

    return { rangeStart: start, rangeEnd: end, periodLabel: label };
  }, [periodMode, selectedMonth, selectedYear, selectedQuarter, selectedSemester, manualStartDate, manualEndDate]);

  // Filtered records matching active period (using mergedRecords containing both stored & GRN receiving)
  const filteredRecords = useMemo(() => {
    return mergedRecords
      .filter(r => {
        if (!r.date) return false;
        return r.date >= rangeStart && r.date <= rangeEnd;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [mergedRecords, rangeStart, rangeEnd]);

  // Sums safely guarded against NaN for the active period
  const periodNukaRev = filteredRecords.reduce((s, r) => s + safeNum(r.nukaRevenue), 0);
  const periodNukaCost = filteredRecords.reduce((s, r) => s + safeNum(r.nukaFoodCost), 0);
  const periodNukaPct = safePct(periodNukaCost, periodNukaRev);

  const periodMiceRev = filteredRecords.reduce((s, r) => s + safeNum(r.miceRevenue), 0);
  const periodMiceCost = filteredRecords.reduce((s, r) => s + safeNum(r.miceFoodCost), 0);
  const periodMicePct = safePct(periodMiceCost, periodMiceRev);

  const periodCombRev = filteredRecords.reduce((s, r) => s + safeNum(r.combinedRevenue), 0);
  const periodCombCost = filteredRecords.reduce((s, r) => s + safeNum(r.combinedFoodCost), 0);
  const periodCombPct = safePct(periodCombCost, periodCombRev);

  // USER REQUEST: Pilihan bulan di Daily Food Flash lengkap seluruh 12 bulan (Januari s/d Desember)
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    // Sediakan 12 bulan lengkap untuk 2026
    for (let i = 1; i <= 12; i++) {
      const mStr = i.toString().padStart(2, '0');
      set.add(`2026-${mStr}`);
    }
    // Tambahkan bulan dari data rekapan yang ada
    mergedRecords.forEach(r => {
      if (r.date && r.date.length >= 7) {
        set.add(r.date.substring(0, 7));
      }
    });
    // Tambahkan bulan saat ini
    const nowYm = new Date().toISOString().substring(0, 7);
    set.add(nowYm);

    return Array.from(set).sort().reverse();
  }, [mergedRecords]);

  const formatMonthLabel = (ym: string) => {
    const parts = ym.split('-');
    if (parts.length < 2) return ym;
    const y = parts[0];
    const m = parts[1];
    const mNames: Record<string, string> = {
      '01': 'Januari', '02': 'Februari', '03': 'Maret', '04': 'April',
      '05': 'Mei', '06': 'Juni', '07': 'Juli', '08': 'Agustus',
      '09': 'September', '10': 'Oktober', '11': 'November', '12': 'Desember'
    };
    return `${mNames[m] || m} ${y}`;
  };

  // Export to CSV for active period
  const handleExportCsv = () => {
    const headers = [
      'Tanggal',
      'Revenue NUKA BEACH CLUB',
      'Food Cost NUKA BEACH CLUB',
      'Food Cost % NUKA',
      'Revenue MICE',
      'Food Cost MICE',
      'Food Cost % MICE',
      'Total Revenue Gabungan',
      'Total Food Cost Gabungan',
      'Rasio Gabungan %',
      'Target %',
      'Catatan'
    ];
    const rows = filteredRecords.map(r => [
      r.date,
      safeNum(r.nukaRevenue),
      safeNum(r.nukaFoodCost),
      `${safePct(r.nukaFoodCost, r.nukaRevenue)}%`,
      safeNum(r.miceRevenue),
      safeNum(r.miceFoodCost),
      `${safePct(r.miceFoodCost, r.miceRevenue)}%`,
      safeNum(r.combinedRevenue),
      safeNum(r.combinedFoodCost),
      `${safePct(r.combinedFoodCost, r.combinedRevenue)}%`,
      `${r.targetFoodCostPercentage || 32}%`,
      `"${r.notes || ''}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Daily_Food_Flash_${periodMode}_GMCC_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-white tracking-tight flex items-center gap-2">
            <Utensils className="w-5 h-5 text-emerald-400" />
            Daily Food Flash System (NUKA BEACH CLUB, MICE &amp; Gabungan)
          </h1>
          <p className="text-xs text-slate-400">
            Biaya bahan makanan diambil otomatis dari data Goods Receiving yang disetujui, omset diinput secara manual
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => {
              let count = 0;
              mergedRecords.forEach(rec => {
                const existing = records.find(r => r.date === rec.date);
                if (existing) {
                  onUpdateRecord(rec);
                } else {
                  onAddRecord(rec);
                }
                count++;
              });
              setFlashBanner({
                type: 'success',
                text: `Sinkronisasi berhasil! ${count} tanggal data biaya penerimaan barang (GRN) telah diperbarui ke Daily Food Flash.`
              });
            }}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
            title="Sinkronkan data penerimaan barang GRN langsung ke penyimpanan Food Flash"
          >
            <RefreshCw className="w-4 h-4 text-emerald-400" />
            <span>Sinkronkan GRN</span>
          </button>
          <button
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span>Ekspor CSV ({periodMode})</span>
          </button>
          <button
            onClick={() => {
              setManualNukaRevenue('');
              setManualMiceRevenue('');
              setNewNotes('');
              setShowAddModal(true);
            }}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-lg shadow-emerald-700/20 flex items-center gap-1.5 transition-all hover:scale-105"
          >
            <Plus className="w-4 h-4" />
            <span>Input Omset Hari Ini</span>
          </button>
        </div>
      </div>

      {flashBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            flashBanner.type === 'success'
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
              : 'bg-cyan-950/50 border-cyan-500/40 text-cyan-200'
          }`}
        >
          <span>{flashBanner.text}</span>
          <button
            type="button"
            onClick={() => setFlashBanner(null)}
            className="text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Informational Banner: Otomatisasi Aliran Data Penerimaan Barang (GRN) ke Daily Food Flash */}
      <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/30 via-slate-900 to-cyan-950/30 border border-emerald-500/20 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="font-bold text-white flex items-center gap-2">
              <span>Aliran Otomatis: Penerimaan Barang (GRN) ➜ Daily Food Flash</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold">
                Aktif &amp; Terhubung
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Barang yang diterima di modul <b>Goods Receiving (GRN)</b> dengan tujuan <b>NUKA BEACH CLUB</b> atau <b>MICE BANQUET</b> (khususnya pengadaan COA <b>BPP</b>) langsung otomatis masuk sebagai biaya makanan (Food Cost) harian.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-300 shrink-0 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800">
          <span className="text-slate-500">Total GRN Terdeteksi:</span>
          <b className="text-emerald-400">{grns.length} Dokumen</b>
        </div>
      </div>

      {/* FILTER PERIODE MULTI-OPSI: MTD, YTD, QTD, SEMESTER, MANUAL */}
      <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-cyan-400" />
            <span className="text-xs font-bold text-white uppercase tracking-wider">
              Pilihan Periode Laporan Food Flash:
            </span>
          </div>

          {/* Mode Selector Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setPeriodMode('MTD')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                periodMode === 'MTD'
                  ? 'bg-cyan-600 text-white shadow-md shadow-cyan-600/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Month to Date (MTD)
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('YTD')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                periodMode === 'YTD'
                  ? 'bg-cyan-600 text-white shadow-md shadow-cyan-600/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Year to Date (YTD)
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('QTD')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                periodMode === 'QTD'
                  ? 'bg-cyan-600 text-white shadow-md shadow-cyan-600/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Quarter (QTD)
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('SEMESTER')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                periodMode === 'SEMESTER'
                  ? 'bg-cyan-600 text-white shadow-md shadow-cyan-600/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Semester (S1 / S2)
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('MANUAL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                periodMode === 'MANUAL'
                  ? 'bg-cyan-600 text-white shadow-md shadow-cyan-600/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Manual (Rentang)
            </button>
          </div>
        </div>

        {/* Sub-controls based on active periodMode */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
          <div className="flex items-center gap-3">
            {periodMode === 'MTD' && (
              <div className="flex items-center gap-2">
                <span className="text-slate-400">Pilih Bulan:</span>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-white font-bold focus:outline-none focus:border-cyan-500"
                >
                  {availableMonths.map(m => (
                    <option key={m} value={m}>
                      {formatMonthLabel(m)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {periodMode === 'YTD' && (
              <div className="flex items-center gap-2">
                <span className="text-slate-400">Pilih Tahun:</span>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-white font-bold focus:outline-none focus:border-cyan-500"
                >
                  <option value={2026}>Tahun 2026</option>
                  <option value={2025}>Tahun 2025</option>
                </select>
              </div>
            )}

            {periodMode === 'QTD' && (
              <div className="flex items-center gap-2">
                <span className="text-slate-400">Pilih Triwulan:</span>
                <div className="flex items-center gap-1.5">
                  {[
                    { q: 1, label: 'Q1 (Jan - Mar)' },
                    { q: 2, label: 'Q2 (Apr - Jun)' },
                    { q: 3, label: 'Q3 (Jul - Sep)' },
                    { q: 4, label: 'Q4 (Okt - Des)' }
                  ].map(({ q, label }) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setSelectedQuarter(q as any)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all ${
                        selectedQuarter === q
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50 font-bold'
                          : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {periodMode === 'SEMESTER' && (
              <div className="flex items-center gap-2">
                <span className="text-slate-400">Pilih Semester:</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedSemester(1)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all ${
                      selectedSemester === 1
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50 font-bold'
                        : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                    }`}
                  >
                    Semester 1 (Januari - Juni 2026)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSemester(2)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all ${
                      selectedSemester === 2
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50 font-bold'
                        : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                    }`}
                  >
                    Semester 2 (Juli - Desember 2026)
                  </button>
                </div>
              </div>
            )}

            {periodMode === 'MANUAL' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-400">Dari:</span>
                <input
                  type="date"
                  value={manualStartDate}
                  onChange={(e) => setManualStartDate(e.target.value)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-white font-mono"
                />
                <span className="text-slate-400">Sampai:</span>
                <input
                  type="date"
                  value={manualEndDate}
                  onChange={(e) => setManualEndDate(e.target.value)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-white font-mono"
                />
              </div>
            )}
          </div>

          {/* Active Period Feedback Badge */}
          <div className="px-3 py-1 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-300 font-mono font-bold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{periodLabel} • {filteredRecords.length} Hari Tercatat</span>
          </div>
        </div>
      </div>

      {/* 3 SEGMENT SELECTOR: NUKA BEACH CLUB, MICE, GABUNGAN */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
        <button
          onClick={() => setActiveSegment('GABUNGAN')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
            activeSegment === 'GABUNGAN'
              ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Total Gabungan F&amp;B GMCC</span>
        </button>

        <button
          onClick={() => setActiveSegment('NUKA')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
            activeSegment === 'NUKA'
              ? 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/30'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Utensils className="w-4 h-4" />
          <span>NUKA BEACH CLUB</span>
        </button>

        <button
          onClick={() => setActiveSegment('MICE')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
            activeSegment === 'MICE'
              ? 'bg-indigo-500/10 text-indigo-300 border border-indigo-500/30'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>MICE Banquet &amp; Convention</span>
        </button>
      </div>

      {/* KPI Cards for the active segment and active period */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Revenue Card */}
        <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl space-y-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            {activeSegment === 'GABUNGAN' ? `Total Revenue ${periodMode} (Gabungan)` : activeSegment === 'NUKA' ? `Total Revenue ${periodMode} (NUKA BEACH CLUB)` : `Total Revenue ${periodMode} (MICE Banquet)`}
          </span>
          <div className="text-2xl font-black text-white font-mono">
            {formatRupiah(activeSegment === 'GABUNGAN' ? periodCombRev : activeSegment === 'NUKA' ? periodNukaRev : periodMiceRev)}
          </div>
          <div className="text-[10px] text-slate-500">{periodLabel}</div>
        </div>

        {/* Food Cost Card */}
        <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl space-y-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            {activeSegment === 'GABUNGAN' ? `Total Food Cost ${periodMode} (Dari Receiving)` : activeSegment === 'NUKA' ? `Food Cost ${periodMode} NUKA BEACH CLUB (Receiving)` : `Food Cost ${periodMode} MICE (Receiving)`}
          </span>
          <div className="text-2xl font-black text-amber-300 font-mono">
            {formatRupiah(activeSegment === 'GABUNGAN' ? periodCombCost : activeSegment === 'NUKA' ? periodNukaCost : periodMiceCost)}
          </div>
          <div className="text-[10px] text-emerald-400 font-semibold">Otomatis sinkron dari Goods Receipt Note</div>
        </div>

        {/* Cost % Ratio Card */}
        <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-xl space-y-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            Food Cost Ratio {periodMode} ({activeSegment === 'NUKA' ? 'NUKA BEACH CLUB' : activeSegment})
          </span>
          <div className="flex items-baseline gap-2">
            <span className={`text-3xl font-black font-mono ${
              (activeSegment === 'GABUNGAN' ? periodCombPct : activeSegment === 'NUKA' ? periodNukaPct : periodMicePct) <= 32
                ? 'text-emerald-400'
                : 'text-rose-400'
            }`}>
              {activeSegment === 'GABUNGAN' ? periodCombPct : activeSegment === 'NUKA' ? periodNukaPct : periodMicePct}%
            </span>
            <span className="text-xs text-slate-400">Target: ≤ 32.0%</span>
          </div>
          <div className="text-[10px] text-slate-500">Standar efisiensi biaya bintang lima ITDC</div>
        </div>
      </div>

      {/* Main Table: Showing 3-Way Details */}
      <div className="rounded-2xl bg-slate-900 border border-slate-800 shadow-xl overflow-hidden">
        <div className="p-4 bg-slate-800/60 border-b border-slate-800 flex items-center justify-between">
          <div className="font-bold text-white text-xs flex items-center gap-2">
            <Calendar className="w-4 h-4 text-cyan-400" />
            Tabel Rincian Harian: {periodLabel} (Revenue Manual vs Food Cost Otomatis dari Receiving)
          </div>
          <span className="text-[11px] text-slate-400">
            Klik ikon pensil untuk in-place update omset harian
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-700">
              <tr>
                <th className="px-4 py-3">Tanggal</th>
                {activeSegment === 'NUKA' && (
                  <>
                    <th className="px-4 py-3">Revenue NUKA BEACH CLUB (Manual)</th>
                    <th className="px-4 py-3">Food Cost NUKA BEACH CLUB (Receiving)</th>
                    <th className="px-4 py-3 text-center">Cost % NUKA BEACH CLUB</th>
                  </>
                )}
                {activeSegment === 'MICE' && (
                  <>
                    <th className="px-4 py-3">Revenue MICE (Manual)</th>
                    <th className="px-4 py-3">Food Cost MICE (Receiving)</th>
                    <th className="px-4 py-3 text-center">Cost % MICE</th>
                  </>
                )}
                {activeSegment === 'GABUNGAN' && (
                  <>
                    <th className="px-4 py-3">Revenue NUKA BEACH CLUB</th>
                    <th className="px-4 py-3">Revenue MICE</th>
                    <th className="px-4 py-3">Total Revenue</th>
                    <th className="px-4 py-3">Total Cost (Receiving)</th>
                    <th className="px-4 py-3 text-center">Rasio Gabungan %</th>
                  </>
                )}
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">In-Place Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Calendar className="w-8 h-8 text-slate-600" />
                      <div className="font-semibold text-slate-400">
                        Tidak ada data rekaman pada periode: <span className="text-cyan-400">{periodLabel}</span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Silakan pilih periode lain melalui opsi di atas atau klik tombol &quot;Input Omset Hari Ini&quot;.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredRecords.map((rec) => {
                const isEditing = editingId === rec.id;
                const nukaCost = safeNum(rec.nukaFoodCost);
                const nukaRev = safeNum(rec.nukaRevenue);
                const nukaPct = safePct(nukaCost, nukaRev);

                const miceCost = safeNum(rec.miceFoodCost);
                const miceRev = safeNum(rec.miceRevenue);
                const micePct = safePct(miceCost, miceRev);

                const combCost = safeNum(rec.combinedFoodCost);
                const combRev = safeNum(rec.combinedRevenue);
                const combPct = safePct(combCost, combRev);

                const currentPct = activeSegment === 'NUKA' ? nukaPct : activeSegment === 'MICE' ? micePct : combPct;
                const isSafe = currentPct <= 32;

                return (
                  <tr key={rec.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono font-bold text-white whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{rec.date}</span>
                        {grnDailySummaryMap.has(rec.date) && (
                          <span 
                            className="px-1.5 py-0.5 rounded text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-sans font-semibold tracking-tight"
                            title={`Biaya ditarik dari ${grnDailySummaryMap.get(rec.date)?.grnCount} nota penerimaan barang (GRN)`}
                          >
                            📦 GRN ({grnDailySummaryMap.get(rec.date)?.grnCount})
                          </span>
                        )}
                      </div>
                    </td>

                    {activeSegment === 'NUKA' && (
                      <>
                        <td className="px-4 py-3">
                          {isEditing ? (
                            <input
                              type="text"
                              inputMode="numeric"
                              value={editNukaRevenue}
                              onChange={(e) => setEditNukaRevenue(sanitizeRevenueInput(e.target.value))}
                              placeholder="0"
                              className="w-32 px-2 py-1 rounded bg-slate-950 border border-cyan-500 font-mono text-cyan-300 placeholder-slate-500"
                            />
                          ) : (
                            <span className="font-mono">{formatRupiah(rec.nukaRevenue)}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-amber-300 font-semibold">
                          {formatRupiah(rec.nukaFoodCost)}
                        </td>
                        <td className="px-4 py-3 text-center font-mono font-black text-sm">
                          <span className={isSafe ? 'text-emerald-400' : 'text-rose-400'}>{nukaPct}%</span>
                        </td>
                      </>
                    )}

                    {activeSegment === 'MICE' && (
                      <>
                        <td className="px-4 py-3">
                          {isEditing ? (
                            <input
                              type="text"
                              inputMode="numeric"
                              value={editMiceRevenue}
                              onChange={(e) => setEditMiceRevenue(sanitizeRevenueInput(e.target.value))}
                              placeholder="0"
                              className="w-32 px-2 py-1 rounded bg-slate-950 border border-indigo-500 font-mono text-indigo-300 placeholder-slate-500"
                            />
                          ) : (
                            <span className="font-mono">{formatRupiah(rec.miceRevenue)}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-amber-300 font-semibold">
                          {formatRupiah(rec.miceFoodCost)}
                        </td>
                        <td className="px-4 py-3 text-center font-mono font-black text-sm">
                          <span className={isSafe ? 'text-emerald-400' : 'text-rose-400'}>{micePct}%</span>
                        </td>
                      </>
                    )}

                    {activeSegment === 'GABUNGAN' && (
                      <>
                        <td className="px-4 py-3">
                          {isEditing ? (
                            <input
                              type="text"
                              inputMode="numeric"
                              value={editNukaRevenue}
                              onChange={(e) => setEditNukaRevenue(sanitizeRevenueInput(e.target.value))}
                              placeholder="0"
                              className="w-28 px-2 py-1 rounded bg-slate-950 border border-cyan-500 font-mono text-cyan-300 placeholder-slate-500"
                            />
                          ) : (
                            <span className="font-mono">{formatRupiah(rec.nukaRevenue)}</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {isEditing ? (
                            <input
                              type="text"
                              inputMode="numeric"
                              value={editMiceRevenue}
                              onChange={(e) => setEditMiceRevenue(sanitizeRevenueInput(e.target.value))}
                              placeholder="0"
                              className="w-28 px-2 py-1 rounded bg-slate-950 border border-indigo-500 font-mono text-indigo-300 placeholder-slate-500"
                            />
                          ) : (
                            <span className="font-mono">{formatRupiah(rec.miceRevenue)}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono font-bold text-white">
                          {isEditing ? formatRupiah(safeNum(editNukaRevenue) + safeNum(editMiceRevenue)) : formatRupiah(rec.combinedRevenue)}
                        </td>
                        <td className="px-4 py-3 font-mono text-amber-300 font-semibold">
                          {formatRupiah(rec.combinedFoodCost)}
                        </td>
                        <td className="px-4 py-3 text-center font-mono font-black text-sm">
                          <span className={isSafe ? 'text-emerald-400' : 'text-rose-400'}>{combPct}%</span>
                        </td>
                      </>
                    )}

                    <td className="px-4 py-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        isSafe ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'
                      }`}>
                        {isSafe ? 'Ideal (≤32%)' : 'Over Target'}
                      </span>
                    </td>

                    <td className="px-4 py-3 text-right">
                      {isEditing ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => saveEdit(rec)}
                            className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] flex items-center gap-1"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>Simpan</span>
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white"
                          >
                            ✕
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => startEdit(rec)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-400 hover:text-white"
                            title="Ubah Omset"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {isGm && onDeleteRecord && records.some(r => r.id === rec.id) && (
                            confirmDeleteId === rec.id ? (
                              <div className="flex items-center gap-1 bg-rose-950/70 border border-rose-500/50 rounded-lg px-2 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteRecord(rec.id);
                                    setConfirmDeleteId(null);
                                    setFlashBanner({
                                      type: 'info',
                                      text: `Catatan Daily Food Flash tanggal ${rec.date} berhasil dihapus.`
                                    });
                                  }}
                                  className="text-[10px] font-bold text-white bg-rose-600 hover:bg-rose-500 px-1.5 py-0.5 rounded"
                                >
                                  Ya, Hapus
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-[10px] font-semibold text-slate-300 hover:text-white px-1 py-0.5"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(rec.id)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/70 text-slate-400 hover:text-rose-300 border border-slate-700"
                                title="Hapus Catatan Daily Food Flash (Khusus GM)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manual Revenue Input Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 text-slate-100 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden p-6 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Utensils className="w-5 h-5 text-emerald-400" />
                Input Omset Harian F&B GMCC
              </h2>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Tanggal *</label>
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-emerald-500"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-slate-300">Omset Manual NUKA BEACH CLUB (IDR)</label>
                  <span className="font-mono text-[11px] text-cyan-400 font-bold">
                    {formatRupiah(safeNum(manualNukaRevenue))}
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  value={manualNukaRevenue}
                  onChange={(e) => setManualNukaRevenue(sanitizeRevenueInput(e.target.value))}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-slate-300">Omset Manual Banquet &amp; Event MICE (IDR)</label>
                  <span className="font-mono text-[11px] text-indigo-400 font-bold">
                    {formatRupiah(safeNum(manualMiceRevenue))}
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  value={manualMiceRevenue}
                  onChange={(e) => setManualMiceRevenue(sanitizeRevenueInput(e.target.value))}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-800/60 text-slate-300 space-y-1">
                <div className="font-bold text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Food Cost Otomatis dari Goods Receiving:
                </div>
                <div className="text-[11px] text-slate-400">
                  Sistem otomatis menghitung pengeluaran bahan dari faktur nota receiving tanggal tersebut.
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">Catatan Event Hari Ini</label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Contoh: Dinner delegasi konvensi 300 pax"
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold shadow-lg shadow-emerald-700/20"
                >
                  Simpan Laporan Food Flash
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
