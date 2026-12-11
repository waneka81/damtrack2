import React from 'react';
import { UserRole, RouteAlert } from '../types/logistics';
import { Truck, LogOut, LogIn, FileSpreadsheet } from 'lucide-react';
import { NotificationCenter } from './NotificationCenter';

interface HeaderNavProps {
  currentTab: 'dashboard' | 'detail' | 'map' | 'fleet' | 'profile' | 'public';
  onChangeTab: (tab: 'dashboard' | 'detail' | 'map' | 'fleet' | 'profile' | 'public') => void;
  userRole: UserRole;
  currentUser: string;
  googlePhotoUrl?: string | null;
  onLogout: () => void;
  alerts: RouteAlert[];
  onAcknowledgeAlert: (id: string) => void;
  onOpenSheetsSync: () => void;
  isSheetConnected: boolean;
}

export const HeaderNav: React.FC<HeaderNavProps> = ({
  currentTab,
  onChangeTab,
  userRole,
  onLogout,
  alerts,
  onAcknowledgeAlert,
  onOpenSheetsSync,
  isSheetConnected,
}) => {
  return (
    <header className="shrink-0 z-[1100] glass-header-bar text-white pt-[env(safe-area-inset-top)]">
      <div className="w-full max-w-6xl mx-auto flex items-center justify-between gap-3 sm:gap-8 px-3 sm:px-6 h-14">
        {/* Zone 1: Brand Mark */}
        <button
          type="button"
          onClick={() => onChangeTab(userRole === 'public' ? 'public' : 'dashboard')}
          className="flex items-center gap-2.5 cursor-pointer whitespace-nowrap shrink-0 select-none text-left min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded-xl py-1"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white/95 backdrop-blur-md text-[#B91C24] flex items-center justify-center shadow-[0_4px_12px_rgba(0,0,0,0.14)] border border-white shrink-0">
            <Truck className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={2.2} />
          </div>
          <span className="font-display text-[15px] sm:text-lg font-extrabold tracking-tight text-white truncate">
            DAMTrack Express
          </span>
        </button>

        {/* Zone 2: Clean Desktop Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-white/80">
          {userRole !== 'public' && (
            <>
              <button
                type="button"
                onClick={() => onChangeTab('dashboard')}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1.5 border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/75 rounded-t ${
                  currentTab === 'dashboard'
                    ? 'text-white border-white font-bold'
                    : 'border-transparent hover:text-white hover:border-white/40'
                }`}
              >
                Beranda
              </button>

              <button
                type="button"
                onClick={() => onChangeTab('detail')}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1.5 border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/75 rounded-t ${
                  currentTab === 'detail'
                    ? 'text-white border-white font-bold'
                    : 'border-transparent hover:text-white hover:border-white/40'
                }`}
              >
                Detail
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onChangeTab('map')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1.5 border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/75 rounded-t ${
              currentTab === 'map'
                ? 'text-white border-white font-bold'
                : 'border-transparent hover:text-white hover:border-white/40'
            }`}
          >
            Peta
          </button>

          {userRole === 'admin' && (
            <button
              type="button"
              onClick={() => onChangeTab('fleet')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1.5 border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/75 rounded-t ${
                currentTab === 'fleet'
                  ? 'text-white border-white font-bold'
                  : 'border-transparent hover:text-white hover:border-white/40'
              }`}
            >
              Truk
            </button>
          )}

          {userRole !== 'public' && (
            <button
              type="button"
              onClick={() => onChangeTab('profile')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1.5 border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/75 rounded-t ${
                currentTab === 'profile'
                  ? 'text-white border-white font-bold'
                  : 'border-transparent hover:text-white hover:border-white/40'
              }`}
            >
              Profil
            </button>
          )}

          <button
            type="button"
            onClick={() => onChangeTab('public')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1.5 border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/75 rounded-t ${
              currentTab === 'public'
                ? 'text-white border-white font-bold'
                : 'border-transparent hover:text-white hover:border-white/40'
            }`}
          >
            Lacak
          </button>
        </nav>

        {/* Zone 3: Primary Sheet Action + Notifications + Session */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSheetsSync}
            className={`flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] px-2.5 sm:px-3.5 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              isSheetConnected
                ? 'bg-white/95 text-slate-900 hover:bg-white shadow-[0_4px_14px_rgba(0,0,0,0.12)] border border-white'
                : 'bg-white/15 text-white hover:bg-white/25 border border-white/30'
            }`}
            title="Sinkronisasi Google Sheet & Google Drive"
            aria-label="Sinkronisasi Google Sheet"
          >
            <FileSpreadsheet
              className={`w-4 h-4 ${isSheetConnected ? 'text-emerald-600' : 'text-white'}`}
            />
            <span className="hidden sm:inline">Sheet</span>
          </button>

          {userRole !== 'public' && (
            <NotificationCenter
              alerts={alerts}
              onAcknowledge={onAcknowledgeAlert}
              inverted
            />
          )}

          <button
            type="button"
            onClick={onLogout}
            className="w-10 h-10 flex items-center justify-center text-white bg-white/15 hover:bg-white/25 active:bg-white/30 backdrop-blur-md border border-white/30 rounded-full transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            title={userRole === 'public' ? 'Masuk ke Akun' : 'Keluar / Ganti Akun'}
            aria-label={userRole === 'public' ? 'Masuk' : 'Keluar'}
          >
            {userRole === 'public' ? (
              <LogIn className="w-4 h-4 text-white shrink-0" />
            ) : (
              <LogOut className="w-4 h-4 text-white shrink-0" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
