import React, { useState } from 'react';
import { RouteAlert } from '../types/logistics';
import { Bell, AlertTriangle, AlertCircle, Info, Check, X } from 'lucide-react';

interface NotificationCenterProps {
  alerts: RouteAlert[];
  onAcknowledge: (id: string) => void;
  inverted?: boolean;
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  alerts,
  onAcknowledge,
  inverted = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const unreadCount = alerts.filter((a) => !a.acknowledged).length;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`relative min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center transition-colors cursor-pointer backdrop-blur-md ${
          inverted
            ? 'text-white bg-white/15 hover:bg-white/25 border border-white/25'
            : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
        }`}
        title="Pusat Notifikasi"
        aria-label="Pusat Notifikasi"
      >
        <Bell className="w-5 h-5" strokeWidth={2} />
        {unreadCount > 0 && (
          <span
            className={`absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums ${
              inverted ? 'bg-white text-[#B91C24] shadow-xs' : 'bg-[#B91C24] text-white'
            }`}
          >
            {unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center p-3 sm:p-4 bg-slate-950/45 backdrop-blur-sm">
          <div className="fixed inset-0" onClick={() => setIsOpen(false)} />

          <div className="relative w-full max-w-lg max-h-[85vh] glass-modal rounded-3xl overflow-hidden flex flex-col z-10 animate-in zoom-in-95 duration-150">
            <div className="p-4 bg-slate-900/90 backdrop-blur-xl text-white flex items-center justify-between shrink-0 border-b border-white/15">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="font-bold text-sm tracking-tight">Notifikasi Pengiriman</span>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-slate-300 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Tutup notifikasi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200/55 min-h-0">
              {alerts.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-600">
                  Tidak ada notifikasi pengiriman saat ini.
                </div>
              ) : (
                alerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`p-4 transition-colors ${
                      !alert.acknowledged ? 'bg-amber-500/[0.06]' : 'bg-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        {alert.severity === 'urgent' ? (
                          <AlertCircle className="w-4 h-4 text-[#B91C24] shrink-0 mt-0.5" />
                        ) : alert.severity === 'warning' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        ) : (
                          <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">{alert.title}</h4>
                          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                            {alert.message}
                          </p>
                          <div className="flex items-center gap-2 mt-2 text-xs text-slate-500 font-mono tabular-nums">
                            <span>{alert.timestamp}</span>
                            <span>·</span>
                            <span className="text-slate-800 font-bold">{alert.plateNumber}</span>
                            {alert.delayMinutes > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-amber-700 font-bold">
                                  +{alert.delayMinutes} Menit
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {!alert.acknowledged ? (
                        <button
                          type="button"
                          onClick={() => onAcknowledge(alert.id)}
                          className="px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white border border-slate-200/80 text-slate-700 text-xs font-semibold shrink-0 cursor-pointer flex items-center gap-1"
                          title="Tandai Sudah Dibaca"
                        >
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                          <span>OK</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 shrink-0">Dibaca</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
