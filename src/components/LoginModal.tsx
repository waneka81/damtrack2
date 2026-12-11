import React, { useState } from 'react';
import { UserRole } from '../types/logistics';
import { Truck, Lock, User, ArrowRight, Eye, EyeOff, Building2, Search } from 'lucide-react';
import { playNotificationChime } from '../utils/audio';
import { GoogleSignInButton } from './GoogleSignInButton';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginModalProps {
  onLogin: (role: UserRole, username: string) => void;
  onGoogleLogin: (role: UserRole) => Promise<void>;
}

export const LoginModal: React.FC<LoginModalProps> = ({ onLogin, onGoogleLogin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [selectedRole, setSelectedRole] = useState<UserRole>('driver');
  const [errorMsg, setErrorMsg] = useState('');
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setErrorMsg('Silakan masukkan nama pengguna');
      return;
    }
    if (!password.trim()) {
      setErrorMsg('Silakan masukkan kata sandi');
      return;
    }
    playNotificationChime('info');
    onLogin(selectedRole, username.trim());
  };

  return (
    <div className="min-h-screen glass-app-canvas flex flex-col relative overflow-x-hidden">
      {/* Frosted Crimson Brand Header */}
      <div className="w-full glass-header-bar pt-[calc(2.5rem+env(safe-area-inset-top))] pb-22 px-4 text-center text-white relative overflow-hidden">
        <div
          className="pointer-events-none absolute -top-16 -right-12 w-56 h-56 rounded-full bg-white/12 blur-2xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-20 -left-10 w-52 h-52 rounded-full bg-rose-300/15 blur-2xl"
          aria-hidden="true"
        />
        <div className="relative z-10 max-w-md mx-auto">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-white/95 backdrop-blur-md text-[#B91C24] shadow-[0_10px_28px_rgba(0,0,0,0.18)] border border-white mb-3.5">
            <Truck className="w-8 h-8" strokeWidth={2.2} />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white text-balance">
            DAMTrack Express
          </h1>
          <p className="mt-1.5 text-sm text-white/85 max-w-sm mx-auto">
            Monitoring Distribusi Sepeda Motor Terintegrasi Google Sheets
          </p>
        </div>
      </div>

      {/* Overlapping Frosted Glass Login Card */}
      <div className="relative z-10 w-full max-w-md mx-auto px-4 -mt-13 pb-10">
        <div className="glass-modal py-6 px-5 sm:px-7 rounded-3xl space-y-5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-2">
              Pilih Peran Akses
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-900/[0.045] border border-white/80">
              <button
                type="button"
                onClick={() => {
                  setSelectedRole('driver');
                  setErrorMsg('');
                }}
                className={`min-h-[42px] py-2 px-2 text-xs sm:text-[13px] font-bold rounded-xl inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C24] ${
                  selectedRole === 'driver'
                    ? 'bg-[#B91C24] text-white shadow-[0_4px_12px_rgba(185,28,36,0.28)]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Truck className="w-3.5 h-3.5 shrink-0" />
                <span>Driver</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedRole('admin');
                  setErrorMsg('');
                }}
                className={`min-h-[42px] py-2 px-2 text-xs sm:text-[13px] font-bold rounded-xl inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C24] ${
                  selectedRole === 'admin'
                    ? 'bg-[#B91C24] text-white shadow-[0_4px_12px_rgba(185,28,36,0.28)]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                <span>Admin</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedRole('public');
                  setErrorMsg('');
                }}
                className={`min-h-[42px] py-2 px-2 text-xs sm:text-[13px] font-bold rounded-xl inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C24] ${
                  selectedRole === 'public'
                    ? 'bg-[#B91C24] text-white shadow-[0_4px_12px_rgba(185,28,36,0.28)]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span>Lacak</span>
              </button>
            </div>
          </div>

          {/* Primary Google Sign-In */}
          <div className="glass-subsurface rounded-2xl p-4 text-center space-y-2.5">
            <p className="text-xs sm:text-[13px] font-bold text-slate-800">
              Masuk dengan Akun Google untuk Memuat Data Google Sheets
            </p>
            <div className="flex justify-center">
              <GoogleSignInButton
                onClick={async () => {
                  setIsGoogleLoading(true);
                  setErrorMsg('');
                  try {
                    playNotificationChime('info');
                    await onGoogleLogin(selectedRole);
                  } catch (err: any) {
                    setErrorMsg(
                      err?.message || 'Gagal masuk dengan Google. Silakan coba lagi.'
                    );
                  } finally {
                    setIsGoogleLoading(false);
                  }
                }}
                disabled={isGoogleLoading}
                label={isGoogleLoading ? 'Menghubungkan...' : 'Sign in with Google'}
              />
            </div>
          </div>

          <div className="relative flex items-center justify-center gap-3">
            <div className="border-t border-slate-300/60 flex-1" />
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
              atau masuk manual
            </span>
            <div className="border-t border-slate-300/60 flex-1" />
          </div>

          <form className="space-y-3" onSubmit={handleSubmit}>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Nama Pengguna
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan nama pengguna"
                  className="w-full pl-10 pr-3 py-2.5 text-sm font-medium glass-input rounded-xl focus:outline-none focus:ring-2 focus:ring-[#B91C24]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Kata Sandi
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi"
                  className="w-full pl-10 pr-10 py-2.5 text-sm font-medium glass-input rounded-xl focus:outline-none focus:ring-2 focus:ring-[#B91C24]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <p className="text-xs text-[#B91C24] font-bold">{errorMsg}</p>
            )}

            <button
              type="submit"
              className="w-full min-h-[46px] py-2.5 px-4 bg-slate-900/95 hover:bg-slate-900 text-white font-bold text-sm sm:text-[15px] rounded-xl shadow-[0_8px_20px_rgba(15,23,42,0.18)] transition-all cursor-pointer flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              <span>Masuk ke Aplikasi</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <PWAInstallButton variant="card" />
        </div>
      </div>
    </div>
  );
};
