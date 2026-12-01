import type React from 'react';
import { GoodsReceipt, toSafeNumber } from '../types/procurement';

export const INVALID_NUMERIC_MESSAGE =
  'Input tidak valid: kolom angka hanya menerima angka (0-9) dan tidak menerima huruf atau simbol.';

export const INVALID_DECIMAL_NUMERIC_MESSAGE =
  'Input tidak valid: kolom Qty hanya menerima angka dan tanda desimal koma/titik (contoh: 0,5 atau 1,5) dan tidak menerima huruf atau simbol.';

export interface NumericSanitizeResult {
  valid: boolean;
  value: number;
  cleaned: string;
  hadInvalidChars: boolean;
}

/**
 * Formats a numeric Qty for Indonesian-friendly display in inputs (e.g., 0.5 -> "0,5", 1.5 -> "1,5", 10 -> "10").
 */
export const formatDecimalInputValue = (val?: number | string | null): string => {
  const num = toSafeNumber(val);
  if (!Number.isFinite(num)) return '0';
  return String(num).replace('.', ',');
};

/**
 * Checks whether a raw string strictly represents a non-negative numeric input
 * (empty string allowed transiently while editing; supports comma "," and dot "." when allowDecimal=true).
 */
export const isStrictNumericText = (raw: string, allowDecimal = false): boolean => {
  if (raw === '') return true;
  return allowDecimal ? /^(?:\d+(?:[.,]\d*)?|[.,]\d*)$/.test(raw) : /^\d+$/.test(raw);
};

/**
 * Sanitizes raw text for a numeric field, strictly rejecting letters and symbols.
 * Supports Indonesian decimal separator "," as well as "." when `allowDecimal = true`.
 * Flags `hadInvalidChars = true` whenever non-numeric characters were detected.
 */
export const sanitizeStrictNumericInput = (
  raw: string,
  allowDecimal = false
): NumericSanitizeResult => {
  const str = String(raw ?? '');
  if (str === '') {
    return { valid: true, value: 0, cleaned: '', hadInvalidChars: false };
  }

  const valid = isStrictNumericText(str, allowDecimal);
  if (valid) {
    const normalized = allowDecimal ? str.replace(',', '.') : str;
    const parsed = normalized === '' || normalized === '.' ? 0 : Number(normalized);
    return {
      valid: Number.isFinite(parsed) && parsed >= 0,
      value: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
      cleaned: str,
      hadInvalidChars: false
    };
  }

  let cleaned = allowDecimal ? str.replace(/[^0-9.,]/g, '') : str.replace(/[^0-9]/g, '');
  if (allowDecimal) {
    const firstSepIdx = cleaned.search(/[.,]/);
    if (firstSepIdx !== -1) {
      cleaned =
        cleaned.slice(0, firstSepIdx + 1) +
        cleaned.slice(firstSepIdx + 1).replace(/[.,]/g, '');
    }
  }

  const normalized = allowDecimal ? cleaned.replace(',', '.') : cleaned;
  const parsed = normalized === '' || normalized === '.' ? 0 : Number(normalized);
  return {
    valid: false,
    value: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
    cleaned,
    hadInvalidChars: true
  };
};

const NAVIGATION_KEYS = new Set([
  'Backspace',
  'Delete',
  'Tab',
  'Enter',
  'Escape',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End'
]);

/**
 * Blocks any non-numeric keystroke (letters, e/E, +, -, symbols) at keydown.
 * Allows both "," and "." as a single decimal separator when `allowDecimal = true`.
 */
export const handleStrictNumericKeyDown = (
  e: React.KeyboardEvent<HTMLInputElement>,
  options?: { allowDecimal?: boolean; onInvalidInput?: (message: string) => void }
): void => {
  const allowDecimal = Boolean(options?.allowDecimal);

  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (NAVIGATION_KEYS.has(e.key)) return;

  if (/^[0-9]$/.test(e.key)) return;

  if (allowDecimal && (e.key === '.' || e.key === ',')) {
    const input = e.currentTarget;
    const currentValue = input.value || '';
    const start = input.selectionStart ?? currentValue.length;
    const end = input.selectionEnd ?? currentValue.length;
    const remainingValue = currentValue.slice(0, start) + currentValue.slice(end);
    if (!remainingValue.includes('.') && !remainingValue.includes(',')) return;
  }

  e.preventDefault();
  options?.onInvalidInput?.(allowDecimal ? INVALID_DECIMAL_NUMERIC_MESSAGE : INVALID_NUMERIC_MESSAGE);
};

/**
 * Blocks pasting text containing letters or invalid symbols into numeric inputs.
 */
export const handleStrictNumericPaste = (
  e: React.ClipboardEvent<HTMLInputElement>,
  options?: { allowDecimal?: boolean; onInvalidInput?: (message: string) => void }
): void => {
  const allowDecimal = Boolean(options?.allowDecimal);
  const pasted = (e.clipboardData?.getData('text') || '').trim();
  if (!pasted) return;

  if (!isStrictNumericText(pasted, allowDecimal)) {
    e.preventDefault();
    options?.onInvalidInput?.(
      `Tempel (paste) ditolak: "${pasted.slice(0, 24)}" mengandung huruf/karakter bukan angka.`
    );
  }
};

/**
 * Single-source-of-truth business rule: determines whether a GRN belongs to the
 * Petty Cash Settlement flow (cash/reimbursement) vs AP Aging (AP Tempo/Credit).
 */
export const isPettyCashEligibleGrn = (grn: GoodsReceipt): boolean => {
  const audited = toSafeNumber(grn.totalInvoiceAudited) || toSafeNumber(grn.receiptProofAmount);
  if (audited <= 0) return false;
  if (grn.paymentMethod === 'AP_INVOICE') return false;
  if (grn.paymentStatus === 'UNPAID_AP') return false;
  return true;
};
