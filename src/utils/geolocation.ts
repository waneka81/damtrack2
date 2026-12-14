export interface DeviceGpsSuccess {
  ok: true;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  source: 'gps_high' | 'gps_network' | 'gps_cached';
}

export interface DeviceGpsFailure {
  ok: false;
  reason:
    | 'unsupported'
    | 'permission_denied'
    | 'position_unavailable'
    | 'timeout';
  message: string;
}

export type DeviceGpsResult = DeviceGpsSuccess | DeviceGpsFailure;

interface CachedGpsFix {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAtMs: number;
}

const RECENT_FIX_MAX_AGE_MS = 3 * 60 * 1000;
let lastKnownFix: CachedGpsFix | null = null;

export function recordKnownDeviceGps(
  latitude: number,
  longitude: number,
  accuracyMeters: number
): void {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
  if (latitude === 0 && longitude === 0) return;
  lastKnownFix = {
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
    accuracyMeters: Math.max(1, Math.round(accuracyMeters || 10)),
    capturedAtMs: Date.now(),
  };
}

function getFreshCachedFix(): CachedGpsFix | null {
  if (!lastKnownFix) return null;
  if (Date.now() - lastKnownFix.capturedAtMs > RECENT_FIX_MAX_AGE_MS) {
    return null;
  }
  return lastKnownFix;
}

function requestPositionPromise(
  options: PositionOptions
): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

async function queryGeolocationPermissionState(): Promise<PermissionState | 'unknown'> {
  try {
    if (!('permissions' in navigator) || !navigator.permissions?.query) {
      return 'unknown';
    }
    const status = await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    });
    return status.state;
  } catch {
    return 'unknown';
  }
}

export async function getAccurateDeviceLocation(): Promise<DeviceGpsResult> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'Browser ini tidak mendukung fitur GPS; memakai koordinat referensi.',
    };
  }

  const permState = await queryGeolocationPermissionState();

  // Stage 1: High-accuracy GPS (satelit / fused location)
  try {
    const pos = await requestPositionPromise({
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 15000,
    });
    const lat = Number(pos.coords.latitude.toFixed(6));
    const lng = Number(pos.coords.longitude.toFixed(6));
    const acc = Math.max(1, Math.round(pos.coords.accuracy || 10));
    if (lat !== 0 || lng !== 0) {
      recordKnownDeviceGps(lat, lng, acc);
      return {
        ok: true,
        latitude: lat,
        longitude: lng,
        accuracyMeters: acc,
        source: 'gps_high',
      };
    }
  } catch (err) {
    const geoErr = err as GeolocationPositionError | undefined;
    if (geoErr?.code === 1) {
      const inIframe = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();
      return {
        ok: false,
        reason: 'permission_denied',
        message: inIframe
          ? 'Akses GPS diblokir di tampilan embed/browser. Buka aplikasi langsung di Chrome/PWA & izinkan Lokasi, lalu tekan Perbarui GPS.'
          : permState === 'denied'
          ? 'Izin Lokasi diblokir di browser. Ketuk ikon gembok/setelan di bilah alamat → Izin → Lokasi → Izinkan, lalu tekan Perbarui GPS.'
          : 'Izin GPS belum diberikan di browser/HP. Aktifkan Lokasi HP dan izinkan akses lokasi, lalu tekan Perbarui GPS.',
      };
    }
  }

  // Stage 2: Network / Wi-Fi / Cellular fallback (cepat & stabil di dalam ruangan)
  try {
    const pos = await requestPositionPromise({
      enableHighAccuracy: false,
      timeout: 10000,
      maximumAge: 120000,
    });
    const lat = Number(pos.coords.latitude.toFixed(6));
    const lng = Number(pos.coords.longitude.toFixed(6));
    const acc = Math.max(1, Math.round(pos.coords.accuracy || 25));
    if (lat !== 0 || lng !== 0) {
      recordKnownDeviceGps(lat, lng, acc);
      return {
        ok: true,
        latitude: lat,
        longitude: lng,
        accuracyMeters: acc,
        source: 'gps_network',
      };
    }
  } catch (err) {
    const geoErr = err as GeolocationPositionError | undefined;
    const recentFix = getFreshCachedFix();
    if (recentFix) {
      return {
        ok: true,
        latitude: recentFix.latitude,
        longitude: recentFix.longitude,
        accuracyMeters: recentFix.accuracyMeters,
        source: 'gps_cached',
      };
    }

    if (geoErr?.code === 1) {
      return {
        ok: false,
        reason: 'permission_denied',
        message:
          'Izin Lokasi ditolak di browser. Aktifkan Lokasi di setelan browser & HP, lalu tekan Perbarui GPS.',
      };
    }
    if (geoErr?.code === 2) {
      return {
        ok: false,
        reason: 'position_unavailable',
        message:
          'Lokasi perangkat belum tersedia. Pastikan GPS/Lokasi HP aktif, lalu tekan Perbarui GPS.',
      };
    }
    return {
      ok: false,
      reason: 'timeout',
      message:
        'Deteksi GPS melebihi batas waktu (sinyal lemah di dalam gedung). Pastikan GPS & data/Wi-Fi aktif, lalu tekan Perbarui GPS.',
    };
  }

  const recentFix = getFreshCachedFix();
  if (recentFix) {
    return {
      ok: true,
      latitude: recentFix.latitude,
      longitude: recentFix.longitude,
      accuracyMeters: recentFix.accuracyMeters,
      source: 'gps_cached',
    };
  }

  return {
    ok: false,
    reason: 'position_unavailable',
    message:
      'Lokasi perangkat belum terdeteksi. Pastikan GPS/Lokasi HP aktif, lalu tekan Perbarui GPS.',
  };
}

export async function reverseGeocodeCoordinates(
  lat: number,
  lng: number,
  fallbackAddress: string
): Promise<string> {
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
        return data.display_name;
      }
    }
  } catch {
    // fallback below
  }
  return fallbackAddress;
}
