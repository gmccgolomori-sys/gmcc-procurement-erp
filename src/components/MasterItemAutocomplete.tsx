import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { MasterItem, getItemLinkedCoas } from '../types/procurement';
import { Search, CheckCircle2, AlertCircle, X, ChevronDown } from 'lucide-react';

interface MasterItemAutocompleteProps {
  items: MasterItem[];
  selectedItemId: string;
  selectedItemName: string;
  coaLabel?: string;
  onSelectItem: (item: MasterItem) => void;
  onClearSelection: () => void;
  placeholder?: string;
  disabled?: boolean;
}

const formatRupiahShort = (val?: number) => {
  const num = Number(val) || 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(num);
};

export const MasterItemAutocomplete: React.FC<MasterItemAutocompleteProps> = ({
  items,
  selectedItemId,
  selectedItemName,
  coaLabel,
  onSelectItem,
  onClearSelection,
  placeholder = 'Ketik nama barang (misal: te -> telur)...',
  disabled = false
}) => {
  const [query, setQuery] = useState<string>(selectedItemName || '');
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const selectedMasterItem = useMemo(
    () => items.find(it => it.id === selectedItemId) || null,
    [items, selectedItemId]
  );

  // Sync displayed text whenever parent updates selected item (e.g., COA changed or item picked)
  useEffect(() => {
    if (selectedItemId && selectedItemName) {
      setQuery(selectedItemName);
    } else if (!selectedItemId && !isOpen) {
      // Keep user's unmatched query visible if they typed something invalid so they can see & fix it;
      // clear only when parent explicitly cleared an empty line
      if (!hasInteracted) {
        setQuery('');
      }
    }
  }, [selectedItemId, selectedItemName, isOpen, hasInteracted]);

  // Smart prefix-first + alphabetical A-Z filtering so typing "t" or "te" immediately surfaces matching items in A-Z order
  const filteredItems = useMemo(() => {
    const compareAlpha = (a: MasterItem, b: MasterItem) =>
      (a.name || '').localeCompare(b.name || '', 'id', { sensitivity: 'base' });

    const q = query.trim().toLowerCase();
    // If empty or matches already-selected item exactly, show full catalog sorted A-Z
    if (!q || (selectedMasterItem && q === selectedMasterItem.name.trim().toLowerCase())) {
      return [...items].sort(compareAlpha);
    }

    const scored: Array<{ item: MasterItem; rank: number }> = [];
    for (const item of items) {
      const nameLower = (item.name || '').toLowerCase();
      const skuLower = (item.sku || '').toLowerCase();
      const specLower = (item.specification || '').toLowerCase();
      const catLower = (item.category || '').toLowerCase();

      if (nameLower === q) {
        scored.push({ item, rank: 0 });
      } else if (nameLower.startsWith(q)) {
        scored.push({ item, rank: 1 });
      } else if (nameLower.split(/\s+/).some(word => word.startsWith(q))) {
        scored.push({ item, rank: 2 });
      } else if (nameLower.includes(q)) {
        scored.push({ item, rank: 3 });
      } else if (skuLower.includes(q)) {
        scored.push({ item, rank: 4 });
      } else if (specLower.includes(q) || catLower.includes(q)) {
        scored.push({ item, rank: 5 });
      }
    }

    scored.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return compareAlpha(a.item, b.item);
    });

    return scored.map(s => s.item);
  }, [items, query, selectedMasterItem]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [filteredItems.length, query]);

  const updateDropdownPosition = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const desiredWidth = Math.max(rect.width, 320);
    const maxDropdownHeight = 280;
    const spaceBelow = viewportHeight - rect.bottom - 12;
    const openUpward = spaceBelow < 180 && rect.top > spaceBelow;

    let left = rect.left;
    if (left + desiredWidth > viewportWidth - 12) {
      left = Math.max(12, viewportWidth - desiredWidth - 12);
    }

    setDropdownStyle({
      position: 'fixed',
      left,
      width: Math.min(desiredWidth, viewportWidth - 24),
      zIndex: 9999,
      ...(openUpward
        ? { bottom: viewportHeight - rect.top + 4, maxHeight: Math.min(maxDropdownHeight, rect.top - 16) }
        : { top: rect.bottom + 4, maxHeight: Math.min(maxDropdownHeight, Math.max(140, spaceBelow)) })
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updateDropdownPosition();
    const handleScrollOrResize = () => updateDropdownPosition();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen, updateDropdownPosition]);

  // Close when clicking outside both container & portal dropdown
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen]);

  const handlePickItem = (item: MasterItem) => {
    setQuery(item.name);
    setHasInteracted(false);
    setIsOpen(false);
    onSelectItem(item);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = e.target.value;
    setQuery(nextVal);
    setHasInteracted(true);
    setIsOpen(true);
    // Typing is strictly for searching Master Data — clear active itemId until user picks a valid Master item
    if (selectedItemId) {
      onClearSelection();
    }
  };

  const handleClearClick = () => {
    setQuery('');
    setHasInteracted(true);
    onClearSelection();
    setIsOpen(true);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      setHighlightedIndex(prev => (filteredItems.length > 0 ? (prev + 1) % filteredItems.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      setHighlightedIndex(prev =>
        filteredItems.length > 0 ? (prev - 1 + filteredItems.length) % filteredItems.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isOpen && filteredItems.length > 0) {
        const chosen = filteredItems[Math.min(highlightedIndex, filteredItems.length - 1)];
        if (chosen) {
          handlePickItem(chosen);
        }
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const isInvalidUnmatched = !selectedMasterItem && query.trim().length > 0;
  const isCatalogEmpty = items.length === 0;

  const renderHighlightedName = (name: string) => {
    const q = query.trim();
    if (!q || (selectedMasterItem && q.toLowerCase() === selectedMasterItem.name.toLowerCase())) {
      return name;
    }
    const idx = name.toLowerCase().indexOf(q.toLowerCase());
    if (idx === -1) return name;
    return (
      <>
        {name.slice(0, idx)}
        <span className="bg-cyan-500/30 text-cyan-200 rounded px-0.5 font-extrabold">
          {name.slice(idx, idx + q.length)}
        </span>
        {name.slice(idx + q.length)}
      </>
    );
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search
          className={`w-3.5 h-3.5 absolute left-2.5 pointer-events-none ${
            selectedMasterItem
              ? 'text-emerald-400'
              : isInvalidUnmatched
                ? 'text-rose-400'
                : 'text-slate-400'
          }`}
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          disabled={disabled || isCatalogEmpty}
          onChange={handleInputChange}
          onFocus={() => {
            if (!disabled && !isCatalogEmpty) {
              setIsOpen(true);
              updateDropdownPosition();
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            isCatalogEmpty
              ? `Belum ada item di COA ${coaLabel || ''}`
              : placeholder
          }
          autoComplete="off"
          className={`w-full pl-8 pr-12 py-1.5 rounded-lg bg-slate-800 border text-xs font-medium focus:outline-none transition-colors ${
            isCatalogEmpty
              ? 'border-slate-700 text-slate-500 cursor-not-allowed'
              : isInvalidUnmatched
                ? 'border-rose-500 text-rose-200 placeholder-rose-400/60 focus:border-rose-400'
                : selectedMasterItem
                  ? 'border-emerald-500/50 text-white focus:border-cyan-400'
                  : 'border-slate-700 text-white placeholder-slate-500 focus:border-cyan-500'
          }`}
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {query && !disabled && !isCatalogEmpty && (
            <button
              type="button"
              onClick={handleClearClick}
              title="Hapus & cari barang lain"
              className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-700 transition-colors"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          {selectedMasterItem ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <button
              type="button"
              tabIndex={-1}
              disabled={disabled || isCatalogEmpty}
              onClick={() => {
                if (!disabled && !isCatalogEmpty) {
                  setIsOpen(prev => !prev);
                  inputRef.current?.focus();
                }
              }}
              className="p-0.5 text-slate-400 hover:text-slate-200"
            >
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {isInvalidUnmatched && !isOpen && (
        <div className="mt-1 flex items-center gap-1 text-[10px] text-rose-400 font-semibold leading-tight">
          <AlertCircle className="w-3 h-3 shrink-0" />
          <span>Barang tidak ditemukan — pilih dari daftar Master Data</span>
        </div>
      )}

      {isOpen &&
        !disabled &&
        createPortal(
          <div
            ref={dropdownRef}
            style={dropdownStyle}
            className="rounded-xl bg-slate-900 border border-cyan-500/40 shadow-2xl shadow-slate-950/90 overflow-hidden flex flex-col"
          >
            <div className="px-3 py-1.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between text-[10px]">
              <span className="font-bold text-cyan-300 uppercase tracking-wider">
                Katalog Master Data (Urut A–Z) {coaLabel ? `• ${coaLabel}` : ''}
              </span>
              <span className="text-slate-400 font-mono">
                {filteredItems.length} cocok
              </span>
            </div>

            {filteredItems.length === 0 ? (
              <div className="p-4 text-center space-y-1.5">
                <div className="w-8 h-8 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div className="text-xs font-bold text-rose-300">
                  Barang &ldquo;{query.trim()}&rdquo; tidak ditemukan di Master Data
                </div>
                <p className="text-[10.5px] text-slate-400 leading-relaxed">
                  Input barang manual tidak diizinkan. Ketik nama barang yang terdaftar di Master Data{coaLabel ? ` (COA ${coaLabel})` : ''} lalu klik dari daftar.
                </p>
              </div>
            ) : (
              <div className="overflow-y-auto divide-y divide-slate-800/80">
                {filteredItems.map((it, idx) => {
                  const isHighlighted = idx === highlightedIndex;
                  const isSelected = it.id === selectedItemId;
                  const linkedCoas = getItemLinkedCoas(it);
                  const masterPrice = it.lastPurchasePrice || it.lastPrice || 0;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handlePickItem(it);
                      }}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      className={`w-full text-left px-3 py-2 transition-colors flex flex-col gap-0.5 ${
                        isHighlighted
                          ? 'bg-cyan-500/20 text-white'
                          : isSelected
                            ? 'bg-emerald-500/10 text-emerald-100'
                            : 'hover:bg-slate-800/80 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs truncate">
                          {renderHighlightedName(it.name)}
                        </span>
                        <span className="text-[10.5px] font-mono font-bold text-cyan-300 shrink-0">
                          {formatRupiahShort(masterPrice)}/{it.unit}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                        <span className="truncate">
                          <span className="font-mono text-slate-500">{it.sku}</span>
                          {it.specification ? ` • ${it.specification}` : ''}
                        </span>
                        <span className="text-[9.5px] font-semibold text-amber-300/90 shrink-0">
                          {linkedCoas.slice(0, 2).join(', ')}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
