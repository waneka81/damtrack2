import React, { useEffect, useRef, useState } from 'react';
import { DeliveryTrip, DealerStop } from '../types/logistics';
import {
  Calendar,
  Clock,
  CheckCircle2,
  Check,
  Truck,
  FileSpreadsheet,
  ClipboardCheck,
  RotateCcw,
  Lock,
} from 'lucide-react';
import { formatDateDDMMMYY } from '../utils/formatDuration';
import {
  getTripMetrics,
  getTripSequentialLock,
  TripSequentialLock,
  TripStatusMetrics,
} from '../utils/deliveryStatus';

interface DashboardViewProps {
  trip: DeliveryTrip;
  armadaTrips?: DeliveryTrip[];
  userRole?: 'driver' | 'admin' | 'public';
  currentUser?: string;
  googleUser?: {
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
  } | null;
  onSelectDealer: (dealer: DealerStop, tripId?: string) => void;
  onOpenMap?: (tripId?: string) => void;
  onOpenDriverProfile: () => void;
  onOpenSheetsSync: () => void;
  onOpenWarehouseCheckout: (tripId?: string) => void;
  onResetSimulation?: (tripId?: string) => void;
}

function truncateDealerNameByWord(name: string, maxChars: number): string {
  const normalized = (name || '').trim().replace(/\s+/g, ' ');
  if (normalized.length <= maxChars) return normalized;

  const words = normalized.split(' ');
  let result = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${result} ${words[i]}`;
    if (candidate.length > maxChars) break;
    result = candidate;
  }
  return result;
}

function formatTripDate(dateStr?: string): {
  short: string;
  long: string;
  dateOnly: string;
} {
  if (!dateStr || dateStr === '-') {
    return {
      short: 'Belum ada tanggal',
      long: 'Belum ada tanggal',
      dateOnly: 'Belum ada tanggal',
    };
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) {
    const withoutWeekday = dateStr.replace(/^[A-Za-zÀ-ÿ]+,\s*/, '');
    return {
      short: dateStr,
      long: dateStr,
      dateOnly: withoutWeekday || dateStr,
    };
  }
  return {
    short: parsed.toLocaleDateString('id-ID', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }),
    long: parsed.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
    dateOnly: formatDateDDMMMYY(dateStr),
  };
}

const TRIP_CARD_THEMES = [
  {
    sectionBg:
      'bg-white/55 backdrop-blur-xl border-white/80 shadow-[0_8px_28px_rgba(15,23,42,0.055)]',
    headerBorder: 'border-slate-200/60',
    tripTag: 'text-slate-900',
    progressCard:
      'bg-white/70 backdrop-blur-xl border-white/85 shadow-[0_6px_22px_rgba(15,23,42,0.045)]',
    warehouseCard:
      'bg-sky-50/55 backdrop-blur-xl border-white/85 shadow-[0_6px_22px_rgba(15,23,42,0.045)]',
    warehouseDivider: 'border-slate-300/45',
    warehouseUnitBox: 'bg-white/75 backdrop-blur-md border-white/90',
    dealerCard:
      'bg-white/70 backdrop-blur-xl border-white/85 hover:bg-white/88 hover:border-sky-300/80',
    dealerCardActive:
      'bg-white/88 backdrop-blur-xl border-sky-400/80 ring-1 ring-sky-200/70',
  },
  {
    sectionBg:
      'bg-[#FAF8F4]/58 backdrop-blur-xl border-white/80 shadow-[0_8px_28px_rgba(15,23,42,0.055)]',
    headerBorder: 'border-stone-200/60',
    tripTag: 'text-stone-900',
    progressCard:
      'bg-white/72 backdrop-blur-xl border-white/85 shadow-[0_6px_22px_rgba(15,23,42,0.045)]',
    warehouseCard:
      'bg-amber-50/45 backdrop-blur-xl border-white/85 shadow-[0_6px_22px_rgba(15,23,42,0.045)]',
    warehouseDivider: 'border-stone-300/45',
    warehouseUnitBox: 'bg-white/75 backdrop-blur-md border-white/90',
    dealerCard:
      'bg-white/70 backdrop-blur-xl border-white/85 hover:bg-white/88 hover:border-stone-300',
    dealerCardActive:
      'bg-white/88 backdrop-blur-xl border-stone-400/80 ring-1 ring-stone-200/70',
  },
  {
    sectionBg:
      'bg-[#F1F8F5]/58 backdrop-blur-xl border-white/80 shadow-[0_8px_28px_rgba(15,23,42,0.055)]',
    headerBorder: 'border-emerald-200/50',
    tripTag: 'text-emerald-950',
    progressCard:
      'bg-white/72 backdrop-blur-xl border-white/85 shadow-[0_6px_22px_rgba(15,23,42,0.045)]',
    warehouseCard:
      'bg-emerald-50/45 backdrop-blur-xl border-white/85 shadow-[0_6px_22px_rgba(15,23,42,0.045)]',
    warehouseDivider: 'border-emerald-200/55',
    warehouseUnitBox: 'bg-white/75 backdrop-blur-md border-white/90',
    dealerCard:
      'bg-white/70 backdrop-blur-xl border-white/85 hover:bg-white/88 hover:border-emerald-300/80',
    dealerCardActive:
      'bg-white/88 backdrop-blur-xl border-emerald-400/80 ring-1 ring-emerald-200/70',
  },
  {
    sectionBg:
      'bg-[#F2F4FA]/58 backdrop-blur-xl border-white/80 shadow-[0_8px_28px_rgba(15,23,42,0.055)]',
    headerBorder: 'border-indigo-200/50',
    tripTag: 'text-indigo-950',
    progressCard:
      'bg-white/72 backdrop-blur-xl border-white/85 shadow-[0_6px_22px_rgba(15,23,42,0.045)]',
    warehouseCard:
      'bg-indigo-50/45 backdrop-blur-xl border-white/85 shadow-[0_6px_22px_rgba(15,23,42,0.045)]',
    warehouseDivider: 'border-indigo-200/55',
    warehouseUnitBox: 'bg-white/75 backdrop-blur-md border-white/90',
    dealerCard:
      'bg-white/70 backdrop-blur-xl border-white/85 hover:bg-white/88 hover:border-indigo-300/80',
    dealerCardActive:
      'bg-white/88 backdrop-blur-xl border-indigo-400/80 ring-1 ring-indigo-200/70',
  },
] as const;

type TripCardTheme = (typeof TRIP_CARD_THEMES)[number];

export const DashboardView: React.FC<DashboardViewProps> = ({
  trip,
  armadaTrips,
  userRole = 'driver',
  currentUser,
  googleUser,
  onSelectDealer,
  onOpenDriverProfile,
  onOpenSheetsSync,
  onOpenWarehouseCheckout,
  onResetSimulation,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const handleScrollToTrip = (targetTripId: string) => {
    const container = scrollContainerRef.current;
    const targetEl = document.getElementById(`trip-slide-${targetTripId}`);
    if (container && targetEl) {
      container.scrollTo({
        top: targetEl.offsetTop,
        behavior: 'smooth',
      });
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const currentTimeText = now.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const currentHour = now.getHours();
  const greetingText =
    currentHour >= 4 && currentHour < 11
      ? 'Selamat pagi'
      : currentHour >= 11 && currentHour < 15
      ? 'Selamat siang'
      : currentHour >= 15 && currentHour < 18
      ? 'Selamat sore'
      : 'Selamat malam';

  const tripsToRender =
    armadaTrips && armadaTrips.length > 0 ? armadaTrips : [trip];
  const hasMultipleTrips = tripsToRender.length > 1;

  const formattedDate = {
    short: now.toLocaleDateString('id-ID', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }),
    long: now.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
  };

  const driverDisplayName = (() => {
    const rawTripDriver = trip.driverName?.trim();
    if (
      rawTripDriver &&
      rawTripDriver !== '-' &&
      rawTripDriver.toLowerCase() !== 'belum ada data driver'
    ) {
      return rawTripDriver;
    }

    const rawCurrentUser = currentUser?.trim();
    if (
      rawCurrentUser &&
      rawCurrentUser !== '-' &&
      rawCurrentUser.toLowerCase() !== 'pengguna' &&
      rawCurrentUser.toLowerCase() !== 'pengguna google' &&
      rawCurrentUser.toLowerCase() !== 'belum ada data driver'
    ) {
      return rawCurrentUser;
    }

    const googleName = googleUser?.displayName?.trim();
    if (googleName) {
      return googleName;
    }

    if (googleUser?.email) {
      const emailPrefix = googleUser.email.split('@')[0]?.trim();
      if (emailPrefix) {
        return emailPrefix;
      }
    }

    return 'Driver';
  })();

  const driverInitials = driverDisplayName
    ? driverDisplayName
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .join('')
        .slice(0, 1)
        .toUpperCase()
    : 'D';

  const driverPhoto = trip.driverPhotoUrl || googleUser?.photoURL || null;

  const renderStatusSummary = (
    _targetTrip: DeliveryTrip,
    metrics: TripStatusMetrics
  ) => {
    const Icon =
      metrics.statusInfo.kind === 'completed'
        ? CheckCircle2
        : metrics.statusInfo.kind === 'empty'
        ? Clock
        : Truck;

    return (
      <div className="flex justify-center">
        <div className="inline-flex items-center justify-center gap-1.5 py-0.5 text-center">
          <span className="text-xs sm:text-sm font-bold text-slate-700">
            Status:
          </span>
          <span
            className={`inline-flex items-center gap-1 text-xs sm:text-sm font-bold ${metrics.statusInfo.textClass}`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{metrics.statusInfo.summaryText}</span>
          </span>
        </div>
      </div>
    );
  };

  const renderProgressBlock = (
    metrics: TripStatusMetrics,
    tripTheme: TripCardTheme
  ) => {
    const step1Done = metrics.isDeparted || metrics.isInTransit || metrics.isAllDelivered;
    const step2Active = metrics.isInTransit;
    const step2Done = metrics.isAllDelivered;
    const step3Done = metrics.isAllDelivered;

    const progressDotIndices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

    return (
      <div className={`w-full rounded-2xl border px-3.5 py-2.5 ${tripTheme.progressCard}`}>
        <div className="relative">
          {/* Connector track 1 -> 2 */}
          <div
            className="absolute top-[7.5px] left-[calc(16.666%+12px)] right-[calc(50%+12px)] flex items-center justify-between pointer-events-none"
            aria-hidden="true"
          >
            {progressDotIndices.map((dotIdx) => {
              const dotColor =
                step2Done || step2Active
                  ? 'bg-emerald-600'
                  : step1Done && dotIdx < 5
                  ? 'bg-amber-500'
                  : 'bg-slate-300/85';
              return (
                <span
                  key={dotIdx}
                  className={`w-[3px] h-[3px] rounded-full shrink-0 transition-colors duration-200 ${dotColor}`}
                />
              );
            })}
          </div>

          {/* Connector track 2 -> 3 */}
          <div
            className="absolute top-[7.5px] left-[calc(50%+12px)] right-[calc(16.666%+12px)] flex items-center justify-between pointer-events-none"
            aria-hidden="true"
          >
            {progressDotIndices.map((dotIdx) => {
              const dotColor = step3Done
                ? 'bg-emerald-600'
                : step2Active && dotIdx < 5
                ? 'bg-sky-600'
                : 'bg-slate-300/85';
              return (
                <span
                  key={dotIdx}
                  className={`w-[3px] h-[3px] rounded-full shrink-0 transition-colors duration-200 ${dotColor}`}
                />
              );
            })}
          </div>

          <div className="relative grid grid-cols-3 items-start">
            {/* Step 1: Departed */}
            <div className="flex flex-col items-center text-center">
              <div
                className={`w-[18px] h-[18px] rounded-full flex items-center justify-center transition-colors ${
                  step1Done
                    ? step3Done || step2Active
                      ? 'bg-emerald-700 text-white'
                      : 'bg-amber-600 text-white ring-[3px] ring-amber-100'
                    : 'bg-slate-200/85 text-slate-400'
                }`}
              >
                {step1Done ? (
                  <Check className="w-[11px] h-[11px]" strokeWidth={3} />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                )}
              </div>
              <span
                className={`mt-1 text-xs leading-tight ${
                  step1Done ? 'font-bold text-slate-900' : 'font-semibold text-slate-500'
                }`}
              >
                Departed
              </span>
            </div>

            {/* Step 2: Intransit */}
            <div className="flex flex-col items-center text-center">
              <div
                className={`w-[18px] h-[18px] rounded-full flex items-center justify-center transition-colors ${
                  step2Done
                    ? 'bg-emerald-700 text-white'
                    : step2Active
                    ? 'bg-sky-700 text-white ring-[3px] ring-sky-100'
                    : 'bg-slate-200/85 text-slate-500'
                }`}
              >
                {step2Done ? (
                  <Check className="w-[11px] h-[11px]" strokeWidth={3} />
                ) : step2Active ? (
                  <Truck className="w-[11px] h-[11px]" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                )}
              </div>
              <span
                className={`mt-1 text-xs leading-tight ${
                  step2Done
                    ? 'font-bold text-slate-900'
                    : step2Active
                    ? 'font-bold text-sky-800'
                    : 'font-semibold text-slate-500'
                }`}
              >
                Intransit
              </span>
            </div>

            {/* Step 3: Delivered */}
            <div className="flex flex-col items-center text-center">
              <div
                className={`w-[18px] h-[18px] rounded-full flex items-center justify-center transition-colors ${
                  step3Done
                    ? 'bg-emerald-700 text-white ring-[3px] ring-emerald-100'
                    : 'bg-slate-200/85 text-slate-500'
                }`}
              >
                {step3Done ? (
                  <Check className="w-[11px] h-[11px]" strokeWidth={3} />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                )}
              </div>
              <span
                className={`mt-1 text-xs leading-tight ${
                  step3Done ? 'font-bold text-slate-900' : 'font-semibold text-slate-500'
                }`}
              >
                Delivered
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  };



  const renderActionButtons = (
    targetTrip: DeliveryTrip,
    metrics: TripStatusMetrics,
    tripLock: TripSequentialLock
  ) => {
    const hasStops = targetTrip.stops.length > 0;
    const completedCount = metrics.completedStopsCount;
    const totalStops = targetTrip.stops.length;
    const nextStop = targetTrip.stops.find((s) => s.status !== 'completed') || targetTrip.stops[0];
    const showResetBtn = Boolean(onResetSimulation) && hasStops;
    const isSeqLocked = tripLock.isLocked;

    return (
      <div className="space-y-2.5 pt-1">
        {!hasStops ? (
          <div className="glass-panel rounded-2xl border border-dashed border-slate-300/90 p-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/12 border border-emerald-500/20 text-emerald-700 flex items-center justify-center mx-auto">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                Belum Ada Data Pengiriman dari Google Sheet
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                Hubungkan dan tarik jadwal pengiriman dari Google Sheet untuk menampilkan tombol aksi.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenSheetsSync}
              className="inline-flex items-center gap-2 min-h-[48px] px-5 py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm rounded-xl cursor-pointer transition-colors shadow-md"
            >
              <FileSpreadsheet className="w-5 h-5" />
              <span>Hubungkan &amp; Tarik Data Google Sheet</span>
            </button>
          </div>
        ) : (
          <div className="w-full flex-1 flex flex-col items-center justify-center gap-4 py-2">
            {/* Machined Outer Bezel & Recessed Button Socket */}
            <div className="tactile-push-bezel rounded-full p-2 sm:p-2.5 mx-auto">
              <div className="tactile-push-well rounded-full p-[3px]">
                <button
                  type="button"
                  onClick={() => {
                    if (isSeqLocked && tripLock.blockingTrip) {
                      handleScrollToTrip(tripLock.blockingTrip.id);
                      return;
                    }
                    if (!metrics.isDeparted) {
                      onOpenWarehouseCheckout(targetTrip.id);
                    } else if (!metrics.isAllDelivered && nextStop) {
                      onSelectDealer(nextStop, targetTrip.id);
                    } else {
                      onOpenDriverProfile();
                    }
                  }}
                  className={`tactile-push-btn relative w-40 h-40 sm:w-48 sm:h-48 rounded-full p-4 text-center cursor-pointer flex flex-col items-center justify-center text-white overflow-hidden select-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 ${
                    isSeqLocked
                      ? 'tactile-btn-slate focus-visible:ring-slate-500/50'
                      : !metrics.isDeparted
                      ? 'tactile-btn-crimson focus-visible:ring-[#B91C24]/50'
                      : metrics.isAllDelivered
                      ? 'tactile-btn-emerald focus-visible:ring-emerald-600/50'
                      : 'tactile-btn-sky focus-visible:ring-sky-600/50'
                  }`}
                >
                  {/* Specular upper cap gloss */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1.5 inset-x-4 h-[46%] rounded-t-full bg-gradient-to-b from-white/25 via-white/5 to-transparent"
                  />
                  {/* Inner precision chamfer groove */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-2 rounded-full border border-white/22 shadow-[inset_0_1px_1px_rgba(255,255,255,0.22)]"
                  />

                  <div className="relative z-10 flex flex-col items-center justify-center">
                    {isSeqLocked ? (
                      <>
                        <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-black/20 border border-white/20 shadow-[inset_0_1px_2px_rgba(0,0,0,0.22)] flex items-center justify-center mb-2">
                          <Lock className="w-6 h-6 sm:w-7 sm:h-7 text-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.3)]" />
                        </div>
                        <span className="text-[11px] sm:text-xs font-bold text-white/85 tracking-tight mb-0.5 drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]">
                          Trip Terkunci
                        </span>
                        <div className="text-sm sm:text-base font-extrabold text-white leading-tight tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">
                          <div>Selesaikan</div>
                          <div>Trip {tripLock.blockingTripNumber}</div>
                        </div>
                      </>
                    ) : !metrics.isDeparted ? (
                      <>
                        <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-black/15 border border-white/20 shadow-[inset_0_1px_2px_rgba(0,0,0,0.22)] flex items-center justify-center mb-2">
                          <Truck className="w-6 h-6 sm:w-7 sm:h-7 text-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.3)]" />
                        </div>
                        <div className="text-sm sm:text-base font-extrabold text-white leading-tight tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">
                          <div>Belum</div>
                          <div>Check Out</div>
                        </div>
                      </>
                    ) : metrics.isAllDelivered ? (
                      <>
                        <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-black/15 border border-white/20 shadow-[inset_0_1px_2px_rgba(0,0,0,0.22)] flex items-center justify-center mb-1.5">
                          <CheckCircle2 className="w-6 h-6 text-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.3)]" />
                        </div>
                        <span className="text-[11px] sm:text-xs font-bold tabular-nums text-white/90 tracking-tight mb-0.5 drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]">
                          {completedCount} / {totalStops} Selesai
                        </span>
                        <div className="text-sm sm:text-base font-extrabold text-white leading-tight tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">
                          <div>Serah Terima</div>
                          <div>Dealer</div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-black/15 border border-white/20 shadow-[inset_0_1px_2px_rgba(0,0,0,0.22)] flex items-center justify-center mb-1.5">
                          <ClipboardCheck className="w-6 h-6 text-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.3)]" />
                        </div>
                        <span className="text-[11px] sm:text-xs font-bold tabular-nums text-white/90 tracking-tight mb-0.5 drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]">
                          {completedCount} / {totalStops} Selesai
                        </span>
                        <div className="text-sm sm:text-base font-extrabold text-white leading-tight tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">
                          <div>Serah Terima</div>
                          <div>Dealer</div>
                        </div>
                      </>
                    )}
                  </div>
                </button>
              </div>
            </div>

            {isSeqLocked && tripLock.lockMessage && (
              <p className="text-xs font-semibold text-amber-800 text-center max-w-xs leading-snug">
                {tripLock.lockMessage}
              </p>
            )}

            {showResetBtn && (
              <button
                type="button"
                onClick={() => onResetSimulation?.(targetTrip.id)}
                title="Reset status & check out untuk simulasi ulang"
                aria-label="Reset status & check out"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-slate-300/90 bg-white/90 hover:bg-white text-[11px] font-bold text-slate-600 hover:text-slate-900 shadow-[0_2px_0_rgba(148,163,184,0.45),0_4px_10px_rgba(15,23,42,0.06)] active:translate-y-[1px] active:shadow-[0_1px_0_rgba(148,163,184,0.45)] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Reset Simulasi</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderTripSection = (
    targetTrip: DeliveryTrip,
    tripIndex: number,
    showTripHeader: boolean
  ) => {
    const metrics = getTripMetrics(targetTrip);
    const tripLock = getTripSequentialLock(targetTrip.id, tripsToRender);
    const tripTheme = TRIP_CARD_THEMES[tripIndex % TRIP_CARD_THEMES.length];

    return (
      <section
        key={targetTrip.id}
        id={`trip-section-${targetTrip.id}`}
        className="flex-1 flex flex-col space-y-2.5"
      >
        {showTripHeader && (
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70 min-w-0 flex-nowrap">
            <div
              className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100/85 border border-slate-200/80 shrink-0"
              role="tablist"
              aria-label="Pilih Trip"
            >
              {tripsToRender.map((item, idx) => {
                const isActive = idx === tripIndex;
                const itemMetrics = getTripMetrics(item);
                const itemLocked = getTripSequentialLock(item.id, tripsToRender).isLocked;
                const buttonToneClass = !itemMetrics.hasStops
                  ? isActive
                    ? 'bg-slate-700 text-white shadow-sm hover:bg-slate-800'
                    : 'bg-slate-200/70 text-slate-700 hover:bg-slate-700 hover:text-white'
                  : itemLocked
                  ? isActive
                    ? 'bg-slate-600 text-white shadow-sm hover:bg-slate-700'
                    : 'bg-slate-200/75 text-slate-600 hover:bg-slate-600 hover:text-white'
                  : !itemMetrics.isDeparted
                  ? isActive
                    ? 'bg-[#B91C24] text-white shadow-sm hover:bg-[#9E161D]'
                    : 'bg-[#B91C24]/12 text-[#B91C24] hover:bg-[#B91C24] hover:text-white'
                  : itemMetrics.isAllDelivered
                  ? isActive
                    ? 'bg-emerald-700 text-white shadow-sm hover:bg-emerald-800'
                    : 'bg-emerald-700/12 text-emerald-700 hover:bg-emerald-700 hover:text-white'
                  : isActive
                  ? 'bg-sky-700 text-white shadow-sm hover:bg-sky-800'
                  : 'bg-sky-700/12 text-sky-700 hover:bg-sky-700 hover:text-white';

                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleScrollToTrip(item.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] sm:text-xs font-bold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C24] ${buttonToneClass}`}
                  >
                    {itemLocked && <Lock className="w-3 h-3 shrink-0" />}
                    <span>{tripsToRender.length > 3 ? `T${idx + 1}` : `Trip ${idx + 1}`}</span>
                  </button>
                );
              })}
            </div>

            {targetTrip.date && targetTrip.date !== '-' && (
              <span className="text-xs font-semibold text-slate-600 whitespace-nowrap shrink-0 tabular-nums">
                {formatTripDate(targetTrip.date).dateOnly}
              </span>
            )}
          </div>
        )}

        {renderStatusSummary(targetTrip, metrics)}
        {renderProgressBlock(metrics, tripTheme)}
        <div className="flex-1 flex flex-col justify-center">
          {renderActionButtons(targetTrip, metrics, tripLock)}
        </div>
      </section>
    );
  };

  return (
    <div className="w-full flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Static Header: Date & Time Strip + Overlapping Driver Identity Card */}
      <div className="shrink-0 relative z-20">
        {/* Frosted Crimson Date & Time Strip */}
        <div className="w-full glass-header-bar pt-0 pb-6 px-3 sm:px-6 relative overflow-hidden">
          <div
            className="pointer-events-none absolute -top-10 right-12 w-44 h-44 rounded-full bg-white/10 blur-2xl"
            aria-hidden="true"
          />
          <div className="w-full max-w-6xl mx-auto flex justify-center relative z-10">
            <div className="inline-flex items-center justify-center gap-2.5 px-3.5 py-1 rounded-xl bg-slate-950/20 backdrop-blur-md border border-white/20 text-white text-xs font-medium whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-white/85 shrink-0" />
                <span className="sm:hidden">{formattedDate.short}</span>
                <span className="hidden sm:inline">{formattedDate.long}</span>
              </span>
              <span className="h-3.5 w-px bg-white/25 shrink-0" aria-hidden="true" />
              <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-white/95 tabular-nums">
                <Clock className="w-3.5 h-3.5 text-white/85 shrink-0" />
                <span>{currentTimeText} WIB</span>
              </span>
            </div>
          </div>
        </div>

        {/* Driver Identity Frosted Glass Card Overlapping Curved Band */}
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 -mt-4 pb-2 relative z-10">
          <div className="bg-white/98 backdrop-blur-md rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-2.5 shadow-md border border-slate-200/80">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={onOpenDriverProfile}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full overflow-hidden shrink-0 cursor-pointer hover:opacity-90 transition-opacity bg-slate-800 text-white font-display font-bold text-base flex items-center justify-center border-2 border-white shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C24]"
                title="Lihat Profil Pengemudi"
              >
                {driverPhoto ? (
                  <img
                    src={driverPhoto}
                    alt={driverDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-cover block"
                  />
                ) : (
                  <span>{driverInitials}</span>
                )}
              </button>

              <div className="min-w-0 flex-1 space-y-0.5">
                <h1 className="text-slate-900 text-sm sm:text-base leading-tight truncate">
                  <span className="italic font-medium text-slate-600">{greetingText},</span>{' '}
                  <button
                    type="button"
                    onClick={onOpenDriverProfile}
                    className="not-italic font-bold text-slate-900 hover:text-[#B91C24] transition-colors cursor-pointer inline p-0 m-0 bg-transparent text-left"
                    title="Lihat Profil Pengemudi"
                  >
                    {driverDisplayName}
                  </button>
                </h1>
                <div className="flex items-center gap-1.5 min-w-0 flex-nowrap overflow-hidden text-[11px] sm:text-xs text-slate-600">
                  <span className="font-mono font-bold text-slate-800 shrink-0 whitespace-nowrap tabular-nums">
                    {trip.vehiclePlate}
                  </span>
                  <span className="text-slate-300 shrink-0" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-medium truncate min-w-0 flex-1" title={trip.expeditionName}>
                    {trip.expeditionName}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Scrollable Trip Content Sections (1 full viewport per Trip) */}
      <div
        ref={scrollContainerRef}
        className={`relative w-full flex-1 min-h-0 overflow-y-auto ${
          hasMultipleTrips ? 'snap-y snap-mandatory scroll-smooth' : ''
        }`}
      >
        {tripsToRender.map((t, idx) => (
          <div
            key={t.id}
            id={`trip-slide-${t.id}`}
            className={`w-full max-w-6xl mx-auto px-3 sm:px-5 pt-1.5 pb-4 min-h-full flex flex-col ${
              hasMultipleTrips ? 'snap-start snap-always' : ''
            }`}
          >
            {renderTripSection(t, idx, hasMultipleTrips)}
          </div>
        ))}
      </div>
    </div>
  );
};
