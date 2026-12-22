import React, { useState } from 'react';
import { UserAccount } from '../types/procurement';
import { GMCC_LOGO_WHITE } from '../data/gmccLogo';
import { getStoredUsers } from '../utils/procurementStorage';
import { DirectCloudLoginResult, verifyStaffPasswordHash } from '../services/firestoreSync';
import { 
  Lock, 
  User, 
  ArrowRight, 
  AlertCircle, 
  ShieldCheck, 
  Eye, 
  EyeOff, 
  MapPin,
  Cloud,
  CloudOff,
  Loader2,
  CheckCircle2
} from 'lucide-react';

interface LoginScreenProps {
  users: UserAccount[];
  onLoginSuccess: (user: UserAccount) => void;
  onDirectCloudLogin?: (identifier: string, password: string) => Promise<DirectCloudLoginResult>;
  onResetUsers?: () => void;
  cloudConnected?: boolean;
  cloudConnecting?: boolean;
  cloudUserEmail?: string | null;
  cloudStatusMessage?: string | null;
  onConnectCloudGoogle?: () => Promise<void>;
  onSignOutCloud?: () => Promise<void>;
}

export interface AuthAttemptResult {
  ok: boolean;
  user?: UserAccount;
  error?: string;
}

const ADMIN_ALIASES = new Set([
  'gmccgolomori@gmail.com',
  'gmcc',
  'gmccgolomori',
  'admin',
  'administrator',
  'admin.it@golomori.id',
  'it',
  'it_admin'
]);

const normalizeCompact = (val: string): string =>
  String(val || '').trim().replace(/^@+/, '').toLowerCase().replace(/[_\s.-]+/g, '');

const normalizeSpaces = (val: string): string =>
  String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');

const matchesPassword = (user: UserAccount, rawPassword: string): boolean => {
  const storedPass = String(user.password ?? '');
  const trimmedInputPass = String(rawPassword ?? '').trim();
  const storedTrimmed = storedPass.trim();
  const isAdminAccount = String(user.username || '').trim().toLowerCase() === 'admin';
  const hasCloudHash = Boolean(user.passwordSalt && user.passwordHash);

  // If Cloud salted hash is present, defer to verifyStaffPasswordHash (except emergency admin fallback)
  if (hasCloudHash) {
    return isAdminAccount && (trimmedInputPass === 'admin123' || trimmedInputPass === 'gmcc123' || trimmedInputPass === 'gmcc2026');
  }

  return (
    (storedPass.length > 0 && storedPass === rawPassword) ||
    (storedTrimmed.length > 0 && storedTrimmed === trimmedInputPass) ||
    (isAdminAccount && (trimmedInputPass === 'admin123' || trimmedInputPass === 'gmcc123' || trimmedInputPass === 'gmcc2026'))
  );
};

export function authenticateUserCredentials(
  userList: UserAccount[],
  identifier: string,
  password: string
): AuthAttemptResult {
  const rawInput = String(identifier || '').trim();
  const cleanInput = rawInput.replace(/^@+/, '').trim().toLowerCase();
  const normalizedNameInput = normalizeSpaces(rawInput.replace(/^@+/, ''));
  const compactInput = normalizeCompact(rawInput);

  if (!cleanInput) {
    return { ok: false, error: 'Silakan masukkan Username, Nama Lengkap, atau Email akun Anda.' };
  }

  const adminAccount =
    userList.find(u => String(u.username || '').trim().toLowerCase() === 'admin') ||
    userList.find(u => u.role === 'ADMIN') ||
    userList[0];

  // Collect matching candidates in priority order (username -> email -> full name -> compact alias -> admin alias)
  const candidates: UserAccount[] = [];
  const pushUnique = (u?: UserAccount) => {
    if (u && !candidates.some(c => c.id === u.id)) candidates.push(u);
  };

  userList.forEach(u => {
    const uName = String(u.username || '').trim().replace(/^@+/, '').toLowerCase();
    const uEmail = String(u.email || '').trim().toLowerCase();
    if (uName === cleanInput || (uEmail && uEmail === cleanInput)) {
      pushUnique(u);
    }
  });

  userList.forEach(u => {
    const uFullName = normalizeSpaces(u.name || '');
    if (uFullName && uFullName === normalizedNameInput) {
      pushUnique(u);
    }
  });

  if (candidates.length === 0 && compactInput) {
    userList.forEach(u => {
      if (
        normalizeCompact(u.username || '') === compactInput ||
        normalizeCompact(u.name || '') === compactInput
      ) {
        pushUnique(u);
      }
    });
  }

  // Word-token / segment match (e.g. typing "agus" matches "agus_finance" / "Lalu Agus SetiaBudi", "arya" matches "Arya ...")
  if (candidates.length === 0 && cleanInput.length >= 2) {
    const inputTokens = normalizedNameInput.split(' ').filter(Boolean);
    userList.forEach(u => {
      const nameWords = normalizeSpaces(u.name || '').split(' ').filter(Boolean);
      const usernameParts = String(u.username || '').trim().replace(/^@+/, '').toLowerCase().split(/[_\s.-]+/).filter(Boolean);
      const emailLocalParts = String(u.email || '').trim().toLowerCase().split('@')[0]?.split(/[_\s.-]+/).filter(Boolean) || [];
      const allTokens = [...nameWords, ...usernameParts, ...emailLocalParts];

      const allInputTokensMatch =
        inputTokens.length > 0 &&
        inputTokens.every(tok => allTokens.some(t => t === tok));

      if (allInputTokensMatch) {
        pushUnique(u);
      }
    });
  }

  if (candidates.length === 0 && ADMIN_ALIASES.has(cleanInput) && adminAccount) {
    pushUnique(adminAccount);
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      error: `Akun "${rawInput}" tidak ditemukan di browser ini. Jika akun dibuat di perangkat/browser lain atau di preview, silakan buat ulang akun di menu System Admin pada web ini (atau login dengan Admin terlebih dahulu).`
    };
  }

  // Prefer active candidate with matching password
  const matchedActive = candidates.find(c => c.status !== 'INACTIVE' && matchesPassword(c, password));
  if (matchedActive) {
    return { ok: true, user: matchedActive };
  }

  const matchedInactive = candidates.find(c => c.status === 'INACTIVE' && matchesPassword(c, password));
  if (matchedInactive) {
    return {
      ok: false,
      error: `Akun "${matchedInactive.name}" dinonaktifkan oleh Administrator. Silakan hubungi IT / Administrator.`
    };
  }

  const allInactive = candidates.every(c => c.status === 'INACTIVE');
  if (allInactive) {
    return {
      ok: false,
      error: `Akun "${candidates[0].name}" dinonaktifkan oleh Administrator. Silakan hubungi IT / Administrator.`
    };
  }

  return {
    ok: false,
    error: `Password untuk akun "${candidates[0].name}" (@${candidates[0].username}) salah. Periksa huruf besar/kecil dan coba kembali.`
  };
}

async function matchesPasswordAsync(user: UserAccount, rawPassword: string): Promise<boolean> {
  if (matchesPassword(user, rawPassword)) return true;
  if (user.passwordSalt && user.passwordHash) {
    return verifyStaffPasswordHash(rawPassword, user.passwordSalt, user.passwordHash);
  }
  return false;
}

export async function authenticateUserCredentialsAsync(
  userList: UserAccount[],
  identifier: string,
  password: string
): Promise<AuthAttemptResult> {
  const syncRes = authenticateUserCredentials(userList, identifier, password);
  if (syncRes.ok && syncRes.user) return syncRes;

  const rawInput = String(identifier || '').trim();
  const cleanInput = rawInput.replace(/^@+/, '').trim().toLowerCase();
  const normalizedNameInput = normalizeSpaces(rawInput.replace(/^@+/, ''));
  const compactInput = normalizeCompact(rawInput);

  if (!cleanInput) return syncRes;

  const adminAccount =
    userList.find(u => String(u.username || '').trim().toLowerCase() === 'admin') ||
    userList.find(u => u.role === 'ADMIN') ||
    userList[0];

  const candidates: UserAccount[] = [];
  const pushUnique = (u?: UserAccount) => {
    if (u && !candidates.some(c => c.id === u.id)) candidates.push(u);
  };

  userList.forEach(u => {
    const uName = String(u.username || '').trim().replace(/^@+/, '').toLowerCase();
    const uEmail = String(u.email || '').trim().toLowerCase();
    if (uName === cleanInput || (uEmail && uEmail === cleanInput)) pushUnique(u);
  });

  userList.forEach(u => {
    const uFullName = normalizeSpaces(u.name || '');
    if (uFullName && uFullName === normalizedNameInput) pushUnique(u);
  });

  if (candidates.length === 0 && compactInput) {
    userList.forEach(u => {
      if (
        normalizeCompact(u.username || '') === compactInput ||
        normalizeCompact(u.name || '') === compactInput
      ) {
        pushUnique(u);
      }
    });
  }

  if (candidates.length === 0 && cleanInput.length >= 2) {
    const inputTokens = normalizedNameInput.split(' ').filter(Boolean);
    userList.forEach(u => {
      const nameWords = normalizeSpaces(u.name || '').split(' ').filter(Boolean);
      const usernameParts = String(u.username || '').trim().replace(/^@+/, '').toLowerCase().split(/[_\s.-]+/).filter(Boolean);
      const emailLocalParts = String(u.email || '').trim().toLowerCase().split('@')[0]?.split(/[_\s.-]+/).filter(Boolean) || [];
      const allTokens = [...nameWords, ...usernameParts, ...emailLocalParts];
      if (inputTokens.length > 0 && inputTokens.every(tok => allTokens.some(t => t === tok))) {
        pushUnique(u);
      }
    });
  }

  if (candidates.length === 0 && ADMIN_ALIASES.has(cleanInput) && adminAccount) {
    pushUnique(adminAccount);
  }

  if (candidates.length === 0) return syncRes;

  for (const c of candidates) {
    if (c.status !== 'INACTIVE' && (await matchesPasswordAsync(c, password))) {
      return { ok: true, user: c };
    }
  }

  for (const c of candidates) {
    if (c.status === 'INACTIVE' && (await matchesPasswordAsync(c, password))) {
      return {
        ok: false,
        error: `Akun "${c.name}" dinonaktifkan oleh Administrator. Silakan hubungi IT / Administrator.`
      };
    }
  }

  return syncRes;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ 
  users, 
  onLoginSuccess,
  onDirectCloudLogin,
  cloudConnected = false,
  cloudConnecting = false,
  cloudUserEmail = null,
  cloudStatusMessage = null,
  onConnectCloudGoogle,
  onSignOutCloud
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [providerDisabledNotice, setProviderDisabledNotice] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const matchedCloudStaff = cloudConnected && cloudUserEmail
    ? users.find(
        u =>
          u.status !== 'INACTIVE' &&
          (String(u.email || '').trim().toLowerCase() === cloudUserEmail.trim().toLowerCase() ||
            (cloudUserEmail.trim().toLowerCase() === 'gmccgolomori@gmail.com' && u.role === 'ADMIN'))
      )
    : undefined;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setProviderDisabledNotice(false);
    setIsSubmitting(true);

    try {
      // 1. Direct Cloud Login (Username/Email + Password directly via Firebase Auth — zero Google popup!)
      let directRes: DirectCloudLoginResult | null = null;
      if (onDirectCloudLogin) {
        directRes = await onDirectCloudLogin(username, password);
        if (directRes.ok && directRes.user) {
          onLoginSuccess({
            ...directRes.user,
            password: directRes.user.password || password
          });
          return;
        }
        if (directRes.providerDisabled) {
          setProviderDisabledNotice(true);
        }
      }

      // 2. Fallback to already-synced Cloud/Local user list (supports offline mode & shared PCs)
      const storedLatest = getStoredUsers();
      const mergedMap = new Map<string, UserAccount>();
      storedLatest.forEach(u => mergedMap.set(u.id, u));
      users.forEach(u => {
        const existing = mergedMap.get(u.id);
        const existingHashMatches = Boolean(
          existing?.passwordHash &&
          u.passwordHash &&
          existing.passwordHash === u.passwordHash
        );
        const safePassword = u.password
          ? u.password
          : u.passwordHash
          ? (existingHashMatches ? (existing?.password || '') : '')
          : (existing?.password || '');
        mergedMap.set(u.id, {
          ...existing,
          ...u,
          password: safePassword,
          passwordHash: u.passwordHash || existing?.passwordHash,
          passwordSalt: u.passwordSalt || existing?.passwordSalt
        });
      });
      const mergedUsers = Array.from(mergedMap.values());

      // If direct Cloud login explicitly rejected an Admin alias with wrong password / invalid credential,
      // avoid entering a disconnected offline session with stale local data — guide Admin to use the right
      // password or click "Login Admin via Google" to enter with full Cloud sync & reset the Admin password.
      const cleanAttempt = username.trim().replace(/^@+/, '').toLowerCase();
      const isAdminAttempt = ADMIN_ALIASES.has(cleanAttempt);
      const cloudExplicitlyRejected = Boolean(
        directRes?.error &&
          (directRes.error.includes('tidak cocok') ||
            directRes.error.includes('Password lama') ||
            directRes.error.includes('Terlalu banyak'))
      );
      if (isAdminAttempt && cloudExplicitlyRejected && !cloudConnected) {
        setErrorMessage(
          `${directRes?.error} Jika lupa atau password Admin belum sinkron, klik tombol "Login Admin via Google" di bawah untuk langsung masuk dengan sinkronisasi Cloud penuh lalu atur ulang password Admin di menu System Admin.`
        );
        return;
      }

      const result = await authenticateUserCredentialsAsync(mergedUsers, username, password);
      if (!result.ok || !result.user) {
        if (directRes?.providerDisabled) {
          setErrorMessage(
            directRes.error ||
              'Metode Email/Password belum diaktifkan di Firebase Console -> Authentication -> Sign-in method.'
          );
          return;
        }

        const isNotFound = Boolean(result.error && result.error.includes('tidak ditemukan'));
        if (directRes?.error && !directRes.error.includes('belum terdaftar')) {
          setErrorMessage(directRes.error);
        } else if (isNotFound) {
          setErrorMessage(
            `Akun "${username.trim()}" belum aktif untuk login langsung Cloud. Minta Admin memeriksa status "Verifikasi Cloud" akun Anda di menu System Admin lalu klik "Aktifkan Login" / "Sync Cloud".`
          );
        } else {
          setErrorMessage(result.error || directRes?.error || 'Login gagal. Silakan periksa kembali username dan password Anda.');
        }
        return;
      }

      onLoginSuccess({
        ...result.user,
        password: result.user.password || password
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between font-sans selection:bg-cyan-500 selection:text-white relative overflow-hidden">
      
      {/* Background Glow Atmosphere */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[520px] bg-cyan-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 left-10 w-72 h-72 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />

      {/* Top Header */}
      <header className="px-4 sm:px-6 py-4 flex items-center justify-between border-b border-slate-900 z-10">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <MapPin className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden sm:inline">Kawasan Pariwisata The Golo Mori by ITDC • Labuan Bajo, NTT</span>
          <span className="sm:hidden">The Golo Mori by ITDC</span>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400 bg-emerald-950/60 border border-emerald-800/40 px-2.5 py-1 rounded-full">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{cloudConnected ? 'Cloud Database Aktif' : 'SSL 256-bit Encrypted'}</span>
        </div>
      </header>

      {/* Main Single Login Card */}
      <main className="flex-1 flex items-center justify-center p-4 z-10 my-6">
        <div className="w-full max-w-md p-6 sm:p-9 rounded-3xl bg-slate-900/95 border border-slate-800 shadow-2xl backdrop-blur-xl space-y-5 animate-in fade-in zoom-in-95 duration-200">
          
          {/* GMCC Logo Primer Putih */}
          <div className="text-center space-y-3">
            <img 
              src={GMCC_LOGO_WHITE} 
              alt="GOLO MORI CONVENTION CENTER" 
              className="h-14 sm:h-16 w-auto mx-auto object-contain drop-shadow-md"
            />
            <div>
              <h1 className="text-base sm:text-lg font-black text-white uppercase tracking-tight">
                GOLO MORI CONVENTION CENTER
              </h1>
              <p className="text-xs text-slate-400 mt-0.5 font-medium">
                Procurement &amp; Supply Chain ERP Portal
              </p>
            </div>
          </div>

          {/* Error Message */}
          {errorMessage && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs space-y-2 animate-in fade-in">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <div className="flex-1 leading-relaxed">{errorMessage}</div>
              </div>
              {providerDisabledNotice && (
                <div className="pl-6">
                  <a
                    href="https://console.firebase.google.com/project/gen-lang-client-0216397388/authentication/providers"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-200 hover:bg-amber-500/30 font-bold text-[11px] transition-colors"
                  >
                    Aktifkan Email/Password di Firebase Console
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Primary Direct Login Form (Username + Password — Tanpa Pop-up Gmail!) */}
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Username atau Email
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setErrorMessage('');
                  }}
                  placeholder="Contoh: arya, agus_finance, purchasing, admin"
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-slate-800/90 border border-slate-700 text-white text-xs font-medium placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all font-mono"
                  required
                  autoFocus
                />
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center justify-between">
                <span>Password Akun</span>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-normal transition-colors"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showPassword ? 'Sembunyikan' : 'Perlihatkan'}</span>
                </button>
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrorMessage('');
                  }}
                  placeholder="Masukkan password akun"
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-slate-800/90 border border-slate-700 text-white text-xs font-medium placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all font-mono"
                  required
                />
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-cyan-300 transition-colors p-0.5"
                  title={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-600 via-sky-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white font-bold text-xs shadow-lg shadow-cyan-600/30 flex items-center justify-center gap-2 transition-all hover:scale-[1.01] active:scale-[0.99] disabled:opacity-60"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>{isSubmitting ? 'Masuk & Menghubungkan Cloud...' : 'Masuk ke Sistem'}</span>
              {!isSubmitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          {/* Secondary Optional Google Cloud Panel (Khusus Admin Setup / Alternatif Login) */}
          {onConnectCloudGoogle && (
            <div className={`p-3 rounded-2xl border text-xs space-y-2 ${
              cloudConnected
                ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                : 'bg-slate-800/40 border-slate-800 text-slate-400'
            }`}>
              {cloudConnected ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] text-emerald-300 flex items-center gap-1.5 font-semibold truncate">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Cloud Aktif • {cloudUserEmail}</span>
                    </div>
                    {onSignOutCloud && (
                      <button
                        type="button"
                        onClick={() => void onSignOutCloud()}
                        className="text-[10.5px] text-slate-400 hover:text-rose-300 underline shrink-0"
                      >
                        Putuskan
                      </button>
                    )}
                  </div>
                  {matchedCloudStaff && (
                    <button
                      type="button"
                      onClick={() => onLoginSuccess(matchedCloudStaff)}
                      className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                    >
                      <span>Lanjutkan sebagai {matchedCloudStaff.name}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={cloudConnecting}
                  onClick={() => void onConnectCloudGoogle()}
                  className="w-full py-2 px-3 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-cyan-300 font-semibold text-[11px] flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  {cloudConnecting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5 text-cyan-400" />
                  )}
                  <span>{cloudConnecting ? 'Menghubungkan...' : 'Opsional: Login Admin via Google'}</span>
                </button>
              )}

              {cloudStatusMessage && (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-amber-300 leading-relaxed">
                    {cloudStatusMessage}
                  </p>
                  {(cloudStatusMessage.includes('Authorized domains') || cloudStatusMessage.includes('unauthorized-domain')) && (
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      <a
                        href="https://console.firebase.google.com/project/gen-lang-client-0216397388/authentication/settings"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 hover:bg-amber-500/25 text-[10.5px] font-bold transition-colors"
                      >
                        Firebase Authorized Domains
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Footer Notice */}
          <div className="pt-2 text-center border-t border-slate-800/80">
            <p className="text-[10px] text-slate-500">
              Akses sistem resmi GOLO MORI CONVENTION CENTER by ITDC.
            </p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="py-4 text-center text-[10px] text-slate-500 border-t border-slate-900 z-10">
        &copy; {new Date().getFullYear()} GOLO MORI CONVENTION CENTER by ITDC. Hak Cipta Dilindungi.
      </footer>
    </div>
  );
};
