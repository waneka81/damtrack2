import React from 'react';
import { User } from 'firebase/auth';
import { DeliveryTrip } from '../types/logistics';
import { ArrowLeft, Phone, FileSpreadsheet, Truck, Motorbike, CheckCircle2, Clock } from 'lucide-react';
import { formatDateDDMMMYY } from '../utils/formatDuration';

interface DriverProfileViewProps {
  activeTrip: DeliveryTrip;
  allTrips: DeliveryTrip[];
  currentUser?: string;
  googleUser: User | null;
  onBack: () => void;
  onOpenSheetsSync: () => void;
}

function formatShortSjDate(rawDate?: string): string {
  return formatDateDDMMMYY(rawDate);
}

function getTripDeliveryStatus(trip: DeliveryTrip): {
  label: 'Selesai' | 'Intransit' | 'Waiting';
  textClass: string;
  kind: 'done' | 'transit' | 'wait';
} {
  const hasStops = trip.stops.length > 0;
  const isAllCompleted = hasStops && trip.stops.every((s) => s.status === 'completed');
  const hasStartedStop = hasStops && trip.stops.some((s) => s.status !== 'pending');
  const isDeparted = trip.originDepo?.status === 'departed';

  if (isAllCompleted) {
    return {
      label: 'Selesai',
      textClass: 'text-emerald-700',
      kind: 'done',
    };
  }
  if (hasStartedStop || isDeparted) {
    return {
      label: 'Intransit',
      textClass: 'text-sky-700',
      kind: 'transit',
    };
  }
  return {
    label: 'Waiting',
    textClass: 'text-slate-600',
    kind: 'wait',
  };
}

export const DriverProfileView: React.FC<DriverProfileViewProps> = ({
  activeTrip,
  allTrips: rawTrips,
  currentUser,
  googleUser,
  onBack,
  onOpenSheetsSync,
}) => {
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

      {/* Ringkasan Pengiriman Driver */}
      <div className="glass-panel rounded-3xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200/55 flex items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
            Rekap Pengiriman Driver
          </h2>
          <button
            type="button"
            onClick={onOpenSheetsSync}
            className="text-xs font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl hover:bg-white/60 transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Sinkronkan</span>
          </button>
        </div>

        {driverTrips.length === 0 ? (
          <div className="p-6 text-center space-y-3 text-sm text-slate-600">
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
          <div className="divide-y divide-slate-200/50">
            {driverTrips.map((t) => {
              const rawSjDate =
                t.stops.find((s) => s.suratJalanDate && s.suratJalanDate !== '-')
                  ?.suratJalanDate || t.date;
              const sjDateText = formatShortSjDate(rawSjDate);
              const sjNumberText =
                (t.tripCode && t.tripCode !== '-' ? t.tripCode : t.stops[0]?.suratJalanNo) || '-';
              const tripStatus = getTripDeliveryStatus(t);

              return (
                <div
                  key={t.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-sm hover:bg-white/40 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 min-w-0 flex-nowrap overflow-hidden text-xs sm:text-[13px]">
                      <span className="font-semibold text-slate-800 shrink-0 whitespace-nowrap tabular-nums">
                        {sjDateText}
                      </span>
                      <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
                      <span className="font-mono font-bold text-[#B91C24] truncate min-w-0">
                        {sjNumberText}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 min-w-0 text-xs text-slate-600 flex-nowrap overflow-hidden">
                      <span className="font-mono font-semibold text-slate-700 shrink-0 whitespace-nowrap">
                        {t.vehiclePlate}
                      </span>
                      <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
                      <span className="font-medium text-slate-600 shrink-0 whitespace-nowrap tabular-nums">
                        {t.stops.length} Dealer
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0 flex flex-col items-end gap-1">
                    <div className="inline-flex items-center gap-1.5 text-slate-900 font-bold tabular-nums text-xs whitespace-nowrap">
                      <Motorbike className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                      <span>{t.actualLoad} Unit</span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap ${tripStatus.textClass}`}
                    >
                      {tripStatus.kind === 'done' ? (
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                      ) : tripStatus.kind === 'transit' ? (
                        <Truck className="w-3 h-3 shrink-0" />
                      ) : (
                        <Clock className="w-3 h-3 shrink-0" />
                      )}
                      <span>{tripStatus.label}</span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
