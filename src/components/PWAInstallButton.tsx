import React, { useState } from 'react';
import { Download, Smartphone, Share, PlusSquare, MoreVertical, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, isMobileBrowser, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  // Automatically suppress when already launched as standalone fullscreen PWA
  if (isInstalled) {
    return null;
  }

  // Only show when natively installable OR on a mobile browser where home-screen guide applies
  if (!isInstallable && !isIOS && !isMobileBrowser) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuideModal(true);
  };

  const triggerButton =
    variant === 'card' ? (
      <button
        type="button"
        onClick={handleClick}
        className="w-full py-2.5 px-3.5 glass-subsurface hover:bg-white/80 text-slate-800 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C24]"
      >
        <Smartphone className="w-4 h-4 text-[#B91C24] shrink-0" />
        <span>
          {isInstallable
            ? 'Pasang di HP (Layar Penuh Tanpa URL)'
            : 'Cara Buka Layar Penuh di HP'}
        </span>
      </button>
    ) : (
      <button
        type="button"
        onClick={handleClick}
        className="flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] px-2.5 sm:px-3 rounded-full text-xs font-bold bg-white/15 text-white hover:bg-white/25 border border-white/30 backdrop-blur-md transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        title="Pasang Aplikasi ke Layar Utama (Layar Penuh)"
        aria-label="Pasang Aplikasi ke Layar Utama"
      >
        <Download className="w-4 h-4 text-white shrink-0" />
        <span className="hidden sm:inline">Pasang</span>
      </button>
    );

  return (
    <>
      {triggerButton}

      {showGuideModal && (
        <div className="fixed inset-0 z-[2600] flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-sm">
          <div className="fixed inset-0" onClick={() => setShowGuideModal(false)} />

          <div className="relative z-10 w-full max-w-sm glass-modal rounded-3xl overflow-hidden animate-in zoom-in-95 duration-150 text-slate-900">
            <div className="px-4 py-3.5 glass-header-bar text-white flex items-center justify-between border-b border-white/15">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 shrink-0" />
                <h3 className="font-bold text-sm">Buka Tanpa Address Bar di HP</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1 text-white/80 hover:text-white rounded-lg cursor-pointer"
                aria-label="Tutup panduan instalasi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs text-slate-700 leading-relaxed">
              <p>
                Agar <strong>DAMTrack Express</strong> terbuka <strong>layar penuh</strong> tanpa menampilkan kolom alamat web setiap kali dibuka:
              </p>

              {isIOS ? (
                <div className="glass-subsurface rounded-2xl p-3 space-y-2 text-slate-800">
                  <p className="font-bold text-slate-900">Panduan iPhone / iPad (Safari):</p>
                  <ol className="list-decimal pl-4 space-y-1.5">
                    <li>
                      Ketuk tombol <span className="inline-flex items-center gap-1 font-semibold text-slate-900"><Share className="w-3.5 h-3.5 text-sky-600" /> Bagikan (Share)</span> di bilah bawah Safari.
                    </li>
                    <li>
                      Gulir ke bawah lalu pilih <span className="inline-flex items-center gap-1 font-semibold text-slate-900"><PlusSquare className="w-3.5 h-3.5 text-[#B91C24]" /> Tambah ke Layar Utama</span>.
                    </li>
                    <li>
                      Ketuk <strong>Tambah</strong>, lalu buka aplikasi langsung dari ikon di layar utama HP Anda.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="glass-subsurface rounded-2xl p-3 space-y-2 text-slate-800">
                  <p className="font-bold text-slate-900">Panduan Android (Chrome):</p>
                  <ol className="list-decimal pl-4 space-y-1.5">
                    <li>
                      Ketuk ikon <span className="inline-flex items-center gap-0.5 font-semibold text-slate-900"><MoreVertical className="w-3.5 h-3.5" /> Menu</span> di kanan atas Chrome.
                    </li>
                    <li>
                      Pilih <strong>Tambahkan ke layar utama</strong> atau <strong>Instal aplikasi</strong>.
                    </li>
                    <li>
                      Buka DAMTrack dari ikon di layar utama HP agar tampil penuh tanpa address bar.
                    </li>
                  </ol>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs cursor-pointer transition-colors"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
