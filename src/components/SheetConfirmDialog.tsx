import React from 'react';
import { AlertTriangle, FileSpreadsheet, X, Check } from 'lucide-react';

export interface SheetConfirmPayload {
  title: string;
  description: string;
  targetName: string;
  details: string[];
  confirmLabel?: string;
  isLoading?: boolean;
}

interface SheetConfirmDialogProps {
  payload: SheetConfirmPayload | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export const SheetConfirmDialog: React.FC<SheetConfirmDialogProps> = ({
  payload,
  onConfirm,
  onCancel,
}) => {
  if (!payload) return null;

  return (
    <div className="fixed inset-0 z-[2600] flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-sm">
      <div
        className="fixed inset-0"
        onClick={() => {
          if (!payload.isLoading) onCancel();
        }}
      />
      <div className="relative z-10 w-full max-w-md glass-modal rounded-3xl overflow-hidden animate-in zoom-in-95 duration-150">
        <div className="bg-slate-900/90 backdrop-blur-xl text-white px-4 py-3.5 flex items-center justify-between border-b border-white/15">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <h3 className="font-bold text-xs sm:text-sm">{payload.title}</h3>
          </div>
          {!payload.isLoading && (
            <button
              type="button"
              onClick={onCancel}
              className="p-1 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-4 space-y-3 text-xs">
          <p className="text-slate-700 leading-relaxed font-medium">
            {payload.description}
          </p>

          <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-2xl p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-emerald-950">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
              <span className="truncate">{payload.targetName}</span>
            </div>
            <ul className="space-y-1 text-[11px] text-emerald-900 pl-1">
              {payload.details.map((item, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <span className="text-emerald-700 font-bold">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/55">
            <button
              type="button"
              onClick={onCancel}
              disabled={payload.isLoading}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white/80 hover:bg-white border border-slate-200/80 transition-colors cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={payload.isLoading}
              className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                {payload.isLoading
                  ? 'Memproses...'
                  : payload.confirmLabel || 'Konfirmasi & Perbarui'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
