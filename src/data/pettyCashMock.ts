import { ExpenseReceiptProof, PettyCashSettlementPeriod } from '../types/procurement';
import { SAMPLE_SIGNATURES } from './procurementMock';

const escapeSvgXml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

// Realistic SVG generator for physical receipts/nota/struk/transfer proofs
export const generateReceiptSvg = (
  vendor: string,
  notaNo: string,
  date: string,
  total: number,
  itemsStr: string,
  stampColor = '#dc2626'
) => {
  const safeTotal = typeof total === 'number' && !isNaN(total) ? total : 0;
  const formattedTotal = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(safeTotal);

  const safeVendor = escapeSvgXml((vendor || 'Vendor Mitra GMCC').slice(0, 42));
  const safeVendorStamp = escapeSvgXml((vendor || 'GMCC VENDOR').slice(0, 22));
  const safeNotaNo = escapeSvgXml((notaNo || '-').slice(0, 32));
  const safeDate = escapeSvgXml(String(date || '-').replace(/,/g, '').trim().slice(0, 20));
  const safeItems = escapeSvgXml((itemsStr || 'Pengadaan operasional GMCC').slice(0, 56));
  const safeStampColor = /^#[0-9a-fA-F]{3,8}$/.test(stampColor) ? stampColor : '#dc2626';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="320" viewBox="0 0 440 320">
    <rect width="440" height="320" rx="10" fill="#fffbeb" stroke="#d97706" stroke-width="2"/>
    <text x="20" y="32" font-family="monospace" font-size="16" font-weight="bold" fill="#1e293b">${safeVendor}</text>
    <text x="20" y="50" font-family="monospace" font-size="10" fill="#64748b">Kawasan Labuan Bajo - Kab. Manggarai Barat, NTT</text>
    <line x1="20" y1="58" x2="420" y2="58" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="4,4"/>
    <text x="20" y="76" font-family="monospace" font-size="11" fill="#334155">No. Nota : <tspan font-weight="bold">${safeNotaNo}</tspan></text>
    <text x="420" y="76" text-anchor="end" font-family="monospace" font-size="11" fill="#334155">Tgl: ${safeDate}</text>
    <text x="20" y="94" font-family="monospace" font-size="11" fill="#334155">Kepada   : GOLO MORI CONVENTION CENTER</text>
    <line x1="20" y1="102" x2="420" y2="102" stroke="#cbd5e1" stroke-width="1.5"/>
    <text x="20" y="125" font-family="monospace" font-size="12" font-weight="bold" fill="#0f172a">Deskripsi Pembelian / Rincian:</text>
    <text x="20" y="148" font-family="monospace" font-size="11" fill="#334155">- ${safeItems}</text>
    <text x="20" y="168" font-family="monospace" font-size="10" fill="#64748b">Kondisi fisik barang telah diperiksa &amp; diterima di Receiving GMCC</text>
    <line x1="20" y1="195" x2="420" y2="195" stroke="#94a3b8" stroke-width="1.5"/>
    <text x="20" y="225" font-family="monospace" font-size="14" font-weight="bold" fill="#0f172a">TOTAL PEMBAYARAN:</text>
    <text x="420" y="225" text-anchor="end" font-family="monospace" font-size="16" font-weight="bold" fill="#0369a1">${escapeSvgXml(formattedTotal)}</text>
    <g transform="translate(270, 235) rotate(-8)">
      <rect width="130" height="46" rx="4" fill="none" stroke="${safeStampColor}" stroke-width="2.5" stroke-dasharray="2,2"/>
      <text x="65" y="22" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="${safeStampColor}">LUNAS</text>
      <text x="65" y="38" text-anchor="middle" font-family="sans-serif" font-size="8" font-weight="bold" fill="${safeStampColor}">${safeVendorStamp}</text>
    </g>
    <text x="20" y="280" font-family="monospace" font-size="9" fill="#475569">Penerima: Fransiscus Doni (Receiving &amp; Warehouse GMCC)</text>
    <text x="20" y="295" font-family="monospace" font-size="8" fill="#94a3b8">Dokumen Asli Diarsip di Finance Dept - Disahkan Lalu Agus Setiabudi</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

// Transaksi kas kecil operasional resmi GMCC.
// Data contoh dummy BPP yang tidak relevan telah dihapus sesuai permintaan.
// Transaksi baru dapat dicatat langsung oleh Finance atau ditarik otomatis dari Penerimaan Barang (GRN/PO).
export const INITIAL_PETTY_CASH_ITEMS: ExpenseReceiptProof[] = [];

// Calculate exact sum
export const TOTAL_PETTY_CASH_DEBIT = INITIAL_PETTY_CASH_ITEMS.reduce((sum, item) => sum + item.debit, 0);
export const TOTAL_PETTY_CASH_KREDIT = INITIAL_PETTY_CASH_ITEMS.reduce((sum, item) => sum + item.kredit, 0);

export const INITIAL_PETTY_CASH_PERIOD: PettyCashSettlementPeriod = {
  id: 'period-current',
  periodName: 'PERIODE OPERASIONAL GMCC',
  startDate: '',
  endDate: '',
  title: 'GOLO MORI CONVENTION CENTER - PETTY CASH SETTLEMENT',
  currency: 'IDR',
  items: INITIAL_PETTY_CASH_ITEMS,
  totalDebit: 0,
  totalKredit: 0,
  status: 'DRAFT',
  maxLimit: 50000000,
  itdcInvoiceNumber: '',
  preparedBy: {
    name: 'Agus Setiabudi',
    title: 'Finance Dept Head',
    date: '',
    signatureUrl: SAMPLE_SIGNATURES.AGUS_ACCOUNTING
  },
  approvedBy: {
    name: 'Ari Soplanit',
    title: 'General Manager',
    date: '',
    signatureUrl: SAMPLE_SIGNATURES.ARI_GM
  },
  notes: 'Rekapitulasi pengeluaran kas kecil operasional resmi GOLO MORI CONVENTION CENTER (GMCC). Pengesahan otorisasi resmi Purchasing, Finance Dept Head & General Manager dengan tanda tangan digital resmi.'
};

export const createFreshEmptyPettyCashPeriod = (): PettyCashSettlementPeriod => ({
  ...INITIAL_PETTY_CASH_PERIOD,
  items: [],
  totalDebit: 0,
  totalKredit: 0,
  startDate: '',
  endDate: '',
  itdcInvoiceNumber: '',
  status: 'DRAFT',
  createdBy: undefined,
  preparedBy: { ...INITIAL_PETTY_CASH_PERIOD.preparedBy, date: '' },
  approvedBy: { ...INITIAL_PETTY_CASH_PERIOD.approvedBy, date: '' },
  updatedAt: new Date().toISOString()
});
