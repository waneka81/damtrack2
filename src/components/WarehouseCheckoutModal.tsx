import React, { useState, useEffect, useCallback } from 'react';
import { DeliveryTrip, GeotagInfo } from '../types/logistics';
import {
  X,
  Truck,
  User,
  Building2,
  FileText,
  Clock,
  MapPin,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Camera,
  Upload,
} from 'lucide-react';
import { playNotificationChime } from '../utils/audio';
import { compressImageFile } from '../utils/image';
import { formatDateDDMMMYY } from '../utils/formatDuration';
import { formatCleanWarehouseName } from '../data/warehouses';

interface WarehouseCheckoutModalProps {
  isOpen: boolean;
  trip: DeliveryTrip;
  currentUser?: string;
  isSheetConnected: boolean;
  needsGoogleAuth?: boolean;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirmCheckout: (
    departureDate: string,
    departureTime: string,
    location: GeotagInfo,
    photoEvidenceUrl: string
  ) => Promise<void> | void;
}

function formatWibTime(date: Date, includeSeconds = false): string {
  const hh = date.getHours().toString().padStart(2, '0');
  const mm = date.getMinutes().toString().padStart(2, '0');
  if (!includeSeconds) {
    return `${hh}:${mm} WIB`;
  }
  const ss = date.getSeconds().toString().padStart(2, '0');
  return `${hh}:${mm}:${ss} WIB`;
}

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = (date.getMonth() + 1).toString().padStart(2, '0');
  const d = date.getDate().toString().padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatIndoDate(date: Date): string {
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export const WarehouseCheckoutModal: React.FC<WarehouseCheckoutModalProps> = ({
  isOpen,
  trip,
  currentUser,
  isSubmitting = false,
  onClose,
  onConfirmCheckout,
}) => {
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [locationSource, setLocationSource] = useState<'gps' | 'fallback' | 'pending'>('pending');
  const [locationNote, setLocationNote] = useState<string>('');
  const [photoUrl, setPhotoUrl] = useState<string>(trip.originDepo.checkoutPhotoUrl || '');
  const [actualLocation, setActualLocation] = useState<GeotagInfo>(() => ({
    latitude: trip.originDepo.checkoutLocation?.latitude ?? trip.originDepo.coordinates[0],
    longitude: trip.originDepo.checkoutLocation?.longitude ?? trip.originDepo.coordinates[1],
    accuracyMeters: trip.originDepo.checkoutLocation?.accuracyMeters ?? 0,
    addressName:
      trip.originDepo.checkoutLocation?.addressName ||
      trip.originDepo.address ||
      trip.originDepo.name,
    capturedAt: trip.originDepo.checkoutLocation?.capturedAt || '-',
  }));

  const isAlreadyDeparted = trip.originDepo.status === 'departed';

  const detectCurrentLocation = useCallback(() => {
    setIsDetectingLocation(true);
    setLocationNote('');

    const fallbackToWarehouse = (noteMsg: string) => {
      const capturedTime = formatWibTime(new Date(), true);
      setActualLocation({
        latitude: trip.originDepo.coordinates[0],
        longitude: trip.originDepo.coordinates[1],
        accuracyMeters: 15,
        addressName: `${trip.originDepo.name} — ${trip.originDepo.address}`,
        capturedAt: capturedTime,
      });
      setLocationSource('fallback');
      setLocationNote(noteMsg);
      setIsDetectingLocation(false);
    };

    if (!('geolocation' in navigator)) {
      fallbackToWarehouse('Browser tidak mendukung GPS; memakai koordinat gudang.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const acc = Math.round(pos.coords.accuracy || 10);
        const capturedTime = formatWibTime(new Date(), true);

        let resolvedAddress = `Koordinat Aktual (${lat}, ${lng})`;
        try {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 3500);
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=16&addressdetails=1`,
            { signal: controller.signal }
          );
          window.clearTimeout(timer);
          if (res.ok) {
            const data = await res.json();
            if (data?.display_name) {
              resolvedAddress = data.display_name;
            }
          }
        } catch {
          resolvedAddress = `${trip.originDepo.name} (${lat}, ${lng})`;
        }

        setActualLocation({
          latitude: lat,
          longitude: lng,
          accuracyMeters: acc,
          addressName: resolvedAddress,
          capturedAt: capturedTime,
        });
        setLocationSource('gps');
        setLocationNote('');
        setIsDetectingLocation(false);
      },
      () => {
        fallbackToWarehouse(
          'Izin GPS tidak aktif di browser; memakai lokasi koordinat gudang asal.'
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  }, [trip.originDepo.address, trip.originDepo.coordinates, trip.originDepo.name]);

  useEffect(() => {
    if (!isOpen) return;
    setPhotoUrl(trip.originDepo.checkoutPhotoUrl || '');
    if (isAlreadyDeparted && trip.originDepo.checkoutLocation) {
      setActualLocation(trip.originDepo.checkoutLocation);
      setLocationSource('gps');
      setLocationNote('');
      setIsDetectingLocation(false);
    } else {
      detectCurrentLocation();
    }
  }, [
    isOpen,
    isAlreadyDeparted,
    trip.originDepo.checkoutLocation,
    trip.originDepo.checkoutPhotoUrl,
    detectCurrentLocation,
  ]);

  if (!isOpen) return null;

  const suratJalanList = Array.from(
    new Set(
      trip.stops
        .map((s) => s.suratJalanNo?.trim())
        .filter((sj): sj is string => !!sj && sj !== '-')
    )
  );

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setPhotoUrl(compressed);
      playNotificationChime('info');
    } catch {
      // ignore read failure
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirm = async () => {
    const confirmNow = new Date();
    const finalDate = formatIsoDate(confirmNow);
    const finalTime = formatWibTime(confirmNow, false);
    const finalLocation: GeotagInfo = {
      ...actualLocation,
      capturedAt: `${formatIndoDate(confirmNow)}, ${formatWibTime(confirmNow, true)}`,
    };
    playNotificationChime('success');
    await onConfirmCheckout(finalDate, finalTime, finalLocation, photoUrl);
  };

  const hasSavedDeparture = isAlreadyDeparted && trip.originDepo.departureTime !== '-';
  const formattedDepDate =
    trip.originDepo.departureDate && trip.originDepo.departureDate !== '-'
      ? formatDateDDMMMYY(trip.originDepo.departureDate)
      : '';
  const departureDisplayText = hasSavedDeparture
    ? `${formattedDepDate ? `${formattedDepDate} · ` : ''}${trip.originDepo.departureTime}`
    : '-';

  return (
    <div
      className="fixed inset-0 z-[2000] bg-slate-950/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <div className="glass-modal w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="glass-header-bar text-white px-4 py-3.5 flex items-center justify-between gap-2 shrink-0 border-b border-white/20">
          <div className="min-w-0">
            <h2
              id="checkout-modal-title"
              className="text-sm sm:text-base font-extrabold tracking-tight truncate"
            >
              Check Out Keberangkatan Gudang
            </h2>
            <p className="text-xs text-white/85 truncate">
              <span className="italic font-normal text-white/80">Gudang</span>{' '}
              <span className="not-italic font-bold text-white">
                {formatCleanWarehouseName(trip.originDepo.name) || trip.originDepo.name}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="min-w-[40px] min-h-[40px] rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="Tutup jendela check out"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          {/* Rincian Driver, Armada & Surat Jalan */}
          <div className="rounded-2xl glass-subsurface divide-y divide-slate-200/55 text-xs sm:text-sm">
            <div className="px-3.5 py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 font-medium flex items-center gap-1.5 shrink-0 text-xs">
                <User className="w-3.5 h-3.5 text-slate-400" />
                Nama Driver
              </span>
              <span className="font-extrabold text-slate-900 text-right truncate">
                {trip.driverName && trip.driverName !== '-' && trip.driverName !== 'Belum ada data driver'
                  ? trip.driverName
                  : (currentUser && currentUser !== 'Pengguna' && currentUser !== 'Pengguna Google' ? currentUser : 'Driver')}
              </span>
            </div>

            <div className="px-3.5 py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 font-medium flex items-center gap-1.5 shrink-0 text-xs">
                <Truck className="w-3.5 h-3.5 text-slate-400" />
                Nopol
              </span>
              <span className="font-mono font-bold text-slate-900 text-xs tabular-nums">
                {trip.vehiclePlate}
              </span>
            </div>

            <div className="px-3.5 py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-500 font-medium flex items-center gap-1.5 shrink-0 text-xs">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                Ekspedisi
              </span>
              <span className="font-semibold text-slate-900 text-right truncate text-xs sm:text-sm">
                {trip.expeditionName}
              </span>
            </div>

            <div className="px-3.5 py-1.5 flex items-start justify-between gap-2">
              <span className="text-slate-500 font-medium flex items-center gap-1.5 shrink-0 pt-0.5 text-xs">
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                No. Surat Jalan
              </span>
              <div className="text-right font-mono font-bold text-slate-900 text-xs space-y-0.5">
                {suratJalanList.length > 0 ? (
                  suratJalanList.map((sj) => (
                    <div key={sj} className="leading-tight">
                      {sj}
                    </div>
                  ))
                ) : (
                  <span>-</span>
                )}
              </div>
            </div>

            <div className="px-3.5 py-1.5 flex items-center justify-between gap-2 whitespace-nowrap">
              <span className="text-slate-500 font-medium flex items-center gap-1.5 shrink-0 text-xs">
                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Berangkat</span>
              </span>
              <span
                className={`font-mono font-bold tabular-nums text-xs text-right truncate ${
                  hasSavedDeparture ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {departureDisplayText}
              </span>
            </div>
          </div>

          {/* Evidence Check Out */}
          <div className="rounded-2xl glass-subsurface p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/55">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-[#B91C24]" />
                <span>Evidence Check Out</span>
              </h3>
              {isAlreadyDeparted ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 text-xs font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Terkonfirmasi</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={detectCurrentLocation}
                  disabled={isDetectingLocation || isSubmitting}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:text-slate-900 bg-white/75 hover:bg-white rounded-xl border border-white/85 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isDetectingLocation ? 'animate-spin' : ''}`}
                  />
                  <span>{isDetectingLocation ? 'Deteksi...' : 'Perbarui GPS'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 items-stretch">
              {/* Foto Check Out */}
              <label className={`relative rounded-2xl overflow-hidden border border-white/80 bg-slate-900/90 min-h-[116px] flex items-center justify-center ${!isAlreadyDeparted && !isSubmitting ? 'cursor-pointer hover:ring-2 hover:ring-[#B91C24]/50 transition-all' : ''}`}>
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt="Bukti Foto Check Out"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover absolute inset-0"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-slate-300 text-xs p-2 text-center pointer-events-none">
                    <Camera className="w-5 h-5 mb-1 text-slate-400" />
                    <span>Ketuk untuk Ambil Foto</span>
                  </div>
                )}

                {photoUrl && !isSubmitting && !isAlreadyDeparted && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setPhotoUrl('');
                    }}
                    aria-label="Hapus foto check out"
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white flex items-center justify-center cursor-pointer z-10"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {!isAlreadyDeparted && (
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoUpload}
                    disabled={isSubmitting}
                    className="hidden"
                  />
                )}
              </label>

              {/* Geotag Lokasi */}
              <div className="p-2.5 bg-white/65 border border-white/85 rounded-2xl flex flex-col justify-between gap-1 text-xs min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-slate-700 flex items-center gap-1 truncate">
                    <MapPin className="w-3.5 h-3.5 text-[#B91C24] shrink-0" />
                    <span>Geotag GPS</span>
                  </span>
                </div>

                <div className="space-y-0.5 min-w-0">
                  {isDetectingLocation ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600" />
                      GPS...
                    </span>
                  ) : (
                    <>
                      <span className="font-mono font-bold text-slate-900 text-[11px] tabular-nums block truncate">
                        {actualLocation.latitude}, {actualLocation.longitude}
                      </span>
                      <span className="font-mono font-semibold text-emerald-700 text-[11px] block truncate tabular-nums">
                        {locationSource === 'gps'
                          ? `Akurasi ±${actualLocation.accuracyMeters}m`
                          : 'Koordinat Gudang'}
                      </span>
                    </>
                  )}
                </div>

                <div className="pt-1 border-t border-slate-200/60">
                  <span className="text-[11px] text-slate-600 line-clamp-2 leading-snug">
                    {actualLocation.addressName}
                  </span>
                </div>
              </div>
            </div>

            {locationNote && !isAlreadyDeparted && (
              <div className="flex items-center gap-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-xs text-amber-900">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="leading-snug">{locationNote}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-white/80 bg-white/65 backdrop-blur-md flex items-center gap-2.5 shrink-0">
          {isAlreadyDeparted ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-900/95 hover:bg-slate-900 text-white font-bold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Tutup
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-300/75 bg-white/80 hover:bg-white text-slate-700 font-bold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={isSubmitting || isDetectingLocation}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#168A45] hover:bg-[#13743A] active:bg-[#0F5E2F] disabled:opacity-60 text-white font-extrabold text-sm shadow-[0_6px_18px_rgba(22,138,69,0.22)] transition-colors cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Konfirmasi Check Out</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
