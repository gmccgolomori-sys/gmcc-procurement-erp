import React, { useState, useEffect } from 'react';
import { UserAccount } from '../types/procurement';
import { GMCC_LOGO_WHITE } from '../data/gmccLogo';
import { 
  Building2, 
  Clock, 
  Github, 
  Bell, 
  CheckCircle2, 
  MapPin,
  ChevronDown,
  UserCheck,
  KeyRound,
  Lock,
  LogOut,
  Receipt,
  Menu,
  X,
  LayoutDashboard,
  FileText,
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
  Loader2
} from 'lucide-react';

interface NavbarProps {
  currentUser: UserAccount;
  allUsers: UserAccount[];
  onSelectUser: (user: UserAccount) => void;
  pendingApprovalsCount: number;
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
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  allUsers,
  onSelectUser,
  pendingApprovalsCount,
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
  onPushLocalToCloud
}) => {
  const [witaTime, setWitaTime] = useState('');
  const [showRoleDropdown, setShowRoleDropdown] = useState(false);
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);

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

  return (
    <header className="bg-slate-900/95 border-b border-slate-800 backdrop-blur sticky top-0 z-40 px-4 lg:px-6 py-2.5">
      <div className="flex items-center justify-between gap-4">
        {/* Brand identity */}
        <div className="flex items-center gap-3.5">
          <img 
            src={GMCC_LOGO_WHITE}
            alt="GMCC - GOLO MORI CONVENTION CENTER Logo" 
            className="h-10 sm:h-12 w-auto object-contain shrink-0" 
          />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-sm sm:text-base lg:text-lg tracking-tight text-white uppercase">
                GOLO MORI CONVENTION CENTER
              </span>
              <span className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                Procurement ERP
              </span>
            </div>
            <p className="text-[11px] text-slate-400 flex items-center gap-1.5 hidden sm:flex">
              <MapPin className="w-3 h-3 text-cyan-400" />
              Convention Center by ITDC • Labuan Bajo, Manggarai Barat, NTT
            </p>
          </div>
        </div>

        {/* Center: Live WITA Clock */}
        <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700/60 text-xs font-mono text-cyan-300">
          <Clock className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
          <span>{witaTime || 'Memuat Waktu WITA...'}</span>
        </div>

        {/* Right Actions: Petty Cash Shortcut + Notifications + User Menu */}
        <div className="flex items-center gap-2 lg:gap-3">



          {/* Pending Approval Notifications */}
          <button
            onClick={onNavigateToApprovals}
            className="relative p-2 rounded-xl bg-slate-800/70 hover:bg-slate-800 border border-slate-700 text-slate-300 transition-colors"
            title={`${pendingApprovalsCount} PR menunggu persetujuan`}
          >
            <Bell className="w-4 h-4" />
            {pendingApprovalsCount > 0 && (
              <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black flex items-center justify-center animate-bounce">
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
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all ${
                cloudConnected
                  ? 'border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300'
              }`}
              title={
                cloudConnected
                  ? `Database Cloud Aktif (${cloudUserEmail || 'Firestore'}) — Klik untuk sinkronkan data lokal sekarang`
                  : 'Hubungkan Database Cloud (Firebase Firestore) agar akun & data ERP tersinkronisasi di semua perangkat'
              }
            >
              {cloudSyncing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : cloudConnected ? (
                <Cloud className="w-4 h-4 text-emerald-400" />
              ) : (
                <CloudOff className="w-4 h-4 text-amber-400" />
              )}
              <span className="hidden sm:inline">
                {cloudSyncing ? 'Sync...' : cloudConnected ? 'Cloud Aktif' : 'Aktifkan Cloud'}
              </span>
            </button>
          )}

          {/* GitHub Connection Right-Side Drawer Trigger */}
          {onOpenGitHubDrawer && (
            <button
              onClick={onOpenGitHubDrawer}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-850 hover:border-cyan-500/50 text-slate-200 text-xs font-semibold transition-all group"
              title="Buka Sambungan GitHub (Panel Kanan)"
            >
              <Github className="w-4 h-4 text-slate-300 group-hover:text-cyan-400 transition-colors" />
              <span className="hidden sm:inline">GitHub</span>
              <span className="w-2 h-2 rounded-full bg-emerald-400 ring-4 ring-emerald-400/20" />
            </button>
          )}

          {/* User Switcher Dropdown & Logout */}
          <div className="relative">
            <button
              onClick={() => setShowRoleDropdown(!showRoleDropdown)}
              className="flex items-center gap-2.5 p-1.5 pl-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 transition-all text-left"
            >
              <div className="w-8 h-8 rounded-lg bg-cyan-600 text-white flex items-center justify-center text-xs font-bold ring-1 ring-white/10 shrink-0">
                {currentUser.username.charAt(0).toUpperCase()}
              </div>
              <div className="hidden xl:block">
                <div className="text-xs font-bold text-slate-200 leading-tight">
                  {currentUser.name}
                </div>
                <div className="text-[10px] text-slate-400 flex items-center gap-1">
                  <span className="text-cyan-400 font-semibold">{currentUser.role}</span>
                  <span>•</span>
                  <span>{currentUser.department.split('(')[0]}</span>
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {/* Dropdown Menu */}
            {showRoleDropdown && (
              <div className="absolute right-0 mt-2 w-80 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-2.5 z-50 animate-in fade-in zoom-in-95 duration-100 space-y-2">
                <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-white">{currentUser.name}</div>
                    <div className="text-[10px] text-cyan-400">@{currentUser.username} • {currentUser.role}</div>
                  </div>
                  <button
                    onClick={() => {
                      setShowRoleDropdown(false);
                      onOpenChangePassword();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-semibold flex items-center gap-1 border border-slate-700"
                    title="Ganti Password Akun Saya"
                  >
                    <KeyRound className="w-3 h-3" />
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
                          onClick={() => {
                            onSelectUser(u);
                            setShowRoleDropdown(false);
                          }}
                          className={`w-full flex items-center gap-2.5 p-2 rounded-xl text-left transition-all ${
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
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-bold transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Keluar dari Sistem (Log Out)</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Direct 1-Click Log Out Button in Top-Right Navbar */}
          {onLogout && (
            <button
              type="button"
              onClick={() => {
                setShowRoleDropdown(false);
                onLogout();
              }}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 hover:text-rose-200 text-xs font-bold transition-colors shrink-0"
              title="Keluar dari Sistem / Ganti Akun (Log Out)"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          )}

          {/* Mobile Hamburger Drawer Button */}
          <button
            onClick={() => setShowMobileDrawer(!showMobileDrawer)}
            className="md:hidden p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors shadow-sm ml-1"
            title="Buka Menu Modul Lengkap"
          >
            {showMobileDrawer ? <X className="w-5 h-5 text-rose-400" /> : <Menu className="w-5 h-5 text-cyan-400" />}
          </button>
        </div>
      </div>

      {/* MOBILE SLIDE-OUT DRAWER FOR SMALL SCREENS */}
      {showMobileDrawer && (
        <div className="md:hidden fixed inset-x-0 top-[60px] bottom-0 z-50 bg-slate-950/95 backdrop-blur-md overflow-y-auto p-4 space-y-4 animate-in slide-in-from-top-4 duration-200 border-t border-slate-800 shadow-2xl">
          <div className="p-3.5 bg-gradient-to-r from-amber-950/60 to-slate-900 rounded-2xl border border-amber-500/40 space-y-2">
            <div className="text-[11px] font-bold text-amber-400 uppercase tracking-wider px-1">
              Modul Kas Kecil (Petty Cash Settlement):
            </div>
            {/* High Priority Petty Cash Button */}
            <button
              onClick={() => {
                onNavigateTab && onNavigateTab('petty-cash');
                setShowMobileDrawer(false);
              }}
              className={`w-full flex items-center justify-between p-3 rounded-xl text-xs font-bold border transition-all ${
                activeTab === 'petty-cash'
                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-lg'
                  : 'bg-amber-500/20 text-amber-300 border-amber-500/50 hover:bg-amber-500/30'
              }`}
            >
              <div className="flex items-center gap-3">
                <Receipt className="w-5 h-5 text-amber-400" />
                <div className="text-left">
                  <div className="font-extrabold text-sm text-white">Petty Cash &amp; Settlement</div>
                  <div className="text-[10px] text-amber-200/80">Laporan Pertanggungjawaban Kas Kecil Resmi GMCC</div>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-400 text-slate-950 shadow">
                BUKA
              </span>
            </button>
          </div>

          <div className="p-3 bg-slate-900 rounded-2xl border border-slate-800 space-y-1 text-xs">
            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-2 mb-2">
              Seluruh Modul ERP GMCC:
            </div>
            {[
              { id: 'dashboard', label: 'Executive Dashboard & Daftar PR', icon: <LayoutDashboard className="w-4 h-4 text-cyan-400" /> },
              { id: 'pr-create', label: 'Buat PR Baru', icon: <PlusCircle className="w-4 h-4 text-cyan-400" /> },
              { id: 'approval-center', label: 'Approval Center', icon: <ShieldCheck className="w-4 h-4 text-amber-400" /> },
              { id: 'purchase-orders', label: 'Purchase Orders (PO)', icon: <Package className="w-4 h-4 text-cyan-400" /> },
              { id: 'receiving', label: 'Penerimaan Barang (GRN)', icon: <Truck className="w-4 h-4 text-emerald-400" /> },
              { id: 'spending-analytics', label: 'Daftar Belanja & Insight', icon: <TrendingUp className="w-4 h-4 text-amber-400" /> },
              { id: 'ap-aging', label: 'AP Aging (Hutang Rekanan)', icon: <Receipt className="w-4 h-4 text-amber-400" /> },
              { id: 'petty-cash', label: 'Petty Cash & Settlement', icon: <Receipt className="w-4 h-4 text-amber-400" /> },
              { id: 'reconciliation', label: 'Rekonsiliasi Kas Kecil', icon: <Scale className="w-4 h-4 text-emerald-400" /> },
              { id: 'food-flash', label: 'Daily Food Flash', icon: <Utensils className="w-4 h-4 text-emerald-400" /> },
              { id: 'recipe-cost', label: 'Recipe Cost Center', icon: <ChefHat className="w-4 h-4 text-cyan-400" /> },
              { id: 'google-sheets', label: 'Google Sheets Database (2-Way)', icon: <FileSpreadsheet className="w-4 h-4 text-emerald-400" /> },
              { id: 'master-data', label: 'Katalog Barang & Master Data', icon: <Database className="w-4 h-4 text-cyan-400" /> },
              { id: 'training-manual', label: 'Manual & Training App', icon: <BookOpen className="w-4 h-4 text-cyan-400" /> },
              { id: 'admin', label: 'System Admin & User', icon: <Settings className="w-4 h-4 text-cyan-400" /> },
            ].map(m => (
              <button
                key={m.id}
                onClick={() => {
                  onNavigateTab && onNavigateTab(m.id);
                  setShowMobileDrawer(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left font-semibold transition-colors ${
                  activeTab === m.id
                    ? 'bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </header>
  );
};
