import React, { useState, useEffect } from 'react';
import { UserAccount } from '../types/procurement';
import { GMCC_LOGO_WHITE } from '../data/gmccLogo';
import {
  Clock,
  Github,
  Bell,
  CheckCircle2,
  MapPin,
  ChevronDown,
  KeyRound,
  LogOut,
  Receipt,
  Menu,
  X,
  LayoutDashboard,
  FileText,
  FileCheck2,
  Package,
  Truck,
  Utensils,
  ChefHat,
  Settings,
  Database,
  PlusCircle,
  ShieldCheck,
  Scale,
  TrendingUp,
  FileSpreadsheet,
  BookOpen,
  Cloud,
  CloudOff,
  Loader2,
  ChevronRight
} from 'lucide-react';

interface NavbarProps {
  currentUser: UserAccount;
  allUsers: UserAccount[];
  onSelectUser: (user: UserAccount) => void;
  pendingApprovalsCount: number;
  billingFilesCount?: number;
  onNavigateToGitHub?: () => void;
  onOpenGitHubDrawer?: () => void;
  onNavigateToApprovals: () => void;
  onOpenChangePassword: () => void;
  onLogout?: () => void;
  onNavigateTab?: (tab: string) => void;
  activeTab?: string;
  cloudConnected?: boolean;
  cloudSyncing?: boolean;
  cloudUserEmail?: string | null;
  onConnectCloud?: () => void;
  onPushLocalToCloud?: () => void;
  mobileMenuOpen?: boolean;
  onSetMobileMenuOpen?: (open: boolean) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  allUsers,
  onSelectUser,
  pendingApprovalsCount,
  billingFilesCount = 0,
  onOpenGitHubDrawer,
  onNavigateToApprovals,
  onOpenChangePassword,
  onLogout,
  onNavigateTab,
  activeTab,
  cloudConnected,
  cloudSyncing,
  cloudUserEmail,
  onConnectCloud,
  onPushLocalToCloud,
  mobileMenuOpen,
  onSetMobileMenuOpen
}) => {
  const [witaTime, setWitaTime] = useState('');
  const [showRoleDropdown, setShowRoleDropdown] = useState(false);
  const [internalDrawerOpen, setInternalDrawerOpen] = useState(false);

  const isDrawerOpen = mobileMenuOpen !== undefined ? mobileMenuOpen : internalDrawerOpen;
  const setDrawerOpen = (open: boolean) => {
    if (onSetMobileMenuOpen) {
      onSetMobileMenuOpen(open);
    } else {
      setInternalDrawerOpen(open);
    }
  };

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const options: Intl.DateTimeFormatOptions = {
        timeZone: 'Asia/Makassar',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      };
      setWitaTime(now.toLocaleString('id-ID', options) + ' WITA');
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Lock background scroll when mobile menu drawer is open
  useEffect(() => {
    if (!isDrawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isDrawerOpen]);

  // Role permissions mirroring Sidebar.tsx
  const isAdminOrGm = currentUser.role === 'ADMIN' || currentUser.role === 'GM';
  const isFinanceUser =
    (currentUser.department || '').toLowerCase().includes('finance') ||
    (currentUser.department || '').toLowerCase().includes('accounting') ||
    (currentUser.jobTitle || '').toLowerCase().includes('chief acc');
  const canAccessRestricted =
    isAdminOrGm || currentUser.role === 'PURCHASING' || (currentUser.role as string) === 'FINANCE' || isFinanceUser;

  const mobileMenuSections: Array<{
    title: string;
    items: Array<{ id: string; label: string; icon: React.ReactNode; badge?: number | string }>;
  }> = [
    {
      title: 'Operasional Pengadaan',
      items: [
        { id: 'dashboard', label: 'Executive Dashboard', icon: <LayoutDashboard className="w-4 h-4 text-cyan-400" /> },
        { id: 'pr-create', label: 'Buat PR Baru', icon: <PlusCircle className="w-4 h-4 text-cyan-400" /> },
        { id: 'prs', label: 'Daftar Pengajuan (PR)', icon: <FileText className="w-4 h-4 text-slate-300" /> },
        {
          id: 'approval-center',
          label: 'Approval Center',
          icon: <ShieldCheck className="w-4 h-4 text-amber-400" />,
          badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined
        },
        { id: 'purchase-orders', label: 'Purchase Orders (PO)', icon: <Package className="w-4 h-4 text-cyan-400" /> },
        { id: 'receiving', label: 'Penerimaan Barang (GRN)', icon: <Truck className="w-4 h-4 text-emerald-400" /> },
        { id: 'spending-analytics', label: 'Daftar Belanja & Insight', icon: <TrendingUp className="w-4 h-4 text-amber-400" /> }
      ]
    },
    ...(canAccessRestricted
      ? [
          {
            title: 'Keuangan & Kas Kecil',
            items: [
              { id: 'petty-cash', label: 'Petty Cash & Settlement', icon: <Receipt className="w-4 h-4 text-amber-400" /> },
              {
                id: 'billing-files',
                label: 'Berkas Tagihan Kas Kecil',
                icon: <FileCheck2 className="w-4 h-4 text-teal-400" />,
                badge: billingFilesCount > 0 ? billingFilesCount : undefined
              },
              { id: 'reconciliation', label: 'Rekonsiliasi Kas Kecil', icon: <Scale className="w-4 h-4 text-emerald-400" /> },
              { id: 'ap-aging', label: 'AP Aging (Hutang Rekanan)', icon: <Receipt className="w-4 h-4 text-amber-400" /> }
            ]
          }
        ]
      : []),
    {
      title: 'F&B & Cost Control',
      items: [
        { id: 'food-flash', label: 'Daily Food Flash', icon: <Utensils className="w-4 h-4 text-emerald-400" /> },
        { id: 'recipe-cost', label: 'Recipe Cost Center', icon: <ChefHat className="w-4 h-4 text-cyan-400" /> }
      ]
    },
    {
      title: 'Data & Sistem',
      items: [
        ...(canAccessRestricted
          ? [{ id: 'google-sheets', label: 'Google Sheets Database', icon: <FileSpreadsheet className="w-4 h-4 text-emerald-400" /> }]
          : []),
        ...(canAccessRestricted || currentUser.role === 'REQUESTOR'
          ? [
              {
                id: 'master-data',
                label: currentUser.role === 'REQUESTOR' ? 'Katalog & Spesifikasi' : 'Master Data',
                icon: <Database className="w-4 h-4 text-cyan-400" />
              }
            ]
          : []),
        { id: 'training-manual', label: 'Manual & Training App', icon: <BookOpen className="w-4 h-4 text-cyan-400" /> },
        ...(isAdminOrGm ? [{ id: 'admin', label: 'System Admin & User', icon: <Settings className="w-4 h-4 text-cyan-400" /> }] : [])
      ]
    }
  ];

  const handleMobileNav = (tabId: string) => {
    onNavigateTab?.(tabId);
    setDrawerOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <header className="bg-slate-900/95 border-b border-slate-800 backdrop-blur-md sticky top-0 z-40 px-3 sm:px-4 lg:px-6 h-14 md:h-auto md:py-2.5 flex items-center">
      <div className="w-full flex items-center justify-between gap-2 sm:gap-4 min-w-0">
        {/* Brand identity */}
        <button
          type="button"
          onClick={() => handleMobileNav('dashboard')}
          className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 text-left shrink cursor-pointer"
        >
          <img
            src={GMCC_LOGO_WHITE}
            alt="GMCC Logo"
            className="h-8 sm:h-10 md:h-12 w-auto object-contain shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-sm sm:text-base lg:text-lg tracking-tight text-white uppercase truncate">
                <span className="sm:hidden">GMCC ERP</span>
                <span className="hidden sm:inline">GOLO MORI CONVENTION CENTER</span>
              </span>
              <span className="hidden lg:inline-block text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                Procurement ERP
              </span>
            </div>
            <p className="text-[11px] text-slate-400 items-center gap-1.5 hidden md:flex truncate">
              <MapPin className="w-3 h-3 text-cyan-400 shrink-0" />
              Convention Center by ITDC • Labuan Bajo, Manggarai Barat, NTT
            </p>
          </div>
        </button>

        {/* Center: Live WITA Clock (Desktop only) */}
        <div className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700/60 text-xs font-mono text-cyan-300 shrink-0">
          <Clock className="w-3.5 h-3.5 text-cyan-400" />
          <span>{witaTime || 'Memuat Waktu WITA...'}</span>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 lg:gap-2.5 shrink-0">
          {/* Pending Approval Notifications */}
          <button
            type="button"
            onClick={onNavigateToApprovals}
            className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-800/70 hover:bg-slate-800 border border-slate-700 text-slate-300 transition-colors cursor-pointer"
            title={`${pendingApprovalsCount} PR menunggu persetujuan`}
            aria-label="Notifikasi Persetujuan"
          >
            <Bell className="w-4 h-4" />
            {pendingApprovalsCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black flex items-center justify-center">
                {pendingApprovalsCount}
              </span>
            )}
          </button>

          {/* Firebase Cloud Database Sync Trigger */}
          {(onConnectCloud || onPushLocalToCloud) && (
            <button
              type="button"
              onClick={cloudConnected ? onPushLocalToCloud : onConnectCloud}
              disabled={cloudSyncing}
              className={`min-h-[40px] min-w-[40px] flex items-center justify-center gap-1.5 px-2.5 sm:px-3 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                cloudConnected
                  ? 'border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300'
              }`}
              title={
                cloudConnected
                  ? `Database Cloud Aktif (${cloudUserEmail || 'Firestore'}) — Klik untuk sinkronkan data lokal sekarang`
                  : 'Hubungkan Database Cloud (Firebase Firestore)'
              }
            >
              {cloudSyncing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : cloudConnected ? (
                <Cloud className="w-4 h-4 text-emerald-400" />
              ) : (
                <CloudOff className="w-4 h-4 text-amber-400" />
              )}
              <span className="hidden md:inline whitespace-nowrap">
                {cloudSyncing ? 'Sync...' : cloudConnected ? 'Cloud Aktif' : 'Aktifkan Cloud'}
              </span>
            </button>
          )}

          {/* GitHub Connection Right-Side Drawer Trigger (Desktop / Tablet only; in Mobile Sheet on phone) */}
          {onOpenGitHubDrawer && (
            <button
              type="button"
              onClick={onOpenGitHubDrawer}
              className="hidden md:flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl border border-slate-700 bg-slate-800/80 hover:border-cyan-500/50 text-slate-200 text-xs font-semibold transition-all group cursor-pointer"
              title="Buka Sambungan GitHub (Panel Kanan)"
            >
              <Github className="w-4 h-4 text-slate-300 group-hover:text-cyan-400 transition-colors" />
              <span className="hidden lg:inline">GitHub</span>
            </button>
          )}

          {/* User Switcher Dropdown & Logout */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowRoleDropdown(!showRoleDropdown)}
              className="flex items-center gap-2 p-1 pr-2 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 transition-all text-left min-h-[40px] cursor-pointer"
              aria-label="Menu Akun Pengguna"
            >
              <div className="w-8 h-8 rounded-lg bg-cyan-600 text-white flex items-center justify-center text-xs font-bold ring-1 ring-white/10 shrink-0">
                {currentUser.username.charAt(0).toUpperCase()}
              </div>
              <div className="hidden xl:block">
                <div className="text-xs font-bold text-slate-200 leading-tight max-w-[140px] truncate">
                  {currentUser.name}
                </div>
                <div className="text-[10px] text-slate-400 flex items-center gap-1">
                  <span className="text-cyan-400 font-semibold">{currentUser.role}</span>
                  <span>•</span>
                  <span className="truncate max-w-[90px]">{currentUser.department.split('(')[0]}</span>
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
            </button>

            {/* Backdrop for closing dropdown cleanly on mobile/desktop */}
            {showRoleDropdown && (
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowRoleDropdown(false)}
              />
            )}

            {/* Dropdown Menu */}
            {showRoleDropdown && (
              <div className="absolute right-0 mt-2 w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-2.5 z-50 animate-in fade-in zoom-in-95 duration-100 space-y-2">
                <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-white truncate">{currentUser.name}</div>
                    <div className="text-[10px] text-cyan-400 truncate">@{currentUser.username} • {currentUser.role}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowRoleDropdown(false);
                      onOpenChangePassword();
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-semibold flex items-center gap-1 border border-slate-700 shrink-0 min-h-[36px]"
                    title="Ganti Password Akun Saya"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Password</span>
                  </button>
                </div>

                {/* Only Administrator can switch accounts directly */}
                {currentUser.role === 'ADMIN' && (
                  <>
                    <div className="px-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      Ganti Akun Pengguna (Admin Only):
                    </div>

                    <div className="space-y-1 max-h-52 overflow-y-auto">
                      {allUsers.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            onSelectUser(u);
                            setShowRoleDropdown(false);
                          }}
                          className={`w-full flex items-center gap-2.5 p-2 rounded-xl text-left transition-all min-h-[42px] ${
                            currentUser.id === u.id
                              ? 'bg-cyan-500/10 border border-cyan-500/30 text-white'
                              : 'hover:bg-slate-800 text-slate-300'
                          }`}
                        >
                          <div className="w-7 h-7 rounded bg-slate-800 text-cyan-400 font-bold text-xs flex items-center justify-center shrink-0 border border-slate-700">
                            {u.role.substring(0, 2)}
                          </div>
                          <div className="overflow-hidden flex-1 text-xs">
                            <div className="font-semibold truncate flex items-center gap-1.5 text-slate-200">
                              {u.name}
                              {currentUser.id === u.id && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              @{u.username} • {u.department}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {/* Logout Option */}
                {onLogout && (
                  <div className="pt-2 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setShowRoleDropdown(false);
                        onLogout();
                      }}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-bold transition-colors min-h-[42px]"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Keluar dari Sistem (Log Out)</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Direct 1-Click Log Out Button (Desktop / Tablet only; mobile uses Profile Menu / Drawer) */}
          {onLogout && (
            <button
              type="button"
              onClick={() => {
                setShowRoleDropdown(false);
                onLogout();
              }}
              className="hidden md:flex items-center gap-1.5 px-2.5 min-h-[40px] rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 hover:text-rose-200 text-xs font-bold transition-colors shrink-0 cursor-pointer"
              title="Keluar dari Sistem / Ganti Akun (Log Out)"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden lg:inline">Keluar</span>
            </button>
          )}

          {/* Mobile Hamburger Menu Button */}
          <button
            type="button"
            onClick={() => setDrawerOpen(!isDrawerOpen)}
            className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors cursor-pointer"
            title="Buka Menu Modul Lengkap"
            aria-label="Buka Menu Modul Lengkap"
          >
            {isDrawerOpen ? <X className="w-5 h-5 text-rose-400" /> : <Menu className="w-5 h-5 text-cyan-400" />}
          </button>
        </div>
      </div>

      {/* MOBILE FULL NAVIGATION DRAWER / ACTION SHEET */}
      {isDrawerOpen && (
        <div className="md:hidden fixed inset-0 top-14 z-50 flex flex-col bg-slate-950/98 backdrop-blur-md border-t border-slate-800 animate-in fade-in slide-in-from-bottom-3 duration-150">
          <div className="flex-1 overflow-y-auto px-4 py-4 pb-24 space-y-5">
            {/* User Identity & Live WITA Card */}
            <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-cyan-600 text-white font-black text-sm flex items-center justify-center shrink-0">
                  {currentUser.username.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">{currentUser.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {currentUser.role} · {currentUser.department.split('(')[0].trim()}
                  </div>
                  {witaTime && (
                    <div className="text-[10px] font-mono text-cyan-400 mt-0.5 truncate">{witaTime}</div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-800 text-slate-300 flex items-center justify-center shrink-0"
                aria-label="Tutup Menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Categorized Modules — Role-Filtered */}
            {mobileMenuSections.map((section) => (
              <div key={section.title} className="space-y-1.5">
                <div className="px-2 text-[11px] font-bold text-slate-400 tracking-wide">
                  {section.title}
                </div>
                <div className="rounded-2xl bg-slate-900 border border-slate-800 divide-y divide-slate-800/80 overflow-hidden">
                  {section.items.map((item) => {
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleMobileNav(item.id)}
                        className={`w-full min-h-[48px] flex items-center justify-between px-3.5 py-2.5 text-left text-sm transition-colors ${
                          isActive
                            ? 'bg-cyan-500/15 text-cyan-300 font-bold'
                            : 'text-slate-200 hover:bg-slate-800/70 font-medium'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="shrink-0">{item.icon}</span>
                          <span className="truncate">{item.label}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.badge !== undefined && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[11px] font-black font-mono">
                              {item.badge}
                            </span>
                          )}
                          <ChevronRight className="w-4 h-4 text-slate-500" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* Quick System & Account Actions */}
            <div className="space-y-2 pt-1">
              {onOpenGitHubDrawer && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onOpenGitHubDrawer();
                  }}
                  className="w-full min-h-[46px] flex items-center justify-center gap-2 px-4 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 text-xs font-bold"
                >
                  <Github className="w-4 h-4 text-cyan-400" />
                  <span>Panel Sambungan GitHub (IT/Admin)</span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onOpenChangePassword();
                  }}
                  className="min-h-[46px] flex items-center justify-center gap-2 px-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-xs font-bold"
                >
                  <KeyRound className="w-4 h-4 text-cyan-400" />
                  <span>Ganti Password</span>
                </button>
                {onLogout && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onLogout();
                    }}
                    className="min-h-[46px] flex items-center justify-center gap-2 px-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Keluar</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
