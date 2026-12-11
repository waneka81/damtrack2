import React from 'react';
import { Home, FileText, Map as MapIcon, Truck, User, Search } from 'lucide-react';
import { UserRole } from '../types/logistics';

interface FloatingBottomNavProps {
  currentTab: 'dashboard' | 'detail' | 'map' | 'fleet' | 'profile' | 'public';
  userRole: UserRole;
  onNavigate: (tab: 'dashboard' | 'detail' | 'map' | 'fleet' | 'profile' | 'public') => void;
}

export const FloatingBottomNav: React.FC<FloatingBottomNavProps> = ({
  currentTab,
  userRole,
  onNavigate,
}) => {
  const navItems =
    userRole === 'public'
      ? [
          {
            id: 'public' as const,
            label: 'Lacak',
            icon: Search,
            isActive: currentTab === 'public',
          },
          {
            id: 'map' as const,
            label: 'Peta',
            icon: MapIcon,
            isActive: currentTab === 'map',
          },
        ]
      : [
          {
            id: 'dashboard' as const,
            label: 'Beranda',
            icon: Home,
            isActive: currentTab === 'dashboard',
          },
          {
            id: 'detail' as const,
            label: 'Detail',
            icon: FileText,
            isActive: currentTab === 'detail',
          },
          {
            id: 'map' as const,
            label: 'Peta',
            icon: MapIcon,
            isActive: currentTab === 'map',
          },
          ...(userRole === 'admin'
            ? [
                {
                  id: 'fleet' as const,
                  label: 'Truk',
                  icon: Truck,
                  isActive: currentTab === 'fleet',
                },
              ]
            : []),
          {
            id: 'profile' as const,
            label: 'Profil',
            icon: User,
            isActive: currentTab === 'profile',
          },
          {
            id: 'public' as const,
            label: 'Lacak',
            icon: Search,
            isActive: currentTab === 'public',
          },
        ];

  const gridColsClass =
    navItems.length === 2
      ? 'grid-cols-2'
      : navItems.length === 4
      ? 'grid-cols-4'
      : navItems.length === 5
      ? 'grid-cols-5'
      : 'grid-cols-6';

  return (
    <div className="shrink-0 w-full flex flex-col z-[1000]">
      <div className="text-center py-1 bg-white/50 backdrop-blur-sm border-t border-slate-200/60 text-[10px] font-semibold text-slate-500 tracking-wider">
        damtrack ver 1.0
      </div>
      <nav
        role="navigation"
        aria-label="Navigasi Menu Bawah"
        className="w-full glass-bottom-nav rounded-t-2xl sm:rounded-none select-none pb-[env(safe-area-inset-bottom)]"
      >
        <div className={`w-full max-w-6xl mx-auto grid ${gridColsClass} h-16 px-1.5 sm:px-6 gap-1`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.isActive;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[48px] my-1.5 rounded-2xl cursor-pointer transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C24] ${
                  active
                    ? 'bg-[#B91C24]/10 border border-[#B91C24]/20 text-[#B91C24] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
                    : 'border border-transparent text-slate-500 hover:text-slate-900 hover:bg-white/60'
                }`}
                title={`Buka Menu ${item.label}`}
              >
                <span
                  className={`absolute top-0 h-[3px] w-9 rounded-b-full transition-opacity duration-150 ${
                    active ? 'bg-[#B91C24] opacity-100' : 'opacity-0'
                  }`}
                />
                <Icon
                  className={`w-[21px] h-[21px] transition-colors ${
                    active ? 'text-[#B91C24]' : 'text-slate-500'
                  }`}
                  strokeWidth={active ? 2.25 : 1.8}
                />
                <span
                  className={`text-[11px] leading-none tracking-tight whitespace-nowrap transition-colors ${
                    active ? 'font-bold text-[#B91C24]' : 'font-medium text-slate-600'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
