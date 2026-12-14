/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { User } from 'firebase/auth';
import { CheckCircle2 } from 'lucide-react';
import {
  DeliveryTrip,
  DealerStop,
  HandoverConfirmation,
  GeotagInfo,
  UserRole,
  RouteAlert,
  FleetTruck,
} from './types/logistics';
import {
  WAREHOUSE_LIST,
  createEmptyTripForWarehouse,
  formatCleanWarehouseName,
} from './data/warehouses';
import { HeaderNav } from './components/HeaderNav';
import { LoginModal } from './components/LoginModal';
import { DashboardView } from './components/DashboardView';
import { DealerDetailView } from './components/DealerDetailView';
import { MapView } from './components/MapView';
import { FleetMonitorView } from './components/FleetMonitorView';
import { DriverProfileView } from './components/DriverProfileView';
import { PublicTrackingView } from './components/PublicTrackingView';
import { FloatingBottomNav } from './components/FloatingBottomNav';
import { GoogleSheetsModal } from './components/GoogleSheetsModal';
import { SheetConfirmDialog, SheetConfirmPayload } from './components/SheetConfirmDialog';
import { WarehouseCheckoutModal } from './components/WarehouseCheckoutModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  initGoogleAuth,
  googleSignIn,
  googleLogout,
  clearCachedGoogleToken,
  ensureGoogleAccessToken,
  getGoogleAccessToken,
  hasDriveFileScope,
} from './services/googleAuth';
import {
  SheetConnectionConfig,
  DriverMappingRecord,
  getSpreadsheetMetadata,
  readMultipleSheetValues,
  readTripSheetValues,
  findDriverMappingByEmail,
  parseAllDriverMappings,
  parseSheetsToTrips,
  findUnitTabTitle,
  updateStopStatusAndLogInSheet,
  updateWarehouseCheckoutInSheet,
  resetTripStatusesInSheet,
  GoogleAuthExpiredError,
  GoogleDrivePermissionError,
} from './services/googleSheetsApi';
import {
  checkIsFirestoreAdmin,
  fetchPrimarySheetConfig,
  subscribePrimarySheetConfig,
  savePrimarySheetConfig,
  clearPrimarySheetConfig,
} from './services/firestoreSettings';
import {
  formatDurationHHMM,
  computeLeadTimeFromCheckout,
  computeEtaTime,
} from './utils/formatDuration';
import { getTripMetrics, getTripSequentialLock } from './utils/deliveryStatus';
import { publishLiveTruckLocation } from './services/liveFleetService';

type ActiveTab = 'dashboard' | 'detail' | 'map' | 'fleet' | 'profile' | 'public';

interface AppHistoryState {
  damtrackNav: true;
  tab: ActiveTab;
  detailReturnTab?: ActiveTab;
  selectedDealerId?: string;
  tripId?: string;
}

const STORAGE_KEY_TRUCK_TRIPS = 'mototrack_sheet_truck_trips_v7';
const STORAGE_KEY_ACTIVE_TRIP = 'mototrack_active_trip_v1';
const STORAGE_KEY_AUTH = 'mototrack_auth_v2';
const STORAGE_KEY_SHEET_CONFIG = 'mototrack_sheet_config_v1';
const SESSION_DURATION_MS = 10 * 60 * 1000; // 10 minutes sliding session timeout

interface StoredAuthSession {
  isLoggedIn: boolean;
  userRole: UserRole;
  currentUser: string;
  expiresAt: number;
  wasExpired: boolean;
}

function readInitialAuthSession(): StoredAuthSession {
  try {
    localStorage.removeItem('mototrack_auth_v1');
  } catch {}
  try {
    const raw = localStorage.getItem(STORAGE_KEY_AUTH);
    if (!raw) {
      return {
        isLoggedIn: false,
        userRole: 'driver',
        currentUser: 'Pengguna',
        expiresAt: 0,
        wasExpired: false,
      };
    }
    const parsed = JSON.parse(raw);
    if (!parsed?.isLoggedIn) {
      return {
        isLoggedIn: false,
        userRole: parsed?.userRole || 'driver',
        currentUser: parsed?.currentUser || 'Pengguna',
        expiresAt: 0,
        wasExpired: false,
      };
    }
    const role: UserRole = parsed.userRole || 'driver';
    const isExpired =
      role !== 'public' &&
      typeof parsed.expiresAt === 'number' &&
      Date.now() > parsed.expiresAt;
    if (isExpired) {
      try {
        localStorage.removeItem(STORAGE_KEY_AUTH);
      } catch {}
      return {
        isLoggedIn: false,
        userRole: 'driver',
        currentUser: 'Pengguna',
        expiresAt: 0,
        wasExpired: true,
      };
    }
    return {
      isLoggedIn: true,
      userRole: role,
      currentUser: parsed.currentUser || 'Pengguna',
      expiresAt: Date.now() + SESSION_DURATION_MS,
      wasExpired: false,
    };
  } catch {
    return {
      isLoggedIn: false,
      userRole: 'driver',
      currentUser: 'Pengguna',
      expiresAt: 0,
      wasExpired: false,
    };
  }
}

export default function App() {
  const initialAuthSession = useMemo(() => readInitialAuthSession(), []);

  // Authentication State
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(initialAuthSession.isLoggedIn);
  const [userRole, setUserRole] = useState<UserRole>(initialAuthSession.userRole);
  const [currentUser, setCurrentUser] = useState<string>(initialAuthSession.currentUser);
  const sessionExpiresAtRef = useRef<number>(initialAuthSession.expiresAt);
  const lastSessionWriteRef = useRef<number>(0);

  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);

  // Trip Data State per Truk / No_Pol (hanya diisi dari integrasi Google Sheet)
  const [truckTrips, setTruckTrips] = useState<DeliveryTrip[]>(() => {
    try {
      localStorage.removeItem('mototrack_delivery_trip_v1');
      localStorage.removeItem('mototrack_delivery_trip_v2');
      localStorage.removeItem('mototrack_delivery_trip_v3');
      localStorage.removeItem('mototrack_delivery_trips_v4');
      localStorage.removeItem('mototrack_sheet_trips_v5');
      localStorage.removeItem('mototrack_sheet_truck_trips_v6');
      localStorage.removeItem('mototrack_active_warehouse_v1');
      localStorage.removeItem('mototrack_alerts_v1');
      localStorage.removeItem('mototrack_alerts_v2');
    } catch {}

    const saved = localStorage.getItem(STORAGE_KEY_TRUCK_TRIPS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((t: DeliveryTrip) => ({
            ...t,
            originDepo: t.originDepo
              ? {
                  ...t.originDepo,
                  name: formatCleanWarehouseName(t.originDepo.name),
                }
              : t.originDepo,
            stops: (t.stops || []).map((s) => ({
              ...s,
              travelDurationFromDepo: s.travelDurationFromDepo
                ? formatDurationHHMM(s.travelDurationFromDepo)
                : '',
            })),
          }));
        }
      } catch {}
    }
    return [];
  });

  const [activeTripId, setActiveTripId] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEY_ACTIVE_TRIP) || '';
  });

  const emptyFallbackTrip = useMemo(() => {
    const defaultWh = WAREHOUSE_LIST.find((w) => w.id === 'karawang') || WAREHOUSE_LIST[0];
    return createEmptyTripForWarehouse(defaultWh);
  }, []);
  const rawTrip =
    truckTrips.find((t) => t.id === activeTripId) || truckTrips[0] || emptyFallbackTrip;

  const effectiveDriverName = useMemo(() => {
    const raw = rawTrip.driverName?.trim();
    if (raw && raw !== '-' && raw.toLowerCase() !== 'belum ada data driver') {
      return raw;
    }
    const cur = currentUser?.trim();
    if (
      cur &&
      cur !== '-' &&
      cur.toLowerCase() !== 'pengguna' &&
      cur.toLowerCase() !== 'pengguna google' &&
      cur.toLowerCase() !== 'belum ada data driver'
    ) {
      return cur;
    }
    if (googleUser?.displayName?.trim()) {
      return googleUser.displayName.trim();
    }
    if (googleUser?.email) {
      const emailPrefix = googleUser.email.split('@')[0]?.trim();
      if (emailPrefix) return emailPrefix;
    }
    return '';
  }, [rawTrip.driverName, currentUser, googleUser]);

  const trip = useMemo<DeliveryTrip>(() => {
    if (
      (!rawTrip.driverName ||
        rawTrip.driverName === '-' ||
        rawTrip.driverName.toLowerCase() === 'belum ada data driver') &&
      effectiveDriverName
    ) {
      return {
        ...rawTrip,
        driverName: effectiveDriverName,
        driverPhotoUrl: rawTrip.driverPhotoUrl || googleUser?.photoURL || '',
      };
    }
    return rawTrip;
  }, [rawTrip, effectiveDriverName, googleUser?.photoURL]);

  const armadaTrips = useMemo<DeliveryTrip[]>(() => {
    const populated = truckTrips.filter((t) => t.stops.length > 0);
    if (populated.length === 0) {
      return [trip];
    }
    const targetPlate = (trip.vehiclePlate || '').trim().toLowerCase();
    if (targetPlate && targetPlate !== '-') {
      const byPlate = populated.filter(
        (t) => (t.vehiclePlate || '').trim().toLowerCase() === targetPlate
      );
      if (byPlate.length > 0) return byPlate;
    }
    const targetDriver = (trip.driverName || '').trim().toLowerCase();
    if (targetDriver && targetDriver !== '-') {
      const byDriver = populated.filter(
        (t) => (t.driverName || '').trim().toLowerCase() === targetDriver
      );
      if (byDriver.length > 0) return byDriver;
    }
    return [trip];
  }, [truckTrips, trip]);

  // Fleet derived per truck/No_Pol strictly from imported Google Sheet trips
  const fleet = useMemo<FleetTruck[]>(() => {
    return truckTrips
      .filter((t) => t.stops.length > 0)
      .map((t) => {
        const completedStops = t.stops.filter((s) => s.status === 'completed').length;
        const nextStop = t.stops.find((s) => s.status !== 'completed');
        const lastCompletedStop = t.stops.filter((s) => s.status === 'completed').slice(-1)[0];
        const activeCoord: [number, number] =
          lastCompletedStop?.coordinates ||
          (t.originDepo.checkoutLocation?.latitude && t.originDepo.checkoutLocation?.longitude
            ? [t.originDepo.checkoutLocation.latitude, t.originDepo.checkoutLocation.longitude]
            : nextStop?.coordinates || t.originDepo.coordinates);
        return {
          id: t.id,
          tripCode: t.tripCode,
          warehouseId: t.originDepo.warehouseId,
          warehouseName: t.originDepo.name,
          areaCoverage: t.originDepo.areaDescription,
          plateNumber: t.vehiclePlate || '-',
          driverName: t.driverName || '-',
          driverPhone: t.driverPhone || '-',
          expedition: t.expeditionName || '-',
          capacity: t.actualLoad,
          currentLoad: t.actualLoad,
          currentRoute: `${t.originDepo.name} → ${t.stops.map((s) => s.dealerName).join(' → ')}`,
          currentSpeedKmH: 0,
          coordinates: activeCoord,
          status: completedStops === t.stops.length ? 'returning' : 'on_delivery',
          totalStops: t.stops.length,
          completedStops,
          etaNextStop: nextStop
            ? `${nextStop.dealerName} (ETA ${nextStop.eta})`
            : 'Semua titik selesai',
          lastUpdated: t.date || 'Sinkronisasi Google Sheet',
        };
      });
  }, [truckTrips]);

  const [alerts, setAlerts] = useState<RouteAlert[]>([]);

  // Navigation State
  const [currentTab, setCurrentTab] = useState<ActiveTab>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AUTH);
      if (saved && JSON.parse(saved).userRole === 'public') {
        return 'public';
      }
    } catch {}
    return 'dashboard';
  });
  const [detailReturnTab, setDetailReturnTab] = useState<ActiveTab>('dashboard');
  const [expandedProfileTrips, setExpandedProfileTrips] = useState<Record<string, boolean>>({});
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const profileScrollTopRef = useRef<number>(0);
  const historyDepthRef = useRef<number>(0);
  const currentTabRef = useRef<ActiveTab>(currentTab);
  const detailReturnTabRef = useRef<ActiveTab>(detailReturnTab);
  const userRoleRef = useRef<UserRole>(userRole);
  const isLoggedInRef = useRef<boolean>(isLoggedIn);
  currentTabRef.current = currentTab;
  detailReturnTabRef.current = detailReturnTab;
  userRoleRef.current = userRole;
  isLoggedInRef.current = isLoggedIn;
  const [selectedDealerId, setSelectedDealerId] = useState<string>(
    trip.stops[0]?.id || ''
  );

  // Google Workspace Auth & Centralized Firestore Config
  const [isFirestoreAdmin, setIsFirestoreAdmin] = useState(false);
  const [cloudPrimarySheet, setCloudPrimarySheet] = useState<SheetConnectionConfig | null>(null);
  const [isSheetsModalOpen, setIsSheetsModalOpen] = useState(false);
  const [isCheckoutModalOpen, setIsCheckoutModalOpen] = useState(false);
  const [isSubmittingCheckout, setIsSubmittingCheckout] = useState(false);

  const [sheetConnection, setSheetConnection] = useState<SheetConnectionConfig | null>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_SHEET_CONFIG);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return null;
      }
    }
    return null;
  });

  const [handoverSheetConfirm, setHandoverSheetConfirm] = useState<{
    payload: SheetConfirmPayload;
    dealerStop: DealerStop;
    confirmationData: HandoverConfirmation;
    tripSnapshot: DeliveryTrip;
  } | null>(null);

  const [resetSimConfirm, setResetSimConfirm] = useState<{
    payload: SheetConfirmPayload;
    tripSnapshot: DeliveryTrip;
  } | null>(null);


  // Success Toast State
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const manualSheetOverrideRef = useRef<boolean>(false);
  const lastCloudSpreadsheetIdRef = useRef<string | null>(null);
  const lastGoogleEmailRef = useRef<string | null>(null);

  // Initialize Firebase Google Auth listener
  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (user, token) => {
        lastGoogleEmailRef.current = user.email?.toLowerCase() || null;
        setGoogleUser(user);
        setGoogleAccessToken(token);
      },
      (user) => {
        if (user?.email) {
          lastGoogleEmailRef.current = user.email.toLowerCase();
        }
        setGoogleUser(user);
        setGoogleAccessToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  // Subscribe to centralized Google Sheet config in Firestore once user is verified
  useEffect(() => {
    if (!googleUser || !googleUser.emailVerified) {
      setIsFirestoreAdmin(false);
      setCloudPrimarySheet(null);
      return;
    }

    let cancelled = false;
    checkIsFirestoreAdmin(googleUser)
      .then((adminFlag) => {
        if (!cancelled) setIsFirestoreAdmin(adminFlag);
      })
      .catch(() => {
        if (!cancelled) setIsFirestoreAdmin(false);
      });

    const unsub = subscribePrimarySheetConfig((cloudCfg) => {
      setCloudPrimarySheet(cloudCfg);
      if (cloudCfg) {
        const prevCloudId = lastCloudSpreadsheetIdRef.current;
        const cloudChangedOnServer =
          prevCloudId !== null && cloudCfg.spreadsheetId !== prevCloudId;
        lastCloudSpreadsheetIdRef.current = cloudCfg.spreadsheetId;

        if (manualSheetOverrideRef.current && !cloudChangedOnServer) {
          return;
        }
        if (cloudChangedOnServer) {
          manualSheetOverrideRef.current = false;
        }

        setSheetConnection((prev) => ({
          ...cloudCfg,
          unitSheet:
            cloudCfg.unitSheet ||
            (prev?.spreadsheetId === cloudCfg.spreadsheetId ? prev.unitSheet : ''),
          suratJalanSheet:
            cloudCfg.suratJalanSheet ||
            (prev?.spreadsheetId === cloudCfg.spreadsheetId ? prev.suratJalanSheet : undefined),
          dealerSheet:
            cloudCfg.dealerSheet ||
            (prev?.spreadsheetId === cloudCfg.spreadsheetId ? prev.dealerSheet : undefined),
          vehiclePlateFilter:
            prev?.spreadsheetId === cloudCfg.spreadsheetId ? prev.vehiclePlateFilter : undefined,
          lastSyncedAt:
            prev?.spreadsheetId === cloudCfg.spreadsheetId ? prev.lastSyncedAt : undefined,
        }));
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [googleUser]);

  const stripInlineMediaFromTrips = (
    trips: DeliveryTrip[],
    keepTripId?: string
  ): DeliveryTrip[] =>
    trips.map((t) => {
      if (keepTripId && t.id === keepTripId) return t;
      return {
        ...t,
        originDepo: t.originDepo
          ? {
              ...t.originDepo,
              checkoutPhotoUrl: t.originDepo.checkoutPhotoUrl?.startsWith('data:image/')
                ? undefined
                : t.originDepo.checkoutPhotoUrl,
            }
          : t.originDepo,
        stops: t.stops.map((s) =>
          s.confirmation
            ? {
                ...s,
                confirmation: {
                  ...s.confirmation,
                  photoEvidenceUrl: s.confirmation.photoEvidenceUrl?.startsWith('data:image/')
                    ? ''
                    : s.confirmation.photoEvidenceUrl,
                  signatureDataUrl: s.confirmation.signatureDataUrl?.startsWith('data:image/')
                    ? ''
                    : s.confirmation.signatureDataUrl,
                },
              }
            : s
        ),
      };
    });

  // Sync non-sensitive session metadata to LocalStorage safely (10-minute sliding session)
  const refreshSessionActivity = (forceWrite = false) => {
    if (!isLoggedIn || userRole === 'public') return;
    const nowMs = Date.now();
    const nextExpiry = nowMs + SESSION_DURATION_MS;
    sessionExpiresAtRef.current = nextExpiry;
    if (forceWrite || nowMs - lastSessionWriteRef.current >= 15000) {
      lastSessionWriteRef.current = nowMs;
      try {
        localStorage.setItem(
          STORAGE_KEY_AUTH,
          JSON.stringify({ isLoggedIn, userRole, currentUser, expiresAt: nextExpiry })
        );
      } catch {
        // ignore storage quota errors for auth metadata
      }
    }
  };

  useEffect(() => {
    try {
      if (!isLoggedIn) {
        localStorage.removeItem(STORAGE_KEY_AUTH);
        sessionExpiresAtRef.current = 0;
        return;
      }
      const nextExpiry =
        userRole === 'public'
          ? 0
          : Math.max(sessionExpiresAtRef.current, Date.now() + SESSION_DURATION_MS);
      sessionExpiresAtRef.current = nextExpiry;
      lastSessionWriteRef.current = Date.now();
      localStorage.setItem(
        STORAGE_KEY_AUTH,
        JSON.stringify({ isLoggedIn, userRole, currentUser, expiresAt: nextExpiry })
      );
    } catch {
      // ignore storage quota errors for auth metadata
    }
  }, [isLoggedIn, userRole, currentUser]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_TRUCK_TRIPS, JSON.stringify(truckTrips));
    } catch {
      try {
        const activeOnly = stripInlineMediaFromTrips(truckTrips, activeTripId);
        localStorage.setItem(STORAGE_KEY_TRUCK_TRIPS, JSON.stringify(activeOnly));
      } catch {
        try {
          const compactAll = stripInlineMediaFromTrips(truckTrips);
          localStorage.setItem(STORAGE_KEY_TRUCK_TRIPS, JSON.stringify(compactAll));
        } catch {
          // Keep full trips in React memory even if browser localStorage is full
        }
      }
    }
  }, [truckTrips, activeTripId]);

  useEffect(() => {
    try {
      if (activeTripId) {
        localStorage.setItem(STORAGE_KEY_ACTIVE_TRIP, activeTripId);
      } else {
        localStorage.removeItem(STORAGE_KEY_ACTIVE_TRIP);
      }
    } catch {
      // ignore storage quota error
    }
  }, [activeTripId]);

  useEffect(() => {
    try {
      if (sheetConnection) {
        localStorage.setItem(STORAGE_KEY_SHEET_CONFIG, JSON.stringify(sheetConnection));
      } else {
        localStorage.removeItem(STORAGE_KEY_SHEET_CONFIG);
      }
    } catch {
      // ignore storage quota error
    }
  }, [sheetConnection]);

  const handleSelectTrip = (tripId: string) => {
    setActiveTripId(tripId);
    const nextTrip = truckTrips.find((t) => t.id === tripId);
    if (nextTrip) {
      const nextStop = nextTrip.stops.find((s) => s.status !== 'completed') || nextTrip.stops[0];
      setSelectedDealerId(nextStop?.id || '');
    }
  };

  const showToast = (msg: string, durationMs = 5000) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, durationMs);
  };

  const applyDriverMappingToSession = (mapping: DriverMappingRecord) => {
    setUserRole(mapping.role);
    if (mapping.driverName) {
      setCurrentUser(mapping.driverName);
    }
    if (mapping.role === 'driver') {
      setCurrentTab((prev) => (prev === 'fleet' || prev === 'public' ? 'dashboard' : prev));
    }
  };

  const autoSyncSheetForUser = async (
    accessToken: string,
    user: User,
    config: SheetConnectionConfig | null
  ): Promise<boolean> => {
    if (!accessToken || !config?.spreadsheetId || !config?.jadwalSheet || !user.email) {
      return false;
    }

    try {
      let resolvedDriverTab = config.driverSheet || '';
      let resolvedSuratJalanTab = config.suratJalanSheet || '';
      let resolvedDealerTab = config.dealerSheet || '';
      let resolvedUnitTab = config.unitSheet || '';
      const resolvedLogTab = config.logSheet || '';

      if (!resolvedDriverTab || !resolvedSuratJalanTab || !resolvedDealerTab || !resolvedUnitTab) {
        const meta = await getSpreadsheetMetadata(accessToken, config.spreadsheetId);
        if (!resolvedDriverTab) {
          const foundDriver = meta.sheets.find((s) =>
            ['master_driver', 'master driver', 'mapping_driver', 'driver_mapping', 'akun'].some(
              (k) => s.title.toLowerCase().includes(k)
            )
          );
          if (foundDriver) {
            resolvedDriverTab = foundDriver.title;
          }
        }
        if (!resolvedSuratJalanTab) {
          const foundSJ = meta.sheets.find(
            (s) =>
              s.title !== config.jadwalSheet &&
              s.title !== config.logSheet &&
              ['surat_jalan', 'surat jalan', 'suratjalan'].some((k) =>
                s.title.toLowerCase().includes(k)
              )
          );
          resolvedSuratJalanTab = foundSJ ? foundSJ.title : '';
        }
        if (!resolvedDealerTab) {
          const foundDealer = meta.sheets.find(
            (s) =>
              s.title !== config.jadwalSheet &&
              s.title !== config.logSheet &&
              ['master_dealer', 'master dealer', 'daftar_dealer', 'dealer_master'].some((k) =>
                s.title.toLowerCase().includes(k)
              )
          );
          resolvedDealerTab = foundDealer ? foundDealer.title : '';
        }
        if (!resolvedUnitTab) {
          resolvedUnitTab = findUnitTabTitle(
            meta.sheets.map((s) => s.title),
            [
              config.jadwalSheet,
              resolvedSuratJalanTab,
              resolvedDealerTab,
              resolvedDriverTab,
              resolvedLogTab,
            ]
          );
        }
      }

      let matchedMapping: DriverMappingRecord | null = null;
      let allMappings: DriverMappingRecord[] = [];
      let effectivePlateFilter = config.vehiclePlateFilter || '';

      const companionTabs = [
        resolvedDriverTab,
        resolvedSuratJalanTab,
        resolvedDealerTab,
        resolvedUnitTab,
      ].filter(Boolean);

      const [batchedCompanion, jadwalRows] = await Promise.all([
        companionTabs.length > 0
          ? readMultipleSheetValues(accessToken, config.spreadsheetId, companionTabs)
          : Promise.resolve({} as Record<string, string[][]>),
        readTripSheetValues(accessToken, config.spreadsheetId, config.jadwalSheet),
      ]);

      if (resolvedDriverTab) {
        const driverRows = batchedCompanion[resolvedDriverTab] || [];
        const mappingRes = findDriverMappingByEmail(driverRows, user.email);
        if (mappingRes.hasAnyMappings && !mappingRes.matched) {
          setTruckTrips([]);
          setActiveTripId('');
          setSelectedDealerId('');
          setIsSheetsModalOpen(true);
          showToast(
            `⚠️ Email ${user.email} belum terdaftar di tab ${resolvedDriverTab}. Hubungi Admin.`
          );
          return true;
        }

        if (mappingRes.matched) {
          matchedMapping = mappingRes.matched;
          applyDriverMappingToSession(mappingRes.matched);
          if (mappingRes.matched.role === 'driver' && mappingRes.matched.vehiclePlate) {
            effectivePlateFilter = mappingRes.matched.vehiclePlate;
          } else if (mappingRes.matched.role === 'admin') {
            allMappings = parseAllDriverMappings(driverRows);
            effectivePlateFilter = '';
          }
        }
      }

      const suratJalanRows = resolvedSuratJalanTab
        ? batchedCompanion[resolvedSuratJalanTab] || []
        : [];
      const dealerRows = resolvedDealerTab ? batchedCompanion[resolvedDealerTab] || [] : [];
      const unitRows = resolvedUnitTab ? batchedCompanion[resolvedUnitTab] || [] : [];

      const { truckTrips: parsedTrips, importedCount, primaryTripId } = parseSheetsToTrips(
        jadwalRows,
        unitRows,
        truckTrips,
        {
          vehiclePlateFilter: effectivePlateFilter || undefined,
          driverMapping: matchedMapping,
          allDriverMappings: allMappings,
          userEmailFilter: user.email,
          suratJalanRows,
          dealerRows,
        }
      );

      const nowTime =
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';

      setTruckTrips(parsedTrips);
      setActiveTripId(primaryTripId);
      const primaryTrip =
        parsedTrips.find((t) => t.id === primaryTripId) || parsedTrips[0];
      const nextStop =
        primaryTrip?.stops.find((s) => s.status !== 'completed') || primaryTrip?.stops[0];
      setSelectedDealerId(nextStop?.id || '');
      setSheetConnection((prev) =>
        prev
          ? {
              ...prev,
              unitSheet: resolvedUnitTab || prev.unitSheet,
              suratJalanSheet: resolvedSuratJalanTab || prev.suratJalanSheet,
              dealerSheet: resolvedDealerTab || prev.dealerSheet,
              logSheet: resolvedLogTab || prev.logSheet,
              driverSheet: resolvedDriverTab || undefined,
              photoUploadWebAppUrl: config.photoUploadWebAppUrl ?? prev.photoUploadWebAppUrl,
              vehiclePlateFilter: effectivePlateFilter || undefined,
              lastSyncedAt: nowTime,
            }
          : prev
      );

      const labelName = matchedMapping?.driverName || user.displayName || user.email;
      const plateText = primaryTrip?.vehiclePlate && primaryTrip.vehiclePlate !== '-'
        ? ` (${primaryTrip.vehiclePlate})`
        : '';
      const tripCountInfo = parsedTrips.length > 1 ? ` · ${parsedTrips.length} trip` : '';
      showToast(`✓ ${importedCount} jadwal dimuat untuk ${labelName}${plateText}${tripCountInfo}`);
      return true;
    } catch (err) {
      if (err instanceof GoogleAuthExpiredError) {
        clearCachedGoogleToken();
        setGoogleAccessToken(null);
      }
      setTruckTrips([]);
      setActiveTripId('');
      setSelectedDealerId('');
      setIsSheetsModalOpen(true);
      const msg = err instanceof Error ? err.message : 'Gagal memuat jadwal dari Google Sheet.';
      showToast(`⚠️ ${msg}`);
      return true;
    }
  };

  const resolveSheetConfigForUser = async (
    ignoreManualOverride = false
  ): Promise<SheetConnectionConfig | null> => {
    try {
      const cloudCfg = await fetchPrimarySheetConfig();
      if (cloudCfg) {
        setCloudPrimarySheet(cloudCfg);
        lastCloudSpreadsheetIdRef.current = cloudCfg.spreadsheetId;
        if (manualSheetOverrideRef.current && !ignoreManualOverride && sheetConnection) {
          return sheetConnection;
        }
        const mergedCfg: SheetConnectionConfig = {
          ...cloudCfg,
          unitSheet:
            cloudCfg.unitSheet ||
            (sheetConnection?.spreadsheetId === cloudCfg.spreadsheetId
              ? sheetConnection.unitSheet
              : ''),
          suratJalanSheet:
            cloudCfg.suratJalanSheet ||
            (sheetConnection?.spreadsheetId === cloudCfg.spreadsheetId
              ? sheetConnection.suratJalanSheet
              : undefined),
          dealerSheet:
            cloudCfg.dealerSheet ||
            (sheetConnection?.spreadsheetId === cloudCfg.spreadsheetId
              ? sheetConnection.dealerSheet
              : undefined),
          vehiclePlateFilter:
            sheetConnection?.spreadsheetId === cloudCfg.spreadsheetId
              ? sheetConnection.vehiclePlateFilter
              : undefined,
          lastSyncedAt:
            sheetConnection?.spreadsheetId === cloudCfg.spreadsheetId
              ? sheetConnection.lastSyncedAt
              : undefined,
        };
        setSheetConnection(mergedCfg);
        return mergedCfg;
      }
    } catch {
      // Fall back to local connection config if Firestore settings read is unavailable
    }
    return sheetConnection;
  };

  const handleGoogleSignIn = async (options?: { forceConsent?: boolean }) => {
    const prevEmail = lastGoogleEmailRef.current;
    const result = await googleSignIn({
      forceConsent: options?.forceConsent,
      loginHint: options?.forceConsent ? googleUser?.email : undefined,
    });
    if (result) {
      sessionExpiresAtRef.current = Date.now() + SESSION_DURATION_MS;
      refreshSessionActivity(true);
      const nextEmail = result.user.email?.toLowerCase() || null;
      const switchedAccount = !!prevEmail && !!nextEmail && prevEmail !== nextEmail;
      lastGoogleEmailRef.current = nextEmail;
      if (switchedAccount) {
        manualSheetOverrideRef.current = false;
        setTruckTrips([]);
        setActiveTripId('');
        setSelectedDealerId('');
      }

      setGoogleUser(result.user);
      setGoogleAccessToken(result.accessToken);
      checkIsFirestoreAdmin(result.user)
        .then(setIsFirestoreAdmin)
        .catch(() => setIsFirestoreAdmin(false));

      const activeCfg = await resolveSheetConfigForUser(switchedAccount);
      const synced = await autoSyncSheetForUser(
        result.accessToken,
        result.user,
        activeCfg
      );
      if (options?.forceConsent) {
        showToast('✓ Akses Google Drive & Sheets berhasil diperbarui.');
      } else if (synced) {
        showToast(`✓ Jadwal berhasil dimuat otomatis untuk ${result.user.displayName || result.user.email}`);
      } else {
        showToast(`✓ Akun Google terhubung (${result.user.email || result.user.displayName})`);
      }
    }
  };

  const handleGoogleSignOut = async () => {
    await googleLogout();
    manualSheetOverrideRef.current = false;
    lastGoogleEmailRef.current = null;
    setGoogleUser(null);
    setGoogleAccessToken(null);
    setIsFirestoreAdmin(false);
    setCloudPrimarySheet(null);
    setSheetConnection(null);
    setTruckTrips([]);
    setActiveTripId('');
    setSelectedDealerId('');
    try {
      localStorage.removeItem(STORAGE_KEY_SHEET_CONFIG);
      localStorage.removeItem(STORAGE_KEY_TRUCK_TRIPS);
      localStorage.removeItem(STORAGE_KEY_ACTIVE_TRIP);
    } catch {}
    showToast('Sesi akun Google diputuskan. Silakan login dengan akun Google baru.');
  };

  const handleLogin = (role: UserRole, username: string) => {
    sessionExpiresAtRef.current = role === 'public' ? 0 : Date.now() + SESSION_DURATION_MS;
    lastSessionWriteRef.current = Date.now();
    setIsLoggedIn(true);
    setUserRole(role);
    setCurrentUser(username);
    setCurrentTab(role === 'public' ? 'public' : 'dashboard');
    showToast(`Selamat datang, ${username}!`);
  };

  const handleLoginWithGoogle = async (role: UserRole) => {
    const prevEmail = lastGoogleEmailRef.current;
    const result = await googleSignIn();
    if (result) {
      sessionExpiresAtRef.current = role === 'public' ? 0 : Date.now() + SESSION_DURATION_MS;
      lastSessionWriteRef.current = Date.now();
      const nextEmail = result.user.email?.toLowerCase() || null;
      const switchedAccount = !!prevEmail && !!nextEmail && prevEmail !== nextEmail;
      lastGoogleEmailRef.current = nextEmail;
      if (switchedAccount) {
        manualSheetOverrideRef.current = false;
        setTruckTrips([]);
        setActiveTripId('');
        setSelectedDealerId('');
      }

      setGoogleUser(result.user);
      setGoogleAccessToken(result.accessToken);
      setIsLoggedIn(true);
      setUserRole(role);
      setCurrentUser(result.user.displayName || result.user.email || 'Pengguna Google');
      setCurrentTab(role === 'public' ? 'public' : 'dashboard');

      checkIsFirestoreAdmin(result.user)
        .then(setIsFirestoreAdmin)
        .catch(() => setIsFirestoreAdmin(false));

      const activeCfg = await resolveSheetConfigForUser(switchedAccount);
      const synced = await autoSyncSheetForUser(
        result.accessToken,
        result.user,
        activeCfg
      );
      if (synced) {
        showToast(`✓ Masuk berhasil & jadwal otomatis dimuat!`);
      } else {
        setIsSheetsModalOpen(true);
        showToast(`Selamat datang, ${result.user.displayName || result.user.email}!`);
      }
    }
  };

  const handleLogout = async (dueToTimeout = false) => {
    manualSheetOverrideRef.current = false;
    lastGoogleEmailRef.current = null;
    sessionExpiresAtRef.current = 0;
    setIsLoggedIn(false);
    setUserRole('driver');
    setCurrentTab('dashboard');
    setDetailReturnTab('dashboard');
    setExpandedProfileTrips({});
    profileScrollTopRef.current = 0;
    historyDepthRef.current = 0;
    try {
      window.history.replaceState(
        { damtrackNav: true, tab: 'dashboard' } satisfies AppHistoryState,
        ''
      );
    } catch {}
    setTruckTrips([]);
    setActiveTripId('');
    setSelectedDealerId('');
    setIsFirestoreAdmin(false);
    setCloudPrimarySheet(null);
    setSheetConnection((prev) =>
      prev ? { ...prev, vehiclePlateFilter: undefined } : prev
    );
    localStorage.removeItem(STORAGE_KEY_AUTH);
    try {
      await googleLogout();
      setGoogleUser(null);
      setGoogleAccessToken(null);
    } catch {}
    if (dueToTimeout) {
      showToast('Sesi 10 menit berakhir karena tidak ada aktivitas. Silakan masuk kembali.');
    }
  };

  // Clean up expired session detected on initial mount
  useEffect(() => {
    if (initialAuthSession.wasExpired) {
      googleLogout().catch(() => {});
      showToast('Sesi 10 menit berakhir karena tidak ada aktivitas. Silakan masuk kembali.');
    }
  }, [initialAuthSession.wasExpired]);

  // Keep 10-minute sliding session active while user interacts or returns within 10 minutes
  useEffect(() => {
    if (!isLoggedIn || userRole === 'public') return;

    const handleActivity = () => {
      refreshSessionActivity(false);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (sessionExpiresAtRef.current > 0 && Date.now() > sessionExpiresAtRef.current) {
        handleLogout(true);
        return;
      }
      refreshSessionActivity(true);
      if (googleUser?.email && !getGoogleAccessToken()) {
        ensureGoogleAccessToken({
          allowPopup: false,
          loginHint: googleUser.email,
        })
          .then((res) => {
            if (res.accessToken) {
              setGoogleAccessToken(res.accessToken);
            }
          })
          .catch(() => {});
      }
    };

    window.addEventListener('pointerdown', handleActivity, { passive: true });
    window.addEventListener('keydown', handleActivity, { passive: true });
    window.addEventListener('touchstart', handleActivity, { passive: true });
    window.addEventListener('scroll', handleActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const intervalId = window.setInterval(() => {
      if (sessionExpiresAtRef.current > 0 && Date.now() > sessionExpiresAtRef.current) {
        handleLogout(true);
      } else if (googleUser?.email) {
        ensureGoogleAccessToken({
          allowPopup: false,
          loginHint: googleUser.email,
        })
          .then((res) => {
            if (res.accessToken && res.accessToken !== getGoogleAccessToken()) {
              setGoogleAccessToken(res.accessToken);
            }
          })
          .catch(() => {});
      }
    }, 15000);

    return () => {
      window.removeEventListener('pointerdown', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
      window.removeEventListener('scroll', handleActivity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [isLoggedIn, userRole, currentUser, googleUser]);

  const pushTabHistory = (state: Omit<AppHistoryState, 'damtrackNav'>) => {
    try {
      const payload: AppHistoryState = { damtrackNav: true, ...state };
      window.history.pushState(payload, '');
      historyDepthRef.current += 1;
    } catch {
      // Ignore History API errors in restricted iframe/sandbox contexts
    }
  };

  const handleSelectDealer = (
    dealer: DealerStop,
    tripId?: string,
    returnTab?: ActiveTab
  ) => {
    if (currentTab === 'profile' && mainScrollRef.current) {
      profileScrollTopRef.current = mainScrollRef.current.scrollTop;
    }
    const resolvedTripId = tripId || trip.id;
    if (tripId) {
      setActiveTripId(tripId);
    }
    const resolvedReturnTab =
      returnTab ?? (currentTab !== 'detail' ? currentTab : detailReturnTab);
    setDetailReturnTab(resolvedReturnTab);
    setSelectedDealerId(dealer.id);
    setCurrentTab('detail');
    pushTabHistory({
      tab: 'detail',
      detailReturnTab: resolvedReturnTab,
      selectedDealerId: dealer.id,
      tripId: resolvedTripId,
    });
  };

  const handleConfirmHandover = (dealerId: string, confirmationData: HandoverConfirmation) => {
    const seqLock = getTripSequentialLock(trip.id, armadaTrips);
    if (seqLock.isLocked && seqLock.lockMessage) {
      showToast(`⚠️ ${seqLock.lockMessage}`);
      return;
    }

    if (!getTripMetrics(trip).isDeparted) {
      showToast('⚠️ Lakukan Check Out Gudang terlebih dahulu sebelum serah terima dealer!');
      return;
    }

    const targetTripId = trip.id;
    setTruckTrips((prevTrips) =>
      prevTrips.map((prevTrip) => {
        if (prevTrip.id !== targetTripId) return prevTrip;
        const stopIndex = prevTrip.stops.findIndex((s) => s.id === dealerId);
        if (stopIndex === -1) return prevTrip;

        const isLastStop = stopIndex === prevTrip.stops.length - 1;
        const updatedStops = [...prevTrip.stops];

        const currentStop = updatedStops[stopIndex];
        const calculatedDuration =
          computeLeadTimeFromCheckout(
            prevTrip.originDepo.departureDate,
            prevTrip.originDepo.departureTime,
            confirmationData.confirmedIsoDate,
            confirmationData.confirmedTime,
            currentStop.travelDurationFromDepo
          ) || currentStop.travelDurationFromDepo;

        updatedStops[stopIndex] = {
          ...currentStop,
          status: 'completed',
          actionTime: confirmationData.confirmedTime,
          travelDurationFromDepo: calculatedDuration,
          confirmation: confirmationData,
          units: currentStop.units.map((u) => ({ ...u, status: 'received' })),
        };

        const finalizedStops = updatedStops.map((s, idx) =>
          idx !== stopIndex && s.status !== 'completed'
            ? { ...s, status: 'in_transit' as const }
            : s
        );

        const allCompleted = finalizedStops.every((s) => s.status === 'completed');

        return {
          ...prevTrip,
          originDepo: {
            ...prevTrip.originDepo,
            status: 'departed',
          },
          stops: finalizedStops,
          overallStatus: isLastStop || allCompleted ? 'completed' : 'in_progress',
          completedTime: isLastStop || allCompleted ? confirmationData.confirmedTime : undefined,
          currentStopIndex: isLastStop ? stopIndex : stopIndex + 1,
        };
      })
    );

    const confirmedStop = trip.stops.find((s) => s.id === dealerId);
    const isLast = trip.stops.findIndex((s) => s.id === dealerId) === trip.stops.length - 1;
    if (isLast) {
      showToast('Pengiriman Selesai');
    } else {
      showToast('Serah Terima Berhasil');
    }

    if (confirmedStop) {
      publishLiveTruckLocation(
        trip.vehiclePlate,
        trip.id,
        confirmedStop.coordinates,
        isLast ? 'completed' : 'in_progress',
        trip.driverName
      );
    }

    if (sheetConnection && confirmedStop) {
      const currentTrip = trip;
      const currentStop = confirmedStop;
      const currentConfirmation = confirmationData;
      const currentSheetConnection = sheetConnection;
      refreshSessionActivity(true);
      (async () => {
        try {
          let token = googleAccessToken || getGoogleAccessToken();
          if (!token) {
            const ensured = await ensureGoogleAccessToken({
              allowPopup: false,
              loginHint: googleUser?.email,
            });
            token = ensured.accessToken;
            if (token) {
              setGoogleAccessToken(token);
            }
          }
          if (!token) {
            return;
          }

          let res;
          try {
            res = await updateStopStatusAndLogInSheet(
              token,
              currentSheetConnection,
              currentTrip,
              currentStop,
              currentConfirmation
            );
          } catch (err) {
            if (err instanceof GoogleAuthExpiredError) {
              const refreshed = await ensureGoogleAccessToken({
                allowPopup: false,
                forceRefresh: true,
                loginHint: googleUser?.email,
              });
              if (!refreshed.accessToken) {
                throw err;
              }
              setGoogleAccessToken(refreshed.accessToken);
              res = await updateStopStatusAndLogInSheet(
                refreshed.accessToken,
                currentSheetConnection,
                currentTrip,
                currentStop,
                currentConfirmation
              );
            } else {
              throw err;
            }
          }

          if (res.uploadedPhotoUrl) {
            const targetTripId = currentTrip.id;
            const targetStopId = currentStop.id;
            const driveImgUrl = res.uploadedPhotoUrl;
            setTruckTrips((prevTrips) =>
              prevTrips.map((prevTrip) => {
                if (prevTrip.id !== targetTripId) return prevTrip;
                return {
                  ...prevTrip,
                  stops: prevTrip.stops.map((s) =>
                    s.id === targetStopId && s.confirmation
                      ? {
                          ...s,
                          confirmation: {
                            ...s.confirmation,
                            photoEvidenceUrl: driveImgUrl,
                          },
                        }
                      : s
                  ),
                };
              })
            );
          }
          const nowTime =
            new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) +
            ' WIB';
          setSheetConnection((prev) => (prev ? { ...prev, lastSyncedAt: nowTime } : prev));
        } catch (err) {
          console.warn('Background Sheet handover sync failed:', err);
        }
      })();
    }
  };

  const handleConfirmSheetHandoverSync = async () => {
    if (!handoverSheetConfirm || !sheetConnection) return;
    refreshSessionActivity(true);
    setHandoverSheetConfirm((prev) =>
      prev ? { ...prev, payload: { ...prev.payload, isLoading: true } } : null
    );
    try {
      let activeToken = googleAccessToken || getGoogleAccessToken();
      if (!activeToken) {
        const ensured = await ensureGoogleAccessToken({
          allowPopup: true,
          loginHint: googleUser?.email,
        });
        if (!ensured.accessToken) {
          setHandoverSheetConfirm(null);
          showToast('Login Google dibatalkan. Pembaruan belum dikirim ke Sheet.');
          return;
        }
        if (ensured.user) setGoogleUser(ensured.user);
        setGoogleAccessToken(ensured.accessToken);
        activeToken = ensured.accessToken;
      }

      let res;
      try {
        res = await updateStopStatusAndLogInSheet(
          activeToken,
          sheetConnection,
          handoverSheetConfirm.tripSnapshot,
          handoverSheetConfirm.dealerStop,
          handoverSheetConfirm.confirmationData
        );
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          clearCachedGoogleToken();
          setGoogleAccessToken(null);
          const reAuthRes = await ensureGoogleAccessToken({
            allowPopup: true,
            forceRefresh: true,
            loginHint: googleUser?.email,
          });
          if (!reAuthRes.accessToken) {
            throw err;
          }
          if (reAuthRes.user) setGoogleUser(reAuthRes.user);
          setGoogleAccessToken(reAuthRes.accessToken);
          res = await updateStopStatusAndLogInSheet(
            reAuthRes.accessToken,
            sheetConnection,
            handoverSheetConfirm.tripSnapshot,
            handoverSheetConfirm.dealerStop,
            handoverSheetConfirm.confirmationData
          );
        } else if (err instanceof GoogleDrivePermissionError) {
          const alreadyHasDrive = await hasDriveFileScope(activeToken);
          if (alreadyHasDrive) {
            throw err;
          }
          const reAuthRes = await ensureGoogleAccessToken({
            allowPopup: true,
            forceConsent: true,
            loginHint: googleUser?.email,
          });
          if (!reAuthRes.accessToken) {
            throw err;
          }
          if (reAuthRes.user) setGoogleUser(reAuthRes.user);
          setGoogleAccessToken(reAuthRes.accessToken);
          res = await updateStopStatusAndLogInSheet(
            reAuthRes.accessToken,
            sheetConnection,
            handoverSheetConfirm.tripSnapshot,
            handoverSheetConfirm.dealerStop,
            handoverSheetConfirm.confirmationData
          );
        } else {
          throw err;
        }
      }
      if (res.uploadedPhotoUrl) {
        const targetTripId = handoverSheetConfirm.tripSnapshot.id;
        const targetStopId = handoverSheetConfirm.dealerStop.id;
        const driveImgUrl = res.uploadedPhotoUrl;
        setTruckTrips((prevTrips) =>
          prevTrips.map((prevTrip) => {
            if (prevTrip.id !== targetTripId) return prevTrip;
            return {
              ...prevTrip,
              stops: prevTrip.stops.map((s) =>
                s.id === targetStopId && s.confirmation
                  ? {
                      ...s,
                      confirmation: {
                        ...s.confirmation,
                        photoEvidenceUrl: driveImgUrl,
                      },
                    }
                  : s
              ),
            };
          })
        );
      }
      const nowTime =
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
      setSheetConnection((prev) =>
        prev
          ? {
              ...prev,
              suratJalanSheet: res.resolvedSuratJalanSheet || prev.suratJalanSheet,
              lastSyncedAt: nowTime,
            }
          : prev
      );
      setHandoverSheetConfirm(null);
      if (res.statusUpdated) {
        showToast('Serah Terima Berhasil');
      } else {
        showToast('Serah Terima Berhasil');
      }
    } catch (err) {
      setHandoverSheetConfirm(null);
      if (err instanceof GoogleAuthExpiredError) {
        clearCachedGoogleToken();
        setGoogleAccessToken(null);
        setIsSheetsModalOpen(true);
        showToast('Sesi Google berakhir. Silakan Sign in with Google untuk mengirim ke Sheet.');
      } else if (err instanceof GoogleDrivePermissionError) {
        setIsSheetsModalOpen(true);
        showToast(
          '⚠️ Foto belum tersimpan: centang izin Google Drive saat login Google lalu coba kirim lagi.'
        );
      } else {
        const msg = err instanceof Error ? err.message : 'Gagal memperbarui Google Sheet.';
        showToast(`⚠️ ${msg}`);
      }
    }
  };

  const handleConfirmWarehouseCheckout = async (
    departureDate: string,
    departureTime: string,
    actualLocation: GeotagInfo,
    photoEvidenceUrl: string
  ) => {
    const targetTrip = trip;
    const seqLock = getTripSequentialLock(targetTrip.id, armadaTrips);
    if (seqLock.isLocked && seqLock.lockMessage) {
      setIsSubmittingCheckout(false);
      setIsCheckoutModalOpen(false);
      showToast(`⚠️ ${seqLock.lockMessage}`);
      return;
    }
    setIsSubmittingCheckout(true);

    setTruckTrips((prevTrips) =>
      prevTrips.map((prevTrip) => {
        if (prevTrip.id !== targetTrip.id) return prevTrip;
        const updatedStops = prevTrip.stops.map((s) => {
          const computedEta = computeEtaTime(departureTime, s.standardTravelDuration);
          const nextEta = computedEta || s.eta;
          if (s.status === 'pending') {
            return { ...s, status: 'in_transit' as const, eta: nextEta };
          }
          return computedEta ? { ...s, eta: nextEta } : s;
        });
        const allCompleted = updatedStops.every((s) => s.status === 'completed');

        return {
          ...prevTrip,
          departureTime,
          overallStatus: allCompleted ? 'completed' : 'in_progress',
          originDepo: {
            ...prevTrip.originDepo,
            departureDate,
            departureTime,
            status: 'departed',
            checkoutLocation: actualLocation,
            checkoutPhotoUrl: photoEvidenceUrl || prevTrip.originDepo.checkoutPhotoUrl,
          },
          stops: updatedStops,
        };
      })
    );

    if (actualLocation && actualLocation.latitude && actualLocation.longitude) {
      publishLiveTruckLocation(
        targetTrip.vehiclePlate,
        targetTrip.id,
        [actualLocation.latitude, actualLocation.longitude],
        'departed',
        targetTrip.driverName
      );
    }

    let sheetUpdated = false;
    let addedColsNote = '';
    let photoWarningNote = '';
    let unmatchedWarning = false;
    if (sheetConnection) {
      refreshSessionActivity(true);
      try {
        let activeToken = googleAccessToken || getGoogleAccessToken();
        if (!activeToken) {
          const ensured = await ensureGoogleAccessToken({
            allowPopup: true,
            loginHint: googleUser?.email,
          }).catch(() => ({ user: null, accessToken: null }));
          if (!ensured.accessToken) {
            setIsSubmittingCheckout(false);
            setIsCheckoutModalOpen(false);
            showToast(
              `✓ Check out tercatat (${departureTime}), namun Google Sheet belum diperbarui. Silakan hubungkan Google lalu klik Check Out lagi.`
            );
            return;
          }
          if (ensured.user) setGoogleUser(ensured.user);
          setGoogleAccessToken(ensured.accessToken);
          activeToken = ensured.accessToken;
        }

        let res;
        try {
          res = await updateWarehouseCheckoutInSheet(
            activeToken,
            sheetConnection,
            targetTrip,
            departureDate,
            departureTime,
            actualLocation,
            photoEvidenceUrl
          );
        } catch (err) {
          if (err instanceof GoogleAuthExpiredError) {
            clearCachedGoogleToken();
            setGoogleAccessToken(null);
            const signInRes = await ensureGoogleAccessToken({
              allowPopup: true,
              forceRefresh: true,
              loginHint: googleUser?.email,
            }).catch(() => ({ user: null, accessToken: null }));
            if (!signInRes.accessToken) {
              throw err;
            }
            if (signInRes.user) setGoogleUser(signInRes.user);
            setGoogleAccessToken(signInRes.accessToken);
            res = await updateWarehouseCheckoutInSheet(
              signInRes.accessToken,
              sheetConnection,
              targetTrip,
              departureDate,
              departureTime,
              actualLocation,
              photoEvidenceUrl
            );
          } else if (err instanceof GoogleDrivePermissionError) {
            const alreadyHasDrive = await hasDriveFileScope(activeToken);
            if (alreadyHasDrive) {
              throw err;
            }
            const signInRes = await ensureGoogleAccessToken({
              allowPopup: true,
              forceConsent: true,
              loginHint: googleUser?.email,
            }).catch(() => ({ user: null, accessToken: null }));
            if (!signInRes.accessToken) {
              throw err;
            }
            if (signInRes.user) setGoogleUser(signInRes.user);
            setGoogleAccessToken(signInRes.accessToken);
            res = await updateWarehouseCheckoutInSheet(
              signInRes.accessToken,
              sheetConnection,
              targetTrip,
              departureDate,
              departureTime,
              actualLocation,
              photoEvidenceUrl
            );
          } else {
            throw err;
          }
        }

        if (res.uploadedPhotoUrl) {
          const uploadedCheckoutUrl = res.uploadedPhotoUrl;
          setTruckTrips((prevTrips) =>
            prevTrips.map((prevTrip) =>
              prevTrip.id === targetTrip.id
                ? {
                    ...prevTrip,
                    originDepo: {
                      ...prevTrip.originDepo,
                      checkoutPhotoUrl: uploadedCheckoutUrl,
                    },
                  }
                : prevTrip
            )
          );
        }
        if (res.photoUploadWarning) {
          photoWarningNote = ` · Foto Drive gagal: ${res.photoUploadWarning}`;
        }
        if (res.updatedRows > 0) {
          sheetUpdated = true;
          if (res.columnsAdded.length > 0) {
            addedColsNote = ` (kolom baru: ${res.columnsAdded.join(', ')})`;
          }
          const nowTime =
            new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) +
            ' WIB';
          setSheetConnection((prev) =>
            prev
              ? {
                  ...prev,
                  suratJalanSheet: res.resolvedSuratJalanSheet || prev.suratJalanSheet,
                  dealerSheet: res.resolvedDealerSheet || prev.dealerSheet,
                  lastSyncedAt: nowTime,
                }
              : prev
          );
        } else {
          unmatchedWarning = true;
          if (res.resolvedSuratJalanSheet || res.resolvedDealerSheet) {
            setSheetConnection((prev) =>
              prev
                ? {
                    ...prev,
                    suratJalanSheet: res.resolvedSuratJalanSheet || prev.suratJalanSheet,
                    dealerSheet: res.resolvedDealerSheet || prev.dealerSheet,
                  }
                : prev
            );
          }
        }
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          clearCachedGoogleToken();
          setGoogleAccessToken(null);
          showToast(
            `✓ Check out tercatat (${departureTime}), sesi Google berakhir untuk update Sheet.`
          );
        } else if (err instanceof GoogleDrivePermissionError) {
          setIsSheetsModalOpen(true);
          showToast(
            `✓ Check out tercatat (${departureTime}), namun izin Google Drive diperlukan untuk menyimpan foto.`
          );
        } else {
          const msg = err instanceof Error ? err.message : 'Gagal sinkron ke Sheet';
          showToast(`✓ Check out tercatat (${departureTime}). Sheet: ${msg}`);
        }
        setIsSubmittingCheckout(false);
        setIsCheckoutModalOpen(false);
        return;
      }
    }

    setIsSubmittingCheckout(false);
    setIsCheckoutModalOpen(false);
    showToast('Check Out Berhasil');
  };

  const handleRequestResetSimulation = (tripId?: string) => {
    const targetTrip = (tripId ? truckTrips.find((t) => t.id === tripId) : undefined) || trip;
    if (targetTrip.stops.length === 0) return;
    const dealerNames = targetTrip.stops.map((s) => s.dealerName).join(', ');
    const tripLabel = targetTrip.tripCode ? ` · Trip ${targetTrip.tripCode}` : '';
    setResetSimConfirm({
      tripSnapshot: targetTrip,
      payload: {
        title: 'Reset Status & Simulasi Ulang',
        description:
          sheetConnection && googleAccessToken
            ? 'Mengembalikan status keberangkatan gudang dan seluruh dealer pada trip ini menjadi belum check out & belum serah terima (di aplikasi dan Google Sheet).'
            : 'Mengembalikan status keberangkatan gudang dan seluruh dealer pada trip ini menjadi belum check out & belum serah terima di aplikasi.',
        targetName: `${targetTrip.driverName} (${targetTrip.vehiclePlate})${tripLabel}`,
        details: [
          `Dealer: ${dealerNames}`,
          'Mengosongkan status Check Out Gudang (Tgl/Waktu Berangkat & Lokasi)',
          'Mengembalikan status dealer menjadi "Menunggu" agar bisa simulasi ulang',
        ],
        confirmLabel: 'Reset untuk Simulasi Ulang',
      },
    });
  };

  const handleConfirmResetSimulation = async () => {
    if (!resetSimConfirm) return;
    refreshSessionActivity(true);
    const targetTrip = resetSimConfirm.tripSnapshot;

    setResetSimConfirm((prev) =>
      prev ? { ...prev, payload: { ...prev.payload, isLoading: true } } : null
    );

    setTruckTrips((prevTrips) =>
      prevTrips.map((prevTrip) => {
        if (prevTrip.id !== targetTrip.id) return prevTrip;
        return {
          ...prevTrip,
          departureTime: '-',
          completedTime: undefined,
          overallStatus: 'ready',
          currentStopIndex: 0,
          originDepo: {
            ...prevTrip.originDepo,
            departureDate: '',
            departureTime: '-',
            status: 'pending',
            checkoutLocation: undefined,
            checkoutPhotoUrl: undefined,
          },
          stops: prevTrip.stops.map((s) => ({
            ...s,
            status: 'pending',
            actionTime: '',
            eta: '-',
            travelDurationFromDepo: '',
            confirmation: undefined,
            units: s.units.map((u) => ({ ...u, status: 'loaded' })),
          })),
        };
      })
    );

    let sheetSynced = false;
    if (sheetConnection) {
      let activeToken = googleAccessToken || getGoogleAccessToken();
      if (!activeToken && googleUser?.email) {
        const ensured = await ensureGoogleAccessToken({
          allowPopup: false,
          loginHint: googleUser.email,
        }).catch(() => ({ user: null, accessToken: null }));
        activeToken = ensured.accessToken;
        if (activeToken) setGoogleAccessToken(activeToken);
      }
      if (activeToken) {
        try {
          const res = await resetTripStatusesInSheet(
            activeToken,
            sheetConnection,
            targetTrip.vehiclePlate !== '-' ? targetTrip.vehiclePlate : undefined,
            targetTrip.driverName !== '-' ? targetTrip.driverName : undefined,
            targetTrip.stops.map((s) => s.suratJalanNo),
            targetTrip.tripCode
          );
          if (res.resetRows > 0) {
            sheetSynced = true;
            const nowTime =
              new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) +
              ' WIB';
            setSheetConnection((prev) => (prev ? { ...prev, lastSyncedAt: nowTime } : prev));
          }
        } catch (err) {
          if (err instanceof GoogleAuthExpiredError) {
            clearCachedGoogleToken();
            setGoogleAccessToken(null);
          }
          setResetSimConfirm(null);
          showToast(
            `✓ Status lokal ${targetTrip.driverName} direset. Hubungkan ulang Google untuk reset di Sheet.`
          );
          return;
        }
      }
    }

    setResetSimConfirm(null);
    showToast(
      sheetSynced
        ? `✓ Status ${targetTrip.driverName} & dealer direset ke belum check out (tersinkron ke Sheet)!`
        : `✓ Status ${targetTrip.driverName} & dealer direset ke belum check out. Siap simulasi ulang!`
    );
  };

  const handleAcknowledgeAlert = (alertId: string) => {
    setAlerts((prev) =>
      prev.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a))
    );
  };

  const navigateToTab = (tab: ActiveTab) => {
    if (currentTab === 'profile' && tab !== 'profile' && mainScrollRef.current) {
      profileScrollTopRef.current = mainScrollRef.current.scrollTop;
    }
    let resolvedTab = tab;
    if (userRole === 'public') {
      resolvedTab = tab === 'map' ? 'map' : 'public';
    } else if (userRole === 'driver' && tab === 'fleet') {
      resolvedTab = 'dashboard';
    }

    let nextReturnTab = detailReturnTab;
    let nextDealerId = selectedDealerId;
    if (resolvedTab === 'detail') {
      if (currentTab !== 'detail') {
        nextReturnTab = currentTab;
        setDetailReturnTab(currentTab);
      }
      const nextStop = trip.stops.find((s) => s.status !== 'completed') || trip.stops[0];
      if (!selectedDealerId && nextStop) {
        nextDealerId = nextStop.id;
        setSelectedDealerId(nextStop.id);
      }
    }

    if (resolvedTab !== currentTab) {
      pushTabHistory({
        tab: resolvedTab,
        detailReturnTab: nextReturnTab,
        selectedDealerId: resolvedTab === 'detail' ? nextDealerId : undefined,
        tripId: resolvedTab === 'detail' ? trip.id : undefined,
      });
    }
    setCurrentTab(resolvedTab);
  };

  const handleBackFromDetail = () => {
    const currentState = window.history.state as Partial<AppHistoryState> | null;
    if (
      historyDepthRef.current > 0 &&
      currentState?.damtrackNav &&
      currentState.tab === 'detail'
    ) {
      window.history.back();
      return;
    }
    navigateToTab(detailReturnTab);
  };

  // Seed initial history entry when logged in
  useEffect(() => {
    if (!isLoggedIn) return;
    try {
      const state = window.history.state as Partial<AppHistoryState> | null;
      if (!state?.damtrackNav) {
        window.history.replaceState(
          {
            damtrackNav: true,
            tab: currentTabRef.current,
            detailReturnTab: detailReturnTabRef.current,
          } satisfies AppHistoryState,
          ''
        );
      }
    } catch {}
  }, [isLoggedIn]);

  // Support Android/browser hardware Back button across Detail -> Profil and tabs
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (!isLoggedInRef.current) return;
      historyDepthRef.current = Math.max(0, historyDepthRef.current - 1);

      const state = event.state as Partial<AppHistoryState> | null;
      const prevTab = currentTabRef.current;

      if (prevTab === 'profile' && mainScrollRef.current) {
        profileScrollTopRef.current = mainScrollRef.current.scrollTop;
      }

      if (state?.damtrackNav && state.tab) {
        let nextTab = state.tab;
        if (userRoleRef.current === 'public' && nextTab !== 'public' && nextTab !== 'map') {
          nextTab = 'public';
        } else if (userRoleRef.current === 'driver' && nextTab === 'fleet') {
          nextTab = 'dashboard';
        }

        if (state.tripId) {
          setActiveTripId(state.tripId);
        }
        if (state.selectedDealerId) {
          setSelectedDealerId(state.selectedDealerId);
        }
        if (state.detailReturnTab) {
          setDetailReturnTab(state.detailReturnTab);
        }
        setCurrentTab(nextTab);
        return;
      }

      if (prevTab === 'detail') {
        const fallbackTab = detailReturnTabRef.current || 'dashboard';
        setCurrentTab(fallbackTab);
        try {
          window.history.replaceState(
            { damtrackNav: true, tab: fallbackTab } satisfies AppHistoryState,
            ''
          );
        } catch {}
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useLayoutEffect(() => {
    const mainEl = mainScrollRef.current;
    if (!mainEl) return;

    if (currentTab === 'profile') {
      const savedTop = profileScrollTopRef.current;
      mainEl.scrollTop = savedTop;
      const rafId = window.requestAnimationFrame(() => {
        if (mainScrollRef.current) {
          mainScrollRef.current.scrollTop = savedTop;
        }
      });
      return () => window.cancelAnimationFrame(rafId);
    }

    if (currentTab === 'detail') {
      mainEl.scrollTop = 0;
    }
  }, [currentTab]);

  useEffect(() => {
    if (userRole === 'public' && currentTab !== 'public' && currentTab !== 'map') {
      setCurrentTab('public');
    } else if (userRole === 'driver' && currentTab === 'fleet') {
      setCurrentTab('dashboard');
    }
  }, [userRole, currentTab]);

  const currentSelectedDealer =
    trip.stops.find((s) => s.id === selectedDealerId) || trip.stops[0];
  const isSelectedLastStop =
    !!currentSelectedDealer &&
    trip.stops.findIndex((s) => s.id === currentSelectedDealer.id) === trip.stops.length - 1;

  if (!isLoggedIn) {
    return (
      <>
        <LoginModal onLogin={handleLogin} onGoogleLogin={handleLoginWithGoogle} />
        {toastMessage && (
          <div className="fixed inset-x-0 bottom-6 z-[3000] flex items-center justify-center px-4 pointer-events-none">
            <div className="pointer-events-auto bg-slate-900/92 backdrop-blur-xl text-white px-5 py-3.5 rounded-2xl shadow-[0_20px_50px_rgba(15,23,42,0.4)] border border-white/20 flex items-center gap-3 text-sm animate-in fade-in slide-in-from-bottom-3 duration-200">
              <CheckCircle2 className="w-5 h-5 text-amber-400 shrink-0" />
              <p className="font-semibold tracking-tight">{toastMessage}</p>
            </div>
          </div>
        )}
        <OfflineIndicator />
      </>
    );
  }

  const openCheckoutModalWithSilentRefresh = (tripId?: string) => {
    const targetId = tripId || trip.id;
    const seqLock = getTripSequentialLock(targetId, armadaTrips);
    if (seqLock.isLocked && seqLock.lockMessage) {
      showToast(`⚠️ ${seqLock.lockMessage}`);
      return;
    }
    if (tripId) handleSelectTrip(tripId);
    refreshSessionActivity(true);
    if (googleUser?.email && !getGoogleAccessToken()) {
      ensureGoogleAccessToken({ allowPopup: false, loginHint: googleUser.email })
        .then((res) => {
          if (res.accessToken) setGoogleAccessToken(res.accessToken);
        })
        .catch(() => {});
    }
    setIsCheckoutModalOpen(true);
  };

  return (
    <div className="h-dvh overflow-hidden glass-app-canvas flex flex-col text-slate-900">
      <HeaderNav
        currentTab={currentTab}
        onChangeTab={navigateToTab}
        userRole={userRole}
        currentUser={currentUser}
        googlePhotoUrl={googleUser?.photoURL}
        onLogout={() => handleLogout(false)}
        alerts={alerts}
        onAcknowledgeAlert={handleAcknowledgeAlert}
        onOpenSheetsSync={() => setIsSheetsModalOpen(true)}
        isSheetConnected={!!sheetConnection && !!googleAccessToken}
      />

      <main
        ref={mainScrollRef}
        onScroll={(e) => {
          if (currentTab === 'profile') {
            profileScrollTopRef.current = e.currentTarget.scrollTop;
          }
        }}
        className={`flex-1 min-h-0 flex flex-col ${
          currentTab === 'dashboard' || currentTab === 'map'
            ? 'overflow-hidden'
            : 'overflow-y-auto'
        }`}
      >
        {currentTab === 'dashboard' && userRole !== 'public' && (
          <DashboardView
            trip={trip}
            armadaTrips={armadaTrips}
            userRole={userRole}
            currentUser={currentUser}
            googleUser={googleUser}
            onSelectDealer={(dealer, tripId) => {
              refreshSessionActivity(true);
              if (googleUser?.email && !getGoogleAccessToken()) {
                ensureGoogleAccessToken({ allowPopup: false, loginHint: googleUser.email })
                  .then((res) => {
                    if (res.accessToken) setGoogleAccessToken(res.accessToken);
                  })
                  .catch(() => {});
              }
              handleSelectDealer(dealer, tripId);
            }}
            onOpenMap={(tripId) => {
              if (tripId) handleSelectTrip(tripId);
              navigateToTab('map');
            }}
            onOpenDriverProfile={() => navigateToTab('profile')}
            onOpenSheetsSync={() => setIsSheetsModalOpen(true)}
            onOpenWarehouseCheckout={openCheckoutModalWithSilentRefresh}
            onResetSimulation={
              userRole === 'admin' || isFirestoreAdmin
                ? (tripId) => handleRequestResetSimulation(tripId)
                : undefined
            }
          />
        )}

        {currentTab === 'detail' && userRole !== 'public' && (() => {
          const detailTripLock = getTripSequentialLock(trip.id, armadaTrips);
          return (
            <DealerDetailView
              dealer={currentSelectedDealer}
              stopNumber={
                currentSelectedDealer
                  ? trip.stops.findIndex((s) => s.id === currentSelectedDealer.id) + 1
                  : undefined
              }
              isLastStop={isSelectedLastStop}
              originDepoName={trip.originDepo.name}
              originDepartureTime={trip.originDepo.departureTime}
              isWarehouseDeparted={getTripMetrics(trip).isDeparted}
              blockingTripLock={detailTripLock}
              onOpenBlockingTrip={
                detailTripLock.blockingTrip
                  ? () => {
                      const blocking = detailTripLock.blockingTrip!;
                      handleSelectTrip(blocking.id);
                      const nextStop =
                        blocking.stops.find((s) => s.status !== 'completed') || blocking.stops[0];
                      if (nextStop) setSelectedDealerId(nextStop.id);
                      navigateToTab('dashboard');
                    }
                  : undefined
              }
              onOpenWarehouseCheckout={() => openCheckoutModalWithSilentRefresh()}
              onBack={handleBackFromDetail}
              onConfirmHandover={handleConfirmHandover}
              onOpenSheetsSync={() => setIsSheetsModalOpen(true)}
            />
          );
        })()}

        {currentTab === 'map' && (
          <MapView
            trip={trip}
            isPublicMode={userRole === 'public'}
            onBack={() => navigateToTab(userRole === 'public' ? 'public' : 'dashboard')}
            onSelectDealer={handleSelectDealer}
          />
        )}

        {currentTab === 'fleet' && userRole === 'admin' && (
          <FleetMonitorView
            trucks={fleet}
            activeTripId={trip.id}
            onSelectTruckTrip={(plate, tripId) => {
              handleSelectTrip(tripId);
              showToast(`Memuat rute armada (${plate})`);
              navigateToTab('dashboard');
            }}
            onBack={() => navigateToTab('dashboard')}
            onOpenSheetsSync={() => setIsSheetsModalOpen(true)}
          />
        )}

        {currentTab === 'profile' && userRole !== 'public' && (
          <DriverProfileView
            activeTrip={trip}
            allTrips={truckTrips}
            currentUser={currentUser}
            googleUser={googleUser}
            expandedTrips={expandedProfileTrips}
            onToggleTripExpanded={(tripId) =>
              setExpandedProfileTrips((prev) => ({ ...prev, [tripId]: !prev[tripId] }))
            }
            onSelectDealer={(dealer, tripId) => {
              refreshSessionActivity(true);
              if (googleUser?.email && !getGoogleAccessToken()) {
                ensureGoogleAccessToken({ allowPopup: false, loginHint: googleUser.email })
                  .then((res) => {
                    if (res.accessToken) setGoogleAccessToken(res.accessToken);
                  })
                  .catch(() => {});
              }
              handleSelectDealer(dealer, tripId, 'profile');
            }}
            onBack={() => navigateToTab('dashboard')}
            onOpenSheetsSync={() => setIsSheetsModalOpen(true)}
          />
        )}

        {currentTab === 'public' && (
          <PublicTrackingView
            allTrips={truckTrips}
            userRole={userRole}
            onSelectDealer={handleSelectDealer}
            onOpenMapForTrip={(tripId) => {
              handleSelectTrip(tripId);
              navigateToTab('map');
            }}
            onBack={() => navigateToTab('dashboard')}
            onOpenSheetsSync={() => setIsSheetsModalOpen(true)}
          />
        )}
      </main>

      <GoogleSheetsModal
        isOpen={isSheetsModalOpen}
        onClose={() => setIsSheetsModalOpen(false)}
        userRole={userRole}
        googleUser={googleUser}
        accessToken={googleAccessToken}
        onGoogleLogin={handleGoogleSignIn}
        onGoogleLogout={handleGoogleSignOut}
        onTokenExpired={() => {
          clearCachedGoogleToken();
          setGoogleAccessToken(null);
          if (googleUser?.email) {
            ensureGoogleAccessToken({
              allowPopup: false,
              forceRefresh: true,
              loginHint: googleUser.email,
            })
              .then((res) => {
                if (res.accessToken) setGoogleAccessToken(res.accessToken);
              })
              .catch(() => {});
          }
        }}
        connection={sheetConnection}
        onUpdateConnection={(nextCfg) => {
          if (
            nextCfg &&
            cloudPrimarySheet?.spreadsheetId &&
            nextCfg.spreadsheetId !== cloudPrimarySheet.spreadsheetId
          ) {
            manualSheetOverrideRef.current = true;
          } else if (!nextCfg || nextCfg.spreadsheetId === cloudPrimarySheet?.spreadsheetId) {
            manualSheetOverrideRef.current = false;
          }
          setSheetConnection(nextCfg);
        }}
        allTrips={truckTrips}
        onApplyImportedTrips={(importedTrips, _count, primaryTripId) => {
          setTruckTrips(importedTrips);
          const resolvedTripId = importedTrips.some((t) => t.id === activeTripId)
            ? activeTripId
            : primaryTripId;
          setActiveTripId(resolvedTripId);
          const resolvedTrip =
            importedTrips.find((t) => t.id === resolvedTripId) || importedTrips[0];
          const matchedCurrentStop = resolvedTrip?.stops.find(
            (s) => s.id === selectedDealerId
          );
          const nextStop =
            matchedCurrentStop ||
            resolvedTrip?.stops.find((s) => s.status !== 'completed') ||
            resolvedTrip?.stops[0];
          setSelectedDealerId(nextStop?.id || '');
        }}
        onApplyDriverMapping={applyDriverMappingToSession}
        isFirestoreAdmin={isFirestoreAdmin}
        cloudPrimarySheet={cloudPrimarySheet}
        onSaveCloudPrimarySheet={async (cfg) => {
          if (!googleUser) {
            throw new Error('Silakan Sign in with Google terlebih dahulu.');
          }
          const saved = await savePrimarySheetConfig(cfg, googleUser);
          manualSheetOverrideRef.current = false;
          lastCloudSpreadsheetIdRef.current = saved.spreadsheetId;
          setCloudPrimarySheet(saved);
          setSheetConnection((prev) => ({
            ...saved,
            suratJalanSheet:
              saved.suratJalanSheet || cfg.suratJalanSheet || prev?.suratJalanSheet,
            dealerSheet: saved.dealerSheet || cfg.dealerSheet || prev?.dealerSheet,
            vehiclePlateFilter: prev?.vehiclePlateFilter,
            lastSyncedAt: prev?.lastSyncedAt,
          }));
        }}
        onClearCloudPrimarySheet={async () => {
          await clearPrimarySheetConfig();
          manualSheetOverrideRef.current = false;
          lastCloudSpreadsheetIdRef.current = null;
          setCloudPrimarySheet(null);
        }}
        onNotify={showToast}
      />

      <SheetConfirmDialog
        payload={handoverSheetConfirm?.payload || null}
        onConfirm={handleConfirmSheetHandoverSync}
        onCancel={() => setHandoverSheetConfirm(null)}
      />

      <SheetConfirmDialog
        payload={resetSimConfirm?.payload || null}
        onConfirm={handleConfirmResetSimulation}
        onCancel={() => setResetSimConfirm(null)}
      />

      <WarehouseCheckoutModal
        isOpen={isCheckoutModalOpen}
        trip={trip}
        currentUser={currentUser}
        isSheetConnected={!!sheetConnection}
        needsGoogleAuth={!!sheetConnection && !googleAccessToken}
        isSubmitting={isSubmittingCheckout}
        onClose={() => setIsCheckoutModalOpen(false)}
        onConfirmCheckout={handleConfirmWarehouseCheckout}
      />

      {toastMessage && (
        <div className="fixed inset-0 z-[3000] flex items-center justify-center p-4 pointer-events-none">
          <div className="pointer-events-auto bg-slate-900/92 backdrop-blur-xl text-white px-6 py-4 rounded-2xl shadow-[0_20px_50px_rgba(15,23,42,0.4)] border border-white/20 flex items-center gap-3 text-sm sm:text-base animate-in fade-in zoom-in-95 duration-200">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <p className="font-bold tracking-tight">{toastMessage}</p>
          </div>
        </div>
      )}

      <FloatingBottomNav
        currentTab={currentTab}
        userRole={userRole}
        onNavigate={navigateToTab}
      />
      <OfflineIndicator />
    </div>
  );
}
