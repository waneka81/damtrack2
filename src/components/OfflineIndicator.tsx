import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-4 z-[2800] flex items-center gap-2 rounded-2xl bg-amber-600/95 backdrop-blur-xl border border-amber-300/40 px-3.5 py-2 text-xs font-bold text-white shadow-[0_10px_28px_rgba(180,83,9,0.3)]"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Mode Offline — Data tersimpan tetap tampil</span>
    </div>
  );
};
