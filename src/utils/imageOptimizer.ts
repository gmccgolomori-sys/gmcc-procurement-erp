/**
 * High-clarity receipt & transfer proof image optimization and legacy SVG repair utility.
 * Resizes oversized camera photos cleanly to optimal readable pixel dimensions while
 * preserving crisp text sharpness and keeping storage size compact for localStorage & Firestore.
 */

export interface OptimizeImageOptions {
  /** Max longest-edge pixel dimension (default: 1400px for sharp readable receipt text) */
  maxDimension?: number;
  /** Target max base64 string length in bytes (default: 185KB so multi-receipt periods stay <1MB) */
  targetMaxBytes?: number;
  /** Initial JPEG quality (default: 0.88 for crisp legibility) */
  initialQuality?: number;
  /** Minimum fallback JPEG quality if photo is extremely detailed (default: 0.68) */
  minQuality?: number;
}

const DEFAULT_OPTIONS: Required<OptimizeImageOptions> = {
  maxDimension: 1400,
  targetMaxBytes: 185_000,
  initialQuality: 0.88,
  minQuality: 0.68
};

/**
 * Estimates UTF-8 byte length of any JSON-serializable object.
 */
export function estimateJsonByteSize(value: unknown): number {
  try {
    const str = JSON.stringify(value);
    if (!str) return 0;
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str).length;
    }
    return str.length * 2;
  } catch {
    return 0;
  }
}

/**
 * Reads a File into a raw Data URL.
 */
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Loads an image Data URL into an HTMLImageElement.
 */
function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat pratinjau gambar.'));
    img.src = src;
  });
}

/**
 * Optimizes an uploaded receipt / transfer image File into a crisp, compact Data URL.
 * - PDFs are returned directly as Data URLs without modification.
 * - Images are never upscaled (small sharp images keep their native pixels).
 * - Uses high-quality canvas resampling (`imageSmoothingQuality = 'high'`) + white backdrop
 *   for transparent PNGs so text on receipts stays razor-sharp and legible.
 * - Adaptively tunes JPEG quality (0.88 -> 0.82 -> 0.76 -> 0.68) only if output exceeds targetMaxBytes.
 */
export async function optimizeReceiptImage(
  file: File,
  options?: OptimizeImageOptions
): Promise<string> {
  const rawDataUrl = await readFileAsDataUrl(file);

  // Keep PDFs and SVGs untouched
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    return rawDataUrl;
  }

  // Non-browser environment guard
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return rawDataUrl;
  }

  const opts = { ...DEFAULT_OPTIONS, ...options };

  try {
    const img = await loadImageElement(rawDataUrl);
    const origW = img.naturalWidth || img.width || 1;
    const origH = img.naturalHeight || img.height || 1;

    // If image is already compact and within maxDimension, keep as-is unless huge PNG
    const withinDim = origW <= opts.maxDimension && origH <= opts.maxDimension;
    if (withinDim && rawDataUrl.length <= opts.targetMaxBytes) {
      return rawDataUrl;
    }

    // Calculate aspect-preserving target dimensions (never upscale)
    let targetW = origW;
    let targetH = origH;
    const longest = Math.max(origW, origH);
    if (longest > opts.maxDimension) {
      const ratio = opts.maxDimension / longest;
      targetW = Math.max(1, Math.round(origW * ratio));
      targetH = Math.max(1, Math.round(origH * ratio));
    }

    const renderAtSize = (w: number, h: number, quality: number): string => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return rawDataUrl;

      // Crisp white background so transparent PNG receipts stay legible
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);

      return canvas.toDataURL('image/jpeg', quality);
    };

    // Start with high quality for sharp text; only step down if still over target size
    let quality = opts.initialQuality;
    let output = renderAtSize(targetW, targetH, quality);

    while (output.length > opts.targetMaxBytes && quality > opts.minQuality) {
      quality = Number(Math.max(opts.minQuality, quality - 0.06).toFixed(2));
      output = renderAtSize(targetW, targetH, quality);
    }

    // Final gentle dimension step (e.g., 1400 -> 1150) only if still very heavy
    if (output.length > opts.targetMaxBytes * 1.25 && Math.max(targetW, targetH) > 1050) {
      const ratio2 = 1050 / Math.max(targetW, targetH);
      output = renderAtSize(
        Math.max(1, Math.round(targetW * ratio2)),
        Math.max(1, Math.round(targetH * ratio2)),
        Math.max(opts.minQuality, 0.74)
      );
    }

    // Keep whichever is smaller (never bloat an already tiny image)
    return output.length < rawDataUrl.length ? output : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

/**
 * Optimizes an existing Data URL string (e.g., for compacting previously saved oversized photos).
 */
export async function optimizeReceiptDataUrl(
  rawDataUrl: string,
  options?: OptimizeImageOptions
): Promise<string> {
  if (!rawDataUrl || !rawDataUrl.startsWith('data:image/') || rawDataUrl.startsWith('data:image/svg+xml')) {
    return rawDataUrl;
  }
  const opts = { ...DEFAULT_OPTIONS, ...options };
  if (rawDataUrl.length <= opts.targetMaxBytes) return rawDataUrl;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return rawDataUrl;

  try {
    const img = await loadImageElement(rawDataUrl);
    const origW = img.naturalWidth || img.width || 1;
    const origH = img.naturalHeight || img.height || 1;
    const longest = Math.max(origW, origH);
    const ratio = longest > opts.maxDimension ? opts.maxDimension / longest : 1;
    const targetW = Math.max(1, Math.round(origW * ratio));
    const targetH = Math.max(1, Math.round(origH * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let quality = opts.initialQuality;
    let output = canvas.toDataURL('image/jpeg', quality);
    while (output.length > opts.targetMaxBytes && quality > opts.minQuality) {
      quality = Number(Math.max(opts.minQuality, quality - 0.06).toFixed(2));
      output = canvas.toDataURL('image/jpeg', quality);
    }
    return output.length < rawDataUrl.length ? output : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

/**
 * Repairs legacy broken `data:image/svg+xml;utf8,...` strings saved before URI-encoding fix.
 * Previously, `generateReceiptSvg` injected raw `#dc2626` (hash) and unescaped `&` into `data:image/svg+xml;utf8,...`,
 * causing browsers to truncate the data URL at `#` and render a broken <img> icon.
 */
export function repairSvgDataUrl(rawSrc?: string): string {
  if (!rawSrc || typeof rawSrc !== 'string') return '';
  const trimmed = rawSrc.trim();
  if (!trimmed) return '';

  // Only inspect unencoded utf8 SVG data URLs
  if (/^data:image\/svg\+xml;utf8,/i.test(trimmed)) {
    const payload = trimmed.slice(trimmed.indexOf(',') + 1);
    // If it already contains raw '<svg' (not percent-encoded) OR raw '#'
    if (payload.includes('<svg') || payload.includes('#') || payload.includes('\n')) {
      // Decode any existing %23 hex entities first so we normalize cleanly
      let xml = payload;
      try {
        if (xml.includes('%23') || xml.includes('%3C')) {
          xml = decodeURIComponent(xml);
        }
      } catch {
        // Fallback: manually unescape common %23 before re-encoding
        xml = xml.replace(/%23/gi, '#');
      }

      // Escape bare ampersands that aren't already valid XML entities
      xml = xml.replace(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/g, '&amp;');
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
    }
  }

  return trimmed;
}

/**
 * Resolves any receipt image src into a guaranteed renderable Data URL / URL.
 * Repairs legacy broken SVG URLs automatically, and invokes fallbackBuilder if missing/invalid.
 */
export function resolveReceiptImageSrc(
  rawSrc: string | undefined,
  fallbackBuilder?: () => string
): string {
  const repaired = repairSvgDataUrl(rawSrc);
  if (repaired) {
    const looksValid =
      repaired.startsWith('data:image/') ||
      repaired.startsWith('http://') ||
      repaired.startsWith('https://') ||
      repaired.startsWith('blob:') ||
      repaired.startsWith('/');
    if (looksValid) {
      return repaired;
    }
  }
  return fallbackBuilder ? repairSvgDataUrl(fallbackBuilder()) : '';
}

/**
 * Strips redundant duplicate image copies inside receipt items so Petty Cash / Billing payloads
 * stay compact and never exceed localStorage (5MB) or Firestore (1MB) limits.
 * Preserves full sharp primary `proofImageUrl` and any DISTINCT additional photos.
 */
export function deduplicateReceiptProofCopies<
  T extends {
    proofImageUrl?: string;
    proofImages?: string[];
    receiptProofItems?: Array<{
      id: string;
      orderIndex: number;
      proofNumber: string;
      imageUrl: string;
      caption?: string;
      amount?: number;
      uploadedAt?: string;
    }>;
  }
>(items: T[]): T[] {
  if (!Array.isArray(items)) return [];
  return items.map(item => {
    const primary = repairSvgDataUrl(item.proofImageUrl);
    const next: T = { ...item };
    if (primary) {
      next.proofImageUrl = primary;
    }

    // Keep proofImages ONLY if it contains >1 distinct images
    if (Array.isArray(item.proofImages) && item.proofImages.length > 0) {
      const uniqueImgs = Array.from(
        new Set(item.proofImages.map(s => repairSvgDataUrl(s)).filter(Boolean))
      );
      if (uniqueImgs.length > 1) {
        next.proofImages = uniqueImgs;
      } else {
        delete next.proofImages;
      }
    }

    // Keep receiptProofItems ONLY if >1 photos or distinct image from primary
    if (Array.isArray(item.receiptProofItems) && item.receiptProofItems.length > 0) {
      if (
        item.receiptProofItems.length === 1 &&
        repairSvgDataUrl(item.receiptProofItems[0].imageUrl) === primary
      ) {
        delete next.receiptProofItems;
      } else {
        next.receiptProofItems = item.receiptProofItems.map(p => ({
          ...p,
          imageUrl: repairSvgDataUrl(p.imageUrl)
        }));
      }
    }

    return next;
  });
}

/**
 * Clean date string helper that strips stray trailing commas (e.g., "30/11/2026," -> "30/11/2026"
 * or "2026,-11-30" -> "2026-11-30") produced by locale strings like toLocaleString('id-ID').
 */
export function sanitizeDateString(raw?: string): string {
  if (!raw) return '';
  return String(raw).replace(/,/g, '').trim();
}
