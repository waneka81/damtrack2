import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { DeliveryTrip, DealerStop } from '../types/logistics';
import {
  ArrowLeft,
  Phone,
  FileSpreadsheet,
  Truck,
  Motorbike,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronRight,
  Lock,
} from 'lucide-react';
import { formatDateDDMMMYY } from '../utils/formatDuration';
import { getTripMetrics, getDealerStopStatus, getTripSequentialLock } from '../utils/deliveryStatus';

interface DriverProfileViewProps {
  activeTrip: DeliveryTrip;
  allTrips: DeliveryTrip[];
  currentUser?: string;
  googleUser: User | null;
  expandedTrips?: Record<string, boolean>;
  onToggleTripExpanded?: (tripId: string) => void;
  onSelectDealer?: (dealer: DealerStop, tripId?: string) => void;
  onBack: () => void;
  onOpenSheetsSync: () => void;
}

function formatShortSjDate(rawDate?: string): string {
  return formatDateDDMMMYY(rawDate);
}

export const DriverProfileView: React.FC<DriverProfileViewProps> = ({
  activeTrip,
  allTrips: rawTrips,
  currentUser,
  googleUser,
  expandedTrips: controlledExpandedTrips,
  onToggleTripExpanded,
  onSelectDealer,
  onBack,
  onOpenSheetsSync,
}) => {
  const [localExpandedTrips, setLocalExpandedTrips] = useState<Record<string, boolean>>({});
  const expandedTrips = controlledExpandedTrips ?? localExpandedTrips;

  const toggleTripExpanded = (tripId: string) => {
    if (onToggleTripExpanded) {
      onToggleTripExpanded(tripId);
      return;
    }
    setLocalExpandedTrips((prev) => ({
      ...prev,
      [tripId]: !prev[tripId],
    }));
  };
  const normalizedDriver = activeTrip.driverName?.trim().toLowerCase() || '';
  const normalizedPlate = activeTrip.vehiclePlate?.trim().toLowerCase() || '';
  const hasValidDriver =
    Boolean(normalizedDriver) &&
    normalizedDriver !== '-' &&
    normalizedDriver !== 'belum ada data driver';
  const hasValidPlate = Boolean(normalizedPlate) && normalizedPlate !== '-';

  const driverTrips = rawTrips.filter((t) => {
    if (t.stops.length === 0) return false;
    if (hasValidPlate && t.vehiclePlate.trim().toLowerCase() === normalizedPlate) {
      return true;
    }
    if (hasValidDriver && t.driverName.trim().toLowerCase() === normalizedDriver) {
      return true;
    }
    return t.id === activeTrip.id;
  });

  const totalStops = driverTrips.reduce((sum, t) => sum + t.stops.length, 0);
  const completedStops = driverTrips.reduce(
    (sum, t) => sum + t.stops.filter((s) => s.status === 'completed').length,
    0
  );
  const totalUnits = driverTrips.reduce((sum, t) => sum + t.actualLoad, 0);
  const deliveredUnits = driverTrips.reduce(
    (sum, t) =>
      sum +
      t.stops
        .filter((s) => s.status === 'completed')
        .reduce((uSum, s) => uSum + s.qtyUnit, 0),
    0
  );

  const displayName =
    (activeTrip.driverName &&
    activeTrip.driverName !== 'Belum ada data driver' &&
    activeTrip.driverName !== '-'
      ? activeTrip.driverName
      : googleUser?.displayName ||
        (currentUser && currentUser !== 'Pengguna' && currentUser !== 'Pengguna Google' ? currentUser : '')) ||
    'Belum ada data driver';

  const initials = displayName
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 1)
    .toUpperCase();

  return (
    <div className="w-full max-w-6xl mx-auto px-3.5 sm:px-6 py-3.5 sm:py-5 space-y-3.5 sm:space-y-4 overflow-x-hidden">
      {/* Top Bar */}
      <div className="flex items-center justify-between pb-2 border-b border-white/70">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-bold text-slate-700 hover:text-slate-900 cursor-pointer min-h-[40px] px-2.5 -ml-2.5 rounded-xl hover:bg-white/60 transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-[#B91C24]" />
          <span>Kembali</span>
        </button>

        <span className="text-xs font-mono font-bold text-slate-600 tabular-nums">
          {activeTrip.tripCode !== '-' ? activeTrip.tripCode : 'Profil Driver'}
        </span>
      </div>

      {/* Profile Frosted Glass Card */}
      <div className="glass-panel-strong rounded-3xl p-4 sm:p-5">
        <div className="flex items-center gap-3.5 sm:gap-4">
          <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-full overflow-hidden shrink-0 border-2 border-white shadow-sm bg-slate-800 text-white font-extrabold text-lg flex items-center justify-center aspect-square">
            {googleUser?.photoURL ? (
              <img
                src={googleUser.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-full object-cover aspect-square block"
              />
            ) : (
              <span>{initials || 'D'}</span>
            )}
          </div>
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5 sm:gap-2 min-w-0 flex-nowrap overflow-hidden">
              <h1 className="text-[15px] sm:text-xl font-extrabold text-slate-900 truncate leading-tight shrink-0 max-w-[55%] sm:max-w-[60%]">
                {displayName}
              </h1>
              {googleUser?.email && (
                <>
                  <span className="text-slate-300 shrink-0 text-xs sm:text-sm" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[11px] sm:text-sm text-emerald-700 font-semibold truncate min-w-0 leading-tight">
                    {googleUser.email}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm pt-0.5 text-slate-700">
              <span className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900 text-xs shrink-0 whitespace-nowrap leading-snug">
                <Truck className="w-3.5 h-3.5 text-[#B91C24] shrink-0" />
                <span>{activeTrip.vehiclePlate}</span>
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-slate-600 font-medium truncate">
                {activeTrip.expeditionName}
              </span>
            </div>

            <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-mono text-slate-700 shrink-0 whitespace-nowrap tabular-nums">
                <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{activeTrip.driverPhone}</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Stats Strip (Single Row 4 Columns) */}
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5">
        <div className="glass-panel px-2.5 py-2.5 sm:p-3.5 rounded-2xl min-w-0">
          <span className="text-slate-500 block text-[10px] sm:text-xs font-semibold tracking-tight sm:tracking-normal truncate leading-tight">
            Trip Aktif
          </span>
          <span className="text-[13px] sm:text-lg font-bold text-slate-900 tabular-nums mt-0.5 sm:mt-1 block leading-tight whitespace-nowrap truncate">
            {driverTrips.length} Trip
          </span>
        </div>

        <div className="glass-panel px-2.5 py-2.5 sm:p-3.5 rounded-2xl min-w-0">
          <span className="text-slate-500 block text-[10px] sm:text-xs font-semibold tracking-tight sm:tracking-normal truncate leading-tight">
            Dealer Selesai
          </span>
          <span className="text-[13px] sm:text-lg font-bold text-emerald-700 tabular-nums mt-0.5 sm:mt-1 block leading-tight whitespace-nowrap truncate">
            {completedStops}/{totalStops}
          </span>
        </div>

        <div className="glass-panel px-2.5 py-2.5 sm:p-3.5 rounded-2xl min-w-0">
          <span className="text-slate-500 block text-[10px] sm:text-xs font-semibold tracking-tight sm:tracking-normal truncate leading-tight">
            Unit Terkirim
          </span>
          <span className="text-[13px] sm:text-lg font-bold text-sky-700 tabular-nums mt-0.5 sm:mt-1 block leading-tight whitespace-nowrap truncate">
            {deliveredUnits}/{totalUnits}
          </span>
        </div>

        <div className="glass-panel px-2.5 py-2.5 sm:p-3.5 rounded-2xl min-w-0">
          <span className="text-slate-500 block text-[10px] sm:text-xs font-semibold tracking-tight sm:tracking-normal truncate leading-tight">
            Gudang Aktif
          </span>
          <span className="text-[12px] sm:text-base font-bold text-slate-900 tabular-nums mt-0.5 sm:mt-1 block leading-tight truncate">
            {activeTrip.originDepo.name}
          </span>
          <span className="text-[10px] sm:text-[11px] text-slate-500 block truncate mt-0.5 leading-tight tabular-nums">
            {activeTrip.originDepo.departureTime}
          </span>
        </div>
      </div>

      {/* Rekap Pengiriman Driver */}
      <div className="space-y-3">
        <div className="px-1 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
              Rekap Pengiriman Driver
            </h2>
            {driverTrips.length > 0 && (
              <p className="text-[11px] sm:text-xs text-slate-500">
                Ketuk kartu trip untuk melihat rincian dealer dan surat jalan
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onOpenSheetsSync}
            className="text-xs font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/65 hover:bg-white border border-white/80 shadow-xs transition-colors shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Sinkronkan</span>
          </button>
        </div>

        {driverTrips.length === 0 ? (
          <div className="glass-panel rounded-2xl p-6 text-center space-y-3 text-sm text-slate-600">
            <p>Belum ada data pengiriman untuk driver ini.</p>
            <button
              type="button"
              onClick={onOpenSheetsSync}
              className="min-h-[42px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm rounded-xl cursor-pointer transition-colors"
            >
              Hubungkan Google Sheet
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {driverTrips.map((t, tripIdx) => {
              const rawSjDate =
                t.stops.find((s) => s.suratJalanDate && s.suratJalanDate !== '-')
                  ?.suratJalanDate || t.date;
              const sjDateText = formatShortSjDate(rawSjDate);
              const sjNumberText =
                (t.tripCode && t.tripCode !== '-' ? t.tripCode : t.stops[0]?.suratJalanNo) || '-';
              const tripMetrics = getTripMetrics(t);
              const tripLock = getTripSequentialLock(t.id, driverTrips);
              const tripStatus = tripMetrics.statusInfo;
              const completedInTrip = tripMetrics.completedStopsCount;
              const isExpanded = Boolean(expandedTrips[t.id]);

              return (
                <div
                  key={t.id}
                  className={`glass-panel rounded-2xl overflow-hidden transition-all ${
                    isExpanded
                      ? 'ring-1 ring-slate-300/90 shadow-[0_12px_30px_rgba(15,23,42,0.08)]'
                      : 'hover:shadow-[0_10px_26px_rgba(15,23,42,0.075)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleTripExpanded(t.id)}
                    aria-expanded={isExpanded}
                    className={`w-full text-left px-4 py-3.5 flex flex-col gap-1.5 text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#B91C24] ${
                      isExpanded ? 'bg-white/65' : 'hover:bg-white/45'
                    }`}
                  >
                    {/* Baris 1: Trip, Tanggal, No. SJ, Unit, & Chevron */}
                    <div className="flex items-center justify-between gap-2.5 w-full min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1 flex-nowrap overflow-hidden text-xs sm:text-[13px]">
                        <span className="font-extrabold text-slate-900 shrink-0 whitespace-nowrap">
                          Trip {tripIdx + 1}
                        </span>
                        <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
                        <span className="font-semibold text-slate-700 shrink-0 whitespace-nowrap tabular-nums">
                          {sjDateText}
                        </span>
                        <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
                        <span className="font-mono font-bold text-[#B91C24] truncate min-w-0">
                          {sjNumberText}
                        </span>
                      </div>

                      <div className="shrink-0 flex items-center gap-2">
                        <div className="inline-flex items-center gap-1 text-slate-900 font-bold tabular-nums text-xs whitespace-nowrap">
                          <Motorbike className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                          <span>{t.actualLoad} Unit</span>
                        </div>
                        <span
                          className={`w-7 h-7 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                            isExpanded
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white/75 border-slate-200/80 text-slate-500'
                          }`}
                          aria-hidden="true"
                        >
                          <ChevronDown
                            className={`w-4 h-4 transition-transform duration-150 ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </span>
                      </div>
                    </div>

                    {/* Baris 2: Plat Nomor & Dealer Selesai */}
                    <div className="flex items-center gap-1.5 min-w-0 text-xs text-slate-600 flex-nowrap overflow-hidden">
                      <span className="font-mono font-semibold text-slate-700 shrink-0 whitespace-nowrap">
                        {t.vehiclePlate}
                      </span>
                      <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
                      <span className="font-medium text-slate-600 truncate tabular-nums">
                        {completedInTrip}/{t.stops.length} Dealer Selesai
                      </span>
                    </div>

                    {/* Baris 3: Status Pengiriman */}
                    <div className="flex items-center justify-between gap-2 w-full">
                      {tripLock.isLocked ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 truncate">
                          <Lock className="w-3 h-3 shrink-0" />
                          <span className="truncate">Menunggu Trip {tripLock.blockingTripNumber} selesai</span>
                        </span>
                      ) : (
                        <span />
                      )}
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap shrink-0 ${tripStatus.textClass}`}
                      >
                        {tripStatus.kind === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : tripStatus.kind === 'in_transit' || tripStatus.kind === 'not_departed' ? (
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{tripStatus.label}</span>
                      </span>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="bg-white/55 border-t border-slate-200/65 px-3 sm:px-4 py-2.5">
                      {/* Desktop Column Header */}
                      <div className="hidden sm:grid sm:grid-cols-[minmax(0,1.6fr)_minmax(120px,1fr)_88px_150px] gap-3 px-2 pb-1.5 mb-1 border-b border-slate-200/60 text-[11px] font-semibold text-slate-500">
                        <span>Dealer</span>
                        <span>No. SJ</span>
                        <span className="text-right">Jumlah Unit</span>
                        <span className="text-right">Status SJ</span>
                      </div>

                      <div className="divide-y divide-slate-200/50">
                        {t.stops.map((stop, stopIdx) => {
                          const sjStatus = getDealerStopStatus(stop, t);
                          const hasSj = stop.suratJalanNo && stop.suratJalanNo !== '-';

                          return (
                            <button
                              key={stop.id}
                              type="button"
                              onClick={() => onSelectDealer?.(stop, t.id)}
                              className="group w-full text-left px-2 py-2.5 min-h-[44px] rounded-xl hover:bg-white/85 active:bg-white grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.6fr)_minmax(120px,1fr)_88px_150px] items-center gap-x-3 gap-y-0.5 text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C24]"
                              title={`Buka detail pengiriman ${stop.dealerName}`}
                            >
                              {/* Dealer Name */}
                              <div className="min-w-0 font-bold text-slate-900 group-hover:text-[#B91C24] transition-colors truncate">
                                <span className="text-slate-400 font-mono font-semibold mr-1.5 tabular-nums">
                                  {stopIdx + 1}.
                                </span>
                                <span>{stop.dealerName}</span>
                              </div>

                              {/* Desktop No. SJ */}
                              <div className="hidden sm:block min-w-0 font-mono font-semibold text-slate-700 truncate tabular-nums">
                                {hasSj ? stop.suratJalanNo : '-'}
                              </div>

                              {/* Jumlah Unit (Right on Mobile & Col 3 on Desktop) */}
                              <div className="text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                {stop.qtyUnit} Unit
                              </div>

                              {/* Mobile No. SJ */}
                              <div className="sm:hidden min-w-0 font-mono text-[11px] font-medium text-slate-600 truncate tabular-nums">
                                SJ: {hasSj ? stop.suratJalanNo : '-'}
                              </div>

                              {/* Status masing-masing SJ + Chevron affordance */}
                              <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 text-[11px] font-bold ${sjStatus.textClass}`}
                                >
                                  {sjStatus.kind === 'completed' ? (
                                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                                  ) : sjStatus.kind === 'in_transit' || sjStatus.kind === 'not_departed' ? (
                                    <Truck className="w-3 h-3 shrink-0" />
                                  ) : (
                                    <Clock className="w-3 h-3 shrink-0" />
                                  )}
                                  <span>{sjStatus.label}</span>
                                </span>
                                <ChevronRight
                                  className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#B91C24] group-hover:translate-x-0.5 transition-all shrink-0"
                                  aria-hidden="true"
                                />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
