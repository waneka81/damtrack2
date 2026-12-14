import React, { useState, useRef, useEffect } from 'react';
import { DealerStop, HandoverConfirmation } from '../types/logistics';
import {
  ArrowLeft,
  Camera,
  MapPin,
  CheckCircle2,
  UserCheck,
  PenTool,
  AlertCircle,
  Clock,
  Upload,
  X,
  LogOut,
  Building2,
  Truck,
  Lock,
} from 'lucide-react';
import { playNotificationChime } from '../utils/audio';
import { computeDurationFromDepo, formatDateDDMMMYY } from '../utils/formatDuration';
import { getDealerStopStatus, TripSequentialLock } from '../utils/deliveryStatus';
import { compressImageFile } from '../utils/image';
import {
  getAccurateDeviceLocation,
  reverseGeocodeCoordinates,
} from '../utils/geolocation';

interface DealerDetailViewProps {
  dealer?: DealerStop;
  stopNumber?: number;
  isLastStop: boolean;
  originDepoName?: string;
  originDepartureTime?: string;
  isWarehouseDeparted?: boolean;
  blockingTripLock?: TripSequentialLock;
  onOpenBlockingTrip?: () => void;
  onOpenWarehouseCheckout?: () => void;
  onBack: () => void;
  onConfirmHandover: (dealerId: string, confirmationData: HandoverConfirmation) => void;
  onOpenSheetsSync?: () => void;
}

export const DealerDetailView: React.FC<DealerDetailViewProps> = ({
  dealer,
  stopNumber,
  isLastStop,
  originDepoName,
  originDepartureTime = '-',
  isWarehouseDeparted = false,
  blockingTripLock,
  onOpenBlockingTrip,
  onOpenWarehouseCheckout,
  onBack,
  onConfirmHandover,
  onOpenSheetsSync,
}) => {
  const isAlreadyConfirmed = dealer?.status === 'completed';
  const isTripLocked = !isAlreadyConfirmed && Boolean(blockingTripLock?.isLocked);
  const dealerStopStatus = getDealerStopStatus(dealer, isWarehouseDeparted);

  const [recipientName, setRecipientName] = useState(() =>
    (
      dealer?.confirmation?.recipientName ||
      (dealer?.picName && dealer.picName !== '-' ? dealer.picName.split('(')[0].trim() : '')
    ).toUpperCase()
  );
  const [recipientRole, setRecipientRole] = useState(() =>
    (dealer?.confirmation?.recipientRole || '').toUpperCase()
  );
  const [notes, setNotes] = useState(() => (dealer?.confirmation?.notes || '').toUpperCase());
  const [formError, setFormError] = useState<string | null>(null);

  const [photoUrl, setPhotoUrl] = useState<string>(
    dealer?.confirmation?.photoEvidenceUrl || ''
  );

  const [gpsTag, setGpsTag] = useState<{
    latitude: number;
    longitude: number;
    accuracyMeters: number;
    addressName: string;
    capturedAt: string;
  }>(
    dealer?.confirmation?.gpsTag || {
      latitude: dealer?.coordinates[0] ?? 0,
      longitude: dealer?.coordinates[1] ?? 0,
      accuracyMeters: 0,
      addressName: dealer?.dealerAddress || '-',
      capturedAt: '-',
    }
  );
  const [isFetchingGps, setIsFetchingGps] = useState<boolean>(false);
  const [gpsSource, setGpsSource] = useState<'gps' | 'fallback'>(
    dealer?.confirmation?.gpsTag ? 'gps' : 'fallback'
  );
  const [gpsNote, setGpsNote] = useState<string>('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasSignature, setHasSignature] = useState(!!dealer?.confirmation?.signatureDataUrl);

  const [checkedUnits, setCheckedUnits] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    (dealer?.units || []).forEach((u) => {
      initial[u.id] = true;
    });
    return initial;
  });

  useEffect(() => {
    setRecipientName(
      (
        dealer?.confirmation?.recipientName ||
        (dealer?.picName && dealer.picName !== '-' ? dealer.picName.split('(')[0].trim() : '')
      ).toUpperCase()
    );
    setRecipientRole((dealer?.confirmation?.recipientRole || '').toUpperCase());
    setNotes((dealer?.confirmation?.notes || '').toUpperCase());
    setPhotoUrl(dealer?.confirmation?.photoEvidenceUrl || '');
    setGpsTag(
      dealer?.confirmation?.gpsTag || {
        latitude: dealer?.coordinates[0] ?? 0,
        longitude: dealer?.coordinates[1] ?? 0,
        accuracyMeters: 0,
        addressName: dealer?.dealerAddress || '-',
        capturedAt: '-',
      }
    );
    setGpsSource(dealer?.confirmation?.gpsTag ? 'gps' : 'fallback');
    setGpsNote('');
    setHasSignature(!!dealer?.confirmation?.signatureDataUrl);
    const nextUnits: Record<string, boolean> = {};
    (dealer?.units || []).forEach((u) => {
      nextUnits[u.id] = true;
    });
    setCheckedUnits(nextUnits);
    setFormError(null);
  }, [dealer]);

  useEffect(() => {
    if (isAlreadyConfirmed || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0F172A';
  }, [isAlreadyConfirmed]);

  if (!dealer) {
    return (
      <div className="w-full max-w-6xl mx-auto px-3.5 sm:px-6 py-6 space-y-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-bold text-slate-700 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 text-[#B91C24]" />
          <span>Kembali</span>
        </button>
        <div className="glass-panel rounded-3xl border border-dashed border-slate-300/90 p-8 text-center space-y-3">
          <h2 className="text-base font-extrabold text-slate-900">
            Belum Ada Data Pengiriman Dealer
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Hubungkan dan tarik jadwal pengiriman dari Google Sheet untuk melihat detail surat jalan dan unit motor.
          </p>
          {onOpenSheetsSync && (
            <button
              type="button"
              onClick={onOpenSheetsSync}
              className="min-h-[44px] px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm rounded-xl cursor-pointer transition-colors"
            >
              Hubungkan Google Sheet
            </button>
          )}
        </div>
      </div>
    );
  }

  const handleStartDraw = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    if (isAlreadyConfirmed || !canvasRef.current) return;
    setIsDrawing(true);
    setHasSignature(true);
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    ctx.beginPath();
    ctx.moveTo(clientX - rect.left, clientY - rect.top);
  };

  const handleDraw = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    if (!isDrawing || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    ctx.lineTo(clientX - rect.left, clientY - rect.top);
    ctx.stroke();
  };

  const handleEndDraw = () => {
    setIsDrawing(false);
  };

  const handleClearSignature = () => {
    if (!canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasSignature(false);
  };

  const fetchLiveDealerGps = async (playChime = false) => {
    if (!dealer) return;
    setIsFetchingGps(true);
    setGpsNote('');

    const result = await getAccurateDeviceLocation();
    const capturedAt =
      new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';

    if (result.ok) {
      const resolvedAddress = await reverseGeocodeCoordinates(
        result.latitude,
        result.longitude,
        `${dealer.dealerAddress} (${result.latitude}, ${result.longitude})`
      );
      setGpsTag({
        latitude: result.latitude,
        longitude: result.longitude,
        accuracyMeters: result.accuracyMeters,
        addressName: resolvedAddress,
        capturedAt,
      });
      setGpsSource('gps');
      setGpsNote(
        result.source === 'gps_network'
          ? 'Memakai lokasi jaringan/Wi-Fi karena sinyal satelit di dalam ruangan lemah.'
          : ''
      );
      setIsFetchingGps(false);
      if (playChime) playNotificationChime('info');
      return;
    }

    setGpsTag({
      latitude: dealer.coordinates[0],
      longitude: dealer.coordinates[1],
      accuracyMeters: 0,
      addressName: dealer.dealerAddress || '-',
      capturedAt,
    });
    setGpsSource('fallback');
    setGpsNote(result.message);
    setIsFetchingGps(false);
    if (playChime) playNotificationChime('info');
  };

  useEffect(() => {
    if (!dealer || isAlreadyConfirmed || dealer.confirmation?.gpsTag) return;
    let cancelled = false;
    (async () => {
      setIsFetchingGps(true);
      const result = await getAccurateDeviceLocation();
      if (cancelled) return;
      const capturedAt =
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
      if (result.ok) {
        const resolvedAddress = await reverseGeocodeCoordinates(
          result.latitude,
          result.longitude,
          `${dealer.dealerAddress} (${result.latitude}, ${result.longitude})`
        );
        if (cancelled) return;
        setGpsTag({
          latitude: result.latitude,
          longitude: result.longitude,
          accuracyMeters: result.accuracyMeters,
          addressName: resolvedAddress,
          capturedAt,
        });
        setGpsSource('gps');
        setGpsNote(
          result.source === 'gps_network'
            ? 'Memakai lokasi jaringan/Wi-Fi karena sinyal satelit di dalam ruangan lemah.'
            : ''
        );
      } else {
        setGpsSource('fallback');
        setGpsNote(result.message);
      }
      setIsFetchingGps(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [dealer?.id, isAlreadyConfirmed]);

  const handleRequestLiveGps = () => {
    fetchLiveDealerGps(true);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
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

  const handleConfirm = () => {
    if (isTripLocked) {
      setFormError(
        blockingTripLock?.lockMessage ||
          'Selesaikan trip sebelumnya terlebih dahulu sebelum memproses trip ini.'
      );
      return;
    }
    if (!isWarehouseDeparted) {
      setFormError(
        'Serah terima belum bisa dilakukan. Silakan Check Out keberangkatan gudang terlebih dahulu.'
      );
      return;
    }
    if (!recipientName.trim()) {
      setFormError('Mohon masukkan nama penerima di pihak dealer.');
      return;
    }
    setFormError(null);

    const now = new Date();
    const monthNames = [
      'Januari',
      'Februari',
      'Maret',
      'April',
      'Mei',
      'Juni',
      'Juli',
      'Agustus',
      'September',
      'Oktober',
      'November',
      'Desember',
    ];

    const currentDateFormatted = `${now.getDate()} ${monthNames[now.getMonth()]} ${now.getFullYear()}`;
    const currentIsoDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(now.getDate()).padStart(2, '0')}`;
    const currentTimeFormatted =
      now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';

    let signatureUrl = '';
    if (canvasRef.current && hasSignature) {
      signatureUrl = canvasRef.current.toDataURL('image/png');
    }

    const confirmation: HandoverConfirmation = {
      timestamp: now.toISOString(),
      confirmedDate: formatDateDDMMMYY(currentIsoDate),
      confirmedIsoDate: currentIsoDate,
      confirmedTime: currentTimeFormatted,
      recipientName: recipientName.trim().toUpperCase(),
      recipientRole: recipientRole.trim() ? recipientRole.trim().toUpperCase() : '-',
      notes: notes.trim() ? notes.trim().toUpperCase() : '-',
      photoEvidenceUrl: photoUrl,
      gpsTag: {
        ...gpsTag,
        capturedAt: `${currentDateFormatted} ${currentTimeFormatted}`,
      },
      signatureDataUrl: signatureUrl,
    };

    playNotificationChime('success');
    onConfirmHandover(dealer.id, confirmation);
  };

  return (
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-3 sm:py-4 space-y-3 overflow-x-hidden">
      {/* Top Breadcrumb & Status */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/70">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-700 hover:text-slate-900 cursor-pointer min-h-[38px] px-2.5 -ml-2.5 rounded-xl hover:bg-white/60 transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-[#B91C24]" />
          <span>Kembali</span>
        </button>

        <div className="flex items-center gap-2 text-xs font-bold">
          <span className={`inline-flex items-center gap-1.5 ${dealerStopStatus.textClass}`}>
            {dealerStopStatus.kind === 'completed' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : dealerStopStatus.kind === 'in_transit' ? (
              <Truck className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Clock className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{dealerStopStatus.label}</span>
          </span>

          {isLastStop && (
            <>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-amber-700">Titik Terakhir</span>
            </>
          )}
        </div>
      </div>

      {/* Header Detail Pengiriman & Dokumen */}
      <div className="glass-panel-strong rounded-3xl p-4 sm:p-5">
        <div className="pb-2.5 border-b border-slate-200/55">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-[#B91C24]">
              <span>{dealer.dealerCode}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-slate-600 font-sans font-semibold">
                Titik #{stopNumber ?? dealer.orderIndex}
              </span>
            </div>
            {originDepoName && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 shrink-0">
                <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>{originDepoName}</span>
              </span>
            )}
          </div>
          <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight leading-snug mt-1">
            {dealer.dealerName}
          </h1>
          <p className="text-xs sm:text-[13px] text-slate-600 mt-1 flex items-start gap-1.5 leading-snug">
            <MapPin className="w-3.5 h-3.5 text-[#B91C24] shrink-0 mt-0.5" />
            <span className="line-clamp-2">{dealer.dealerAddress}</span>
          </p>
        </div>

        <div className="divide-y divide-slate-200/50 text-xs sm:text-[13px] mt-1">
          <div className="py-1 flex items-center justify-between gap-3 leading-tight">
            <span className="text-slate-500 font-medium">No. Surat Jalan</span>
            <span className="font-mono font-bold text-slate-900 text-right truncate tabular-nums">
              {dealer.suratJalanNo}
            </span>
          </div>

          <div className="py-1 flex items-center justify-between gap-3 leading-tight">
            <span className="text-slate-500 font-medium">Tgl. Surat Jalan</span>
            <span className="font-mono font-semibold text-slate-800 text-right tabular-nums">
              {formatDateDDMMMYY(dealer.suratJalanDate)}
            </span>
          </div>

          <div className="py-1 flex items-center justify-between gap-3 leading-tight">
            <span className="text-slate-500 font-medium">Waktu Serah Terima</span>
            <span className="font-bold text-slate-900 text-right font-mono tabular-nums">
              {dealer.confirmation?.confirmedTime
                ? dealer.confirmation.confirmedTime.includes('WIB')
                  ? dealer.confirmation.confirmedTime
                  : `${dealer.confirmation.confirmedTime} WIB`
                : dealer.actionTime || '-'}
            </span>
          </div>

          <div className="pt-1 pb-0.5 flex items-center justify-between gap-3 leading-tight">
            <span className="text-slate-500 font-medium">Waktu Tempuh</span>
            <span className="font-bold text-slate-900 text-right font-mono tabular-nums">
              {dealer.actionTime || dealer.confirmation?.confirmedTime
                ? computeDurationFromDepo(
                    originDepartureTime,
                    dealer.confirmation?.confirmedTime || dealer.actionTime,
                    dealer.travelDurationFromDepo
                  )
                : dealer.travelDurationFromDepo || '-'}
            </span>
          </div>
        </div>
      </div>

      {/* Detail Unit Sepeda Motor */}
      <div className="glass-panel rounded-3xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200/55 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm sm:text-[15px] font-bold text-slate-900">
              Detail Unit Sepeda Motor
            </h2>
            <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
            <span className="text-xs font-mono font-bold text-slate-700 tabular-nums">
              {dealer.units.length} Unit
            </span>
          </div>

          {!isAlreadyConfirmed && dealer.units.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const all: Record<string, boolean> = {};
                dealer.units.forEach((u) => (all[u.id] = true));
                setCheckedUnits(all);
              }}
              className="text-xs font-bold text-[#B91C24] hover:text-red-900 cursor-pointer px-2.5 py-1 rounded-lg hover:bg-white/60 transition-colors"
            >
              Tandai Semua
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-200/50">
          {dealer.units.length === 0 ? (
            <div className="p-5 text-center space-y-1">
              <p className="text-xs sm:text-sm font-semibold text-slate-700">
                {dealer.qtyUnit} Unit tercatat pada Surat Jalan ({dealer.suratJalanNo}).
              </p>
              <p className="text-[11px] text-slate-500">
                Detail No. Mesin belum ditemukan untuk Surat Jalan ini. Pastikan tab{' '}
                <strong>Daftar_Unit</strong> (atau kolom <em>No_Mesin</em>) terhubung di Sinkronisasi Google Sheets.
              </p>
            </div>
          ) : (
            dealer.units.map((unit, index) => {
              const isChecked = !!checkedUnits[unit.id];
              return (
                <label
                  key={unit.id}
                  className={`px-4 py-2.5 flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                    isChecked ? 'hover:bg-white/45' : 'bg-amber-50/45'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 min-w-0 leading-tight">
                      <span className="text-[11px] font-mono text-slate-400 font-semibold shrink-0 tabular-nums">
                        {index + 1}.
                      </span>
                      <span className="font-mono font-bold text-[#B91C24] text-xs sm:text-[13px] shrink-0">
                        {unit.motorCode}
                      </span>
                      <span className="font-semibold text-slate-900 text-xs sm:text-[13px] truncate">
                        {unit.description}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs text-slate-600 pl-4 leading-tight">
                      <span className="font-medium text-slate-700 shrink-0">{unit.color}</span>
                      <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
                      <span className="font-mono truncate">
                        No. Mesin:{' '}
                        <strong className="text-slate-900 font-semibold">
                          {unit.engineNumber}
                        </strong>
                      </span>
                      {unit.frameNumber && unit.frameNumber !== '-' && (
                        <>
                          <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
                          <span className="font-mono truncate">
                            No. Rangka:{' '}
                            <strong className="text-slate-900 font-semibold">
                              {unit.frameNumber}
                            </strong>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 pl-1">
                    {isAlreadyConfirmed ? (
                      <CheckCircle2 className="w-4.5 h-4.5 text-emerald-700" aria-label="Diterima" />
                    ) : (
                      <input
                        type="checkbox"
                        aria-label={`Cek unit ${unit.motorCode} ${unit.engineNumber}`}
                        checked={isChecked}
                        onChange={(e) =>
                          setCheckedUnits((prev) => ({
                            ...prev,
                            [unit.id]: e.target.checked,
                          }))
                        }
                        className="w-4.5 h-4.5 accent-[#B91C24] rounded border-slate-300 focus:ring-red-500 cursor-pointer block"
                      />
                    )}
                  </div>
                </label>
              );
            })
          )}
        </div>
      </div>

      {/* Evidence + Data Serah Terima */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-4 items-stretch">
        {/* Card Evidence */}
        <div className="lg:col-span-5 glass-panel rounded-3xl p-4 space-y-3 flex flex-col">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200/55">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#B91C24]" />
              <span>Evidence</span>
            </h3>
            <span className="text-xs font-semibold text-slate-500">Wajib Geotagging</span>
          </div>

          <div className="grid grid-cols-2 gap-3 items-stretch flex-1">
            {/* Foto */}
            <label className={`relative rounded-2xl overflow-hidden border border-white/80 bg-slate-900/90 min-h-[132px] flex items-center justify-center ${!isAlreadyConfirmed ? 'cursor-pointer hover:ring-2 hover:ring-[#B91C24]/50 transition-all' : ''}`}>
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt="Bukti Serah Terima"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover absolute inset-0"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-slate-300 text-xs p-3 text-center pointer-events-none">
                  <Camera className="w-6 h-6 mb-1.5 text-slate-400" />
                  <span>Ketuk untuk Ambil Foto</span>
                </div>
              )}

              {photoUrl && !isAlreadyConfirmed && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPhotoUrl('');
                  }}
                  aria-label="Hapus foto"
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white flex items-center justify-center cursor-pointer z-10"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {!isAlreadyConfirmed && (
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              )}
            </label>

            {/* Geotag Lokasi */}
            <div className="p-3 glass-subsurface rounded-2xl flex flex-col justify-between gap-1.5 text-xs min-w-0">
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold text-slate-700 flex items-center gap-1 truncate">
                  <MapPin className="w-3.5 h-3.5 text-[#B91C24] shrink-0" />
                  <span>Geotag GPS</span>
                </span>
                {!isAlreadyConfirmed && (
                  <button
                    type="button"
                    onClick={handleRequestLiveGps}
                    disabled={isFetchingGps}
                    className="text-xs font-bold text-[#B91C24] hover:text-red-800 cursor-pointer shrink-0"
                  >
                    {isFetchingGps ? '...' : 'Sinkron'}
                  </button>
                )}
              </div>

              <div className="space-y-0.5 min-w-0">
                {isFetchingGps ? (
                  <span className="text-[11px] font-semibold text-slate-600 block">
                    Mendeteksi GPS...
                  </span>
                ) : (
                  <>
                    <span className="font-mono font-bold text-slate-900 text-[11px] block truncate tabular-nums">
                      {gpsTag.latitude.toFixed(5)}, {gpsTag.longitude.toFixed(5)}
                    </span>
                    <span
                      className={`font-mono font-semibold text-[11px] block tabular-nums ${
                        gpsSource === 'gps' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {gpsSource === 'gps'
                        ? `Akurasi ± ${gpsTag.accuracyMeters}m`
                        : 'Koordinat Dealer'}
                    </span>
                  </>
                )}
              </div>

              <div className="pt-1.5 border-t border-slate-200/60 space-y-1">
                <span className="text-[11px] text-slate-600 line-clamp-2 leading-snug block">
                  {gpsTag.addressName}
                </span>
                {gpsNote && !isAlreadyConfirmed && (
                  <span className="text-[10px] text-amber-800 leading-snug block">
                    {gpsNote}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Card Data Serah Terima */}
        <div className="lg:col-span-7 glass-panel rounded-3xl p-4 flex flex-col justify-between space-y-3.5">
          <div className="space-y-3">
            <div className="pb-2 border-b border-slate-200/55 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-emerald-700" />
                <span>Data Serah Terima</span>
              </h3>
              <span className="text-xs font-mono font-semibold text-slate-500 truncate max-w-[160px] sm:max-w-none tabular-nums">
                SJ: {dealer.suratJalanNo}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-bold text-slate-700 mb-1 truncate">
                  Nama Penerima *
                </label>
                <input
                  type="text"
                  autoCapitalize="characters"
                  value={recipientName}
                  disabled={isAlreadyConfirmed}
                  onChange={(e) => setRecipientName(e.target.value.toUpperCase())}
                  placeholder="Nama lengkap"
                  className="w-full px-3 py-2.5 text-sm glass-input rounded-xl uppercase placeholder:normal-case focus:outline-none focus:ring-2 focus:ring-[#B91C24] disabled:opacity-70"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-bold text-slate-700 mb-1 truncate">
                  Jabatan
                </label>
                <input
                  type="text"
                  autoCapitalize="characters"
                  value={recipientRole}
                  disabled={isAlreadyConfirmed}
                  onChange={(e) => setRecipientRole(e.target.value.toUpperCase())}
                  placeholder="Kepala Gudang"
                  className="w-full px-3 py-2.5 text-sm glass-input rounded-xl uppercase placeholder:normal-case focus:outline-none focus:ring-2 focus:ring-[#B91C24] disabled:opacity-70"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Catatan Kondisi Unit
              </label>
              <textarea
                rows={2}
                autoCapitalize="characters"
                value={notes}
                disabled={isAlreadyConfirmed}
                onChange={(e) => setNotes(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm glass-input rounded-xl uppercase placeholder:normal-case focus:outline-none focus:ring-2 focus:ring-[#B91C24] disabled:opacity-70"
              />
            </div>

            {/* Tanda Tangan Digital */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <PenTool className="w-3.5 h-3.5 text-slate-500" />
                  <span>Tanda Tangan Penerima</span>
                </label>
                {!isAlreadyConfirmed && hasSignature && (
                  <button
                    type="button"
                    onClick={handleClearSignature}
                    className="text-xs font-bold text-[#B91C24] hover:text-red-800 cursor-pointer"
                  >
                    Hapus
                  </button>
                )}
              </div>

              {isAlreadyConfirmed && dealer.confirmation?.signatureDataUrl ? (
                <div className="h-24 glass-subsurface rounded-2xl flex items-center justify-center p-2">
                  <img
                    src={dealer.confirmation.signatureDataUrl}
                    alt="Tanda Tangan Digital Penerima"
                    className="max-h-full object-contain"
                  />
                </div>
              ) : isAlreadyConfirmed ? (
                <div className="h-20 glass-subsurface rounded-2xl flex items-center justify-center text-xs text-slate-600 px-3 text-center">
                  Tanda tangan terverifikasi secara elektronik oleh {dealer.confirmation?.recipientName}
                </div>
              ) : (
                <div className="relative border-2 border-dashed border-slate-300/80 rounded-2xl bg-white/55 hover:bg-white/75 transition-colors w-full overflow-hidden">
                  <canvas
                    ref={canvasRef}
                    width={500}
                    height={104}
                    className="w-full h-24 touch-none cursor-crosshair rounded-2xl block max-w-full"
                    onMouseDown={handleStartDraw}
                    onMouseMove={handleDraw}
                    onMouseUp={handleEndDraw}
                    onMouseLeave={handleEndDraw}
                    onTouchStart={handleStartDraw}
                    onTouchMove={handleDraw}
                    onTouchEnd={handleEndDraw}
                  />
                  {!hasSignature && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-slate-400 text-xs px-3 text-center">
                      Goreskan tanda tangan di sini
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Confirmation Banner & Action Button */}
          {isAlreadyConfirmed ? (
            <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/25 rounded-2xl text-emerald-950 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-extrabold text-emerald-800 text-sm">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>Status: Selesai</span>
              </div>
              <p className="text-emerald-900">
                Waktu:{' '}
                <strong>
                  {dealer.confirmation?.confirmedIsoDate || dealer.confirmation?.confirmedDate
                    ? `${formatDateDDMMMYY(
                        dealer.confirmation?.confirmedIsoDate || dealer.confirmation?.confirmedDate
                      )} pukul ${dealer.confirmation?.confirmedTime || dealer.actionTime || '-'}`
                    : dealer.actionTime || 'Terkonfirmasi'}
                </strong>
              </p>
              {dealer.confirmation?.recipientName && (
                <p className="text-emerald-800">
                  Penerima: <strong>{dealer.confirmation.recipientName}</strong> (
                  {dealer.confirmation.recipientRole || '-'})
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2.5 pt-1">
              {isTripLocked && (
                <div className="p-3 bg-amber-500/12 border border-amber-500/30 rounded-2xl text-xs text-amber-950 space-y-2">
                  <div className="flex items-start gap-2">
                    <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span className="font-semibold leading-snug">
                      {blockingTripLock?.lockMessage ||
                        'Selesaikan trip sebelumnya terlebih dahulu sebelum memulai trip ini.'}
                    </span>
                  </div>
                  {onOpenBlockingTrip && blockingTripLock?.blockingTripNumber && (
                    <button
                      type="button"
                      onClick={onOpenBlockingTrip}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      <span>Buka Trip {blockingTripLock.blockingTripNumber}</span>
                    </button>
                  )}
                </div>
              )}

              {!isTripLocked && !isWarehouseDeparted && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-2xl text-xs text-rose-950 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-[#B91C24] shrink-0 mt-0.5" />
                    <span className="font-semibold leading-snug">
                      Belum Check Out Gudang. Lakukan Check Out keberangkatan gudang terlebih dahulu sebelum konfirmasi serah terima dealer.
                    </span>
                  </div>
                  {onOpenWarehouseCheckout && (
                    <button
                      type="button"
                      onClick={onOpenWarehouseCheckout}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#B91C24] hover:bg-[#9E161D] text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Check Out Gudang Sekarang</span>
                    </button>
                  )}
                </div>
              )}

              {!isTripLocked && isLastStop && isWarehouseDeparted && (
                <div className="p-2.5 bg-amber-500/10 border border-amber-500/25 rounded-2xl text-xs text-amber-950 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span className="font-semibold">
                    Titik terakhir pengiriman — konfirmasi akan menyelesaikan rute.
                  </span>
                </div>
              )}

              {formError && (
                <div className="p-2.5 bg-rose-500/10 border border-rose-500/25 rounded-2xl text-xs text-[#B91C24] font-bold">
                  {formError}
                </div>
              )}

              <button
                type="button"
                onClick={handleConfirm}
                disabled={!isWarehouseDeparted || isTripLocked}
                className="w-full min-h-[48px] py-3 px-4 bg-[#168A45] hover:bg-[#13743A] active:bg-[#0F5E2F] disabled:bg-slate-300/75 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-extrabold text-sm rounded-xl shadow-[0_6px_18px_rgba(22,138,69,0.22)] transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                {isTripLocked ? <Lock className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                <span className="truncate">
                  {isTripLocked
                    ? `Selesaikan Trip ${blockingTripLock?.blockingTripNumber ?? 'Sebelumnya'} Dahulu`
                    : !isWarehouseDeparted
                    ? 'Wajib Check Out Gudang Dahulu'
                    : isLastStop
                    ? 'Konfirmasi dan Selesai'
                    : 'Konfirmasi'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Tombol Tutup */}
      <div className="pt-1 pb-4 flex items-center justify-center sm:justify-end">
        <button
          type="button"
          onClick={onBack}
          className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 bg-slate-900/92 hover:bg-slate-900 text-white text-sm font-bold rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-2"
        >
          <X className="w-4 h-4 text-slate-300" />
          <span>Tutup</span>
        </button>
      </div>
    </div>
  );
};
