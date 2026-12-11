import React, { useState, useEffect, useRef } from 'react';
import { User } from 'firebase/auth';
import {
  FileSpreadsheet,
  X,
  RefreshCw,
  Download,
  Upload,
  Plus,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  LogOut,
  Search,
  UserCheck,
  ShieldAlert,
  Lock,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudUpload,
  RotateCcw,
  Camera,
  FolderCheck,
} from 'lucide-react';
import { DeliveryTrip, UserRole } from '../types/logistics';
import { GoogleSignInButton } from './GoogleSignInButton';
import { SheetConfirmDialog, SheetConfirmPayload } from './SheetConfirmDialog';
import {
  DriveSpreadsheetFile,
  SpreadsheetMetadata,
  SheetConnectionConfig,
  DetectedDriverPlate,
  DriverMappingRecord,
  MASTER_DRIVER_HEADERS,
  MASTER_DEALER_HEADERS,
  JADWAL_HEADERS,
  UNIT_HEADERS,
  listDriveSpreadsheets,
  getSpreadsheetMetadata,
  readSheetValues,
  readMultipleSheetValues,
  readTripSheetValues,
  extractVehiclePlatesFromRows,
  findDriverMappingByEmail,
  parseAllDriverMappings,
  parseSheetsToTrips,
  findUnitTabTitle,
  createLogisticsTemplateSpreadsheet,
  addDaftarUnitTabToSpreadsheet,
  addMasterDriverTabToSpreadsheet,
  addMasterDealerTabToSpreadsheet,
  applyEtaFormulasToTripSheet,
  exportTripsToSheet,
  mergeLogSheetIntoTripSheet,
  resetTripStatusesInSheet,
  extractSpreadsheetId,
  APPS_SCRIPT_UPLOADER_TEMPLATE,
  testPhotoUploaderWebApp,
  isValidAppsScriptWebAppUrl,
  GoogleAuthExpiredError,
  GoogleDrivePermissionError,
} from '../services/googleSheetsApi';
import { hasDriveFileScope } from '../services/googleAuth';

interface GoogleSheetsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userRole: UserRole;
  googleUser: User | null;
  accessToken: string | null;
  onGoogleLogin: (options?: { forceConsent?: boolean }) => Promise<void>;
  onGoogleLogout: () => Promise<void>;
  onTokenExpired: () => void;
  connection: SheetConnectionConfig | null;
  onUpdateConnection: (config: SheetConnectionConfig | null) => void;
  allTrips: DeliveryTrip[];
  onApplyImportedTrips: (
    trips: DeliveryTrip[],
    importedCount: number,
    primaryTripId: string
  ) => void;
  onApplyDriverMapping?: (mapping: DriverMappingRecord) => void;
  isFirestoreAdmin?: boolean;
  cloudPrimarySheet?: SheetConnectionConfig | null;
  onSaveCloudPrimarySheet?: (config: SheetConnectionConfig) => Promise<void>;
  onClearCloudPrimarySheet?: () => Promise<void>;
  onNotify: (message: string) => void;
}

export const GoogleSheetsModal: React.FC<GoogleSheetsModalProps> = ({
  isOpen,
  onClose,
  userRole,
  googleUser,
  accessToken,
  onGoogleLogin,
  onGoogleLogout,
  onTokenExpired,
  connection,
  onUpdateConnection,
  allTrips,
  onApplyImportedTrips,
  onApplyDriverMapping,
  isFirestoreAdmin = false,
  cloudPrimarySheet = null,
  onSaveCloudPrimarySheet,
  onClearCloudPrimarySheet,
  onNotify,
}) => {
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [selectedMeta, setSelectedMeta] = useState<SpreadsheetMetadata | null>(null);
  const [jadwalTab, setJadwalTab] = useState(connection?.jadwalSheet || '');
  const [suratJalanTab, setSuratJalanTab] = useState(connection?.suratJalanSheet || '');
  const [unitTab, setUnitTab] = useState(connection?.unitSheet || '');
  const [logTab, setLogTab] = useState(connection?.logSheet || '');
  const [driverTab, setDriverTab] = useState(connection?.driverSheet || '');
  const [dealerTab, setDealerTab] = useState(connection?.dealerSheet || '');
  const [photoWebAppUrl, setPhotoWebAppUrl] = useState(
    connection?.photoUploadWebAppUrl || cloudPrimarySheet?.photoUploadWebAppUrl || ''
  );
  const [showAppsScriptGuide, setShowAppsScriptGuide] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [isTestingWebApp, setIsTestingWebApp] = useState(false);
  const [webAppTestResult, setWebAppTestResult] = useState<string | null>(null);
  const [availablePlates, setAvailablePlates] = useState<DetectedDriverPlate[]>([]);
  const [plateFilter, setPlateFilter] = useState(connection?.vehiclePlateFilter || '');
  const [driverMapping, setDriverMapping] = useState<DriverMappingRecord | null>(null);
  const [hasDriverMappings, setHasDriverMappings] = useState(false);
  const [driverMappingError, setDriverMappingError] = useState<string | null>(null);
  const [showFormatGuide, setShowFormatGuide] = useState(false);
  const [copiedTab, setCopiedTab] = useState<'master' | 'dealer' | 'jadwal' | 'unit' | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [hasDriveAccess, setHasDriveAccess] = useState<boolean | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    payload: SheetConfirmPayload;
    action: () => Promise<void>;
  } | null>(null);
  const autoInspectedKeyRef = useRef<string | null>(null);
  const inspectInFlightRef = useRef<boolean>(false);

  const needsAuth = !accessToken;
  const isDriverLocked = driverMapping?.role === 'driver' && !!driverMapping.vehiclePlate;
  const effectiveRole: UserRole = driverMapping ? driverMapping.role : userRole;

  useEffect(() => {
    if (isOpen && accessToken) {
      handleLoadDriveFiles();
      hasDriveFileScope(accessToken)
        .then(setHasDriveAccess)
        .catch(() => setHasDriveAccess(true));
    } else if (!accessToken) {
      setHasDriveAccess(null);
      autoInspectedKeyRef.current = null;
      setSelectedMeta(null);
      setDriveFiles([]);
      setDriverMapping(null);
      setHasDriverMappings(false);
      setDriverMappingError(null);
      setAvailablePlates([]);
      setJadwalTab('');
      setSuratJalanTab('');
      setUnitTab('');
      setLogTab('');
      setDriverTab('');
      setDealerTab('');
      setPhotoWebAppUrl('');
      setWebAppTestResult(null);
      setPlateFilter('');
      setErrorMsg(null);
      setStatusMsg(null);
    }
    if (!isOpen) {
      autoInspectedKeyRef.current = null;
    }
  }, [isOpen, accessToken]);

  useEffect(() => {
    if (!isOpen) return;
    if (connection?.jadwalSheet && !jadwalTab) setJadwalTab(connection.jadwalSheet);
    if (connection?.suratJalanSheet && !suratJalanTab) {
      setSuratJalanTab(connection.suratJalanSheet);
    }
    if (connection?.unitSheet && !unitTab) setUnitTab(connection.unitSheet);
    if (connection?.logSheet && !logTab) setLogTab(connection.logSheet);
    if (connection?.driverSheet && !driverTab) setDriverTab(connection.driverSheet);
    if (connection?.dealerSheet && !dealerTab) setDealerTab(connection.dealerSheet);
    const incomingWebApp =
      connection?.photoUploadWebAppUrl || cloudPrimarySheet?.photoUploadWebAppUrl || '';
    if (incomingWebApp && !photoWebAppUrl) {
      setPhotoWebAppUrl(incomingWebApp);
    }
    if (connection?.vehiclePlateFilter && !plateFilter) {
      setPlateFilter(connection.vehiclePlateFilter);
    }
  }, [isOpen, connection, cloudPrimarySheet]);

  useEffect(() => {
    if (!isOpen || !accessToken || !connection?.spreadsheetId) return;
    const inspectKey = `${accessToken}:${connection.spreadsheetId}`;
    if (
      autoInspectedKeyRef.current === inspectKey ||
      selectedMeta?.spreadsheetId === connection.spreadsheetId ||
      inspectInFlightRef.current
    ) {
      return;
    }
    autoInspectedKeyRef.current = inspectKey;
    handleInspectSpreadsheet(connection.spreadsheetId, true);
  }, [isOpen, accessToken, connection?.spreadsheetId]);

  if (!isOpen) return null;

  const handleApiError = (err: unknown) => {
    if (err instanceof GoogleAuthExpiredError) {
      onTokenExpired();
      setErrorMsg('Sesi login Google berakhir. Silakan Sign in with Google kembali.');
      return;
    }
    if (err instanceof GoogleDrivePermissionError) {
      setHasDriveAccess(false);
      setErrorMsg(err.message);
      return;
    }
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan saat menghubungi Google API.';
    setErrorMsg(msg);
  };

  const handleCopyHeaders = async (type: 'master' | 'dealer' | 'jadwal' | 'unit') => {
    const text =
      type === 'master'
        ? MASTER_DRIVER_HEADERS.join('\t')
        : type === 'dealer'
        ? MASTER_DEALER_HEADERS.join('\t')
        : type === 'unit'
        ? UNIT_HEADERS.join('\t')
        : JADWAL_HEADERS.join('\t');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTab(type);
      setTimeout(() => setCopiedTab(null), 2500);
    } catch {
      setErrorMsg('Gagal menyalin header kolom ke clipboard browser.');
    }
  };

  const resolvedSavedPhotoWebAppUrl =
    photoWebAppUrl.trim() ||
    connection?.photoUploadWebAppUrl ||
    cloudPrimarySheet?.photoUploadWebAppUrl ||
    undefined;

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_UPLOADER_TEMPLATE);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      setErrorMsg('Gagal menyalin kode Apps Script ke clipboard browser.');
    }
  };

  const handleTestPhotoWebApp = async () => {
    const candidate = photoWebAppUrl.trim();
    if (!candidate) {
      setErrorMsg('Tempel URL Web App Apps Script terlebih dahulu.');
      return;
    }
    setIsTestingWebApp(true);
    setErrorMsg(null);
    setWebAppTestResult(null);
    try {
      const res = await testPhotoUploaderWebApp(candidate);
      const okMsg = `✓ Terhubung ke Drive Pusat (folder "${res.folderName || 'DAMTrack'}"). Klik "Simpan & Aktifkan ke Semua User" agar berlaku untuk semua driver.`;
      setWebAppTestResult(okMsg);
      onNotify('✓ Koneksi Apps Script Drive Pusat berhasil!');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menguji URL Google Apps Script.'
      );
    } finally {
      setIsTestingWebApp(false);
    }
  };

  const handleSavePhotoWebAppUrl = async (overrideUrl?: string) => {
    const targetUrl = (overrideUrl !== undefined ? overrideUrl : photoWebAppUrl).trim();
    if (targetUrl && !isValidAppsScriptWebAppUrl(targetUrl)) {
      setErrorMsg(
        'URL Google Apps Script tidak valid. Harus diawali https://script.google.com/...'
      );
      return;
    }
    if (!selectedMeta || !jadwalTab) {
      setErrorMsg('Pilih file Spreadsheet dan Tab Trip terlebih dahulu.');
      return;
    }

    setIsBusy(true);
    setErrorMsg(null);
    try {
      const updatedConfig: SheetConnectionConfig = {
        spreadsheetId: selectedMeta.spreadsheetId,
        spreadsheetTitle: selectedMeta.title,
        webViewLink:
          connection?.webViewLink ||
          `https://docs.google.com/spreadsheets/d/${selectedMeta.spreadsheetId}/edit`,
        jadwalSheet: jadwalTab,
        suratJalanSheet: suratJalanTab,
        unitSheet: unitTab,
        logSheet: logTab,
        driverSheet: driverTab || undefined,
        dealerSheet: dealerTab || undefined,
        photoUploadWebAppUrl: targetUrl || undefined,
        vehiclePlateFilter: plateFilter || undefined,
        lastSyncedAt: connection?.lastSyncedAt,
      };
      onUpdateConnection(updatedConfig);

      if (isFirestoreAdmin && onSaveCloudPrimarySheet) {
        await onSaveCloudPrimarySheet(updatedConfig);
      }

      if (overrideUrl !== undefined) {
        setPhotoWebAppUrl(targetUrl);
      }
      setWebAppTestResult(null);
      const msg = targetUrl
        ? '✓ Pengunggah foto terpusat (Drive DAMTrack) aktif & disimpan untuk semua user!'
        : 'Pengunggah foto terpusat dinonaktifkan (kembali ke Drive masing-masing user).';
      setStatusMsg(msg);
      onNotify(msg);
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsBusy(false);
    }
  };

  const handleLoginClick = async (forceConsent = false) => {
    setIsLoggingIn(true);
    setErrorMsg(null);
    try {
      await onGoogleLogin(forceConsent ? { forceConsent: true } : undefined);
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLoadDriveFiles = async () => {
    if (!accessToken) return;
    setIsLoadingFiles(true);
    setErrorMsg(null);
    try {
      const files = await listDriveSpreadsheets(accessToken);
      setDriveFiles(files);
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const inspectDriverMappingTab = async (
    spreadsheetId: string,
    dTab: string,
    preloadedRows?: string[][]
  ): Promise<{ matched: DriverMappingRecord | null; hasAnyMappings: boolean }> => {
    setDriverMappingError(null);
    if (!accessToken || !dTab || !googleUser?.email) {
      setDriverMapping(null);
      setHasDriverMappings(false);
      return { matched: null, hasAnyMappings: false };
    }
    try {
      const rows = preloadedRows ?? (await readSheetValues(accessToken, spreadsheetId, dTab));
      const res = findDriverMappingByEmail(rows, googleUser.email);
      setDriverMapping(res.matched);
      setHasDriverMappings(res.hasAnyMappings);
      if (res.matched) {
        onApplyDriverMapping?.(res.matched);
        if (res.matched.role === 'driver' && res.matched.vehiclePlate) {
          setPlateFilter(res.matched.vehiclePlate);
        }
      } else if (res.hasAnyMappings) {
        setDriverMappingError(
          `Email ${googleUser.email} belum terdaftar pada tab "${dTab}". Hubungi Admin untuk mendaftarkan email & No. Pol truk Anda.`
        );
      }
      return res;
    } catch (err) {
      if (err instanceof GoogleAuthExpiredError) throw err;
      const msg = err instanceof Error ? err.message : 'Gagal membaca tab Master_Driver.';
      setDriverMapping(null);
      setHasDriverMappings(false);
      setDriverMappingError(msg);
      return { matched: null, hasAnyMappings: false };
    }
  };

  const loadPlatesPreview = async (
    spreadsheetId: string,
    tabTitle: string,
    currentFilter?: string,
    preloadedRows?: string[][]
  ): Promise<string> => {
    if (!accessToken || !tabTitle) {
      setAvailablePlates([]);
      return currentFilter || '';
    }
    try {
      const rows = preloadedRows ?? (await readSheetValues(accessToken, spreadsheetId, tabTitle));
      const plates = extractVehiclePlatesFromRows(rows);
      setAvailablePlates(plates);

      if (currentFilter && plates.some((p) => p.plate.toLowerCase() === currentFilter.toLowerCase())) {
        return currentFilter;
      }
      if (googleUser?.email) {
        const matchedByEmail = plates.find(
          (p) => p.driverEmail && p.driverEmail.toLowerCase() === googleUser.email?.toLowerCase()
        );
        if (matchedByEmail) {
          setPlateFilter(matchedByEmail.plate);
          return matchedByEmail.plate;
        }
      }
      return currentFilter || '';
    } catch {
      setAvailablePlates([]);
      return currentFilter || '';
    }
  };

  const handleInspectSpreadsheet = async (idOrUrl: string, preserveTabs = false) => {
    if (!accessToken || inspectInFlightRef.current) return;
    const cleanId = extractSpreadsheetId(idOrUrl);
    if (!cleanId) {
      setErrorMsg('Masukkan Spreadsheet ID atau tautan Google Sheets yang valid.');
      return;
    }

    inspectInFlightRef.current = true;
    autoInspectedKeyRef.current = `${accessToken}:${cleanId}`;
    setIsBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const meta = await getSpreadsheetMetadata(accessToken, cleanId);
      setSelectedMeta(meta);

      const titles = meta.sheets.map((s) => s.title);
      const findTab = (keywords: string[], excludeTitles: string[] = []) =>
        titles.find(
          (t) =>
            !excludeTitles.includes(t) &&
            keywords.some((k) => t.toLowerCase().includes(k))
        ) || '';

      const detectedJadwal =
        preserveTabs && connection?.jadwalSheet && titles.includes(connection.jadwalSheet)
          ? connection.jadwalSheet
          : findTab(['jadwal', 'pengiriman', 'trip', 'route', 'rute']) || titles[0] || '';

      const detectedSuratJalan =
        preserveTabs &&
        connection?.suratJalanSheet &&
        titles.includes(connection.suratJalanSheet)
          ? connection.suratJalanSheet
          : findTab(['surat_jalan', 'surat jalan', 'suratjalan'], [detectedJadwal]);

      const detectedUnit =
        preserveTabs && connection?.unitSheet && titles.includes(connection.unitSheet)
          ? connection.unitSheet
          : findUnitTabTitle(titles, [detectedJadwal, detectedSuratJalan]);

      const detectedLog =
        preserveTabs &&
        connection?.logSheet &&
        titles.includes(connection.logSheet) &&
        connection.logSheet !== detectedJadwal &&
        connection.logSheet !== detectedSuratJalan
          ? connection.logSheet
          : findTab(['log', 'serah', 'terima', 'riwayat'], [detectedJadwal, detectedSuratJalan]);

      const detectedDriver =
        preserveTabs && connection?.driverSheet && titles.includes(connection.driverSheet)
          ? connection.driverSheet
          : findTab(
              ['master_driver', 'master driver', 'mapping_driver', 'driver_mapping', 'akun'],
              [detectedJadwal, detectedSuratJalan]
            );

      const detectedDealer =
        preserveTabs && connection?.dealerSheet && titles.includes(connection.dealerSheet)
          ? connection.dealerSheet
          : findTab(
              ['master_dealer', 'master dealer', 'daftar_dealer', 'dealer_master'],
              [detectedJadwal, detectedSuratJalan, detectedDriver]
            );

      setJadwalTab(detectedJadwal);
      setSuratJalanTab(detectedSuratJalan);
      setUnitTab(detectedUnit);
      setLogTab(detectedLog);
      setDriverTab(detectedDriver);
      setDealerTab(detectedDealer);

      // Batch reading driver mapping + trip preview tabs in a single Sheets batchGet request
      const tabsToBatch: string[] = [];
      if (detectedDriver && googleUser?.email) tabsToBatch.push(detectedDriver);
      if (detectedJadwal) tabsToBatch.push(detectedJadwal);
      const batchedRows =
        tabsToBatch.length > 0
          ? await readMultipleSheetValues(accessToken, meta.spreadsheetId, tabsToBatch).catch(
              () => ({} as Record<string, string[][]>)
            )
          : {};

      const mappingRes = await inspectDriverMappingTab(
        meta.spreadsheetId,
        detectedDriver,
        detectedDriver ? batchedRows[detectedDriver] : undefined
      );

      let detectedFilter = await loadPlatesPreview(
        meta.spreadsheetId,
        detectedJadwal,
        preserveTabs ? connection?.vehiclePlateFilter : '',
        detectedJadwal ? batchedRows[detectedJadwal] : undefined
      );

      if (mappingRes.matched?.role === 'driver' && mappingRes.matched.vehiclePlate) {
        detectedFilter = mappingRes.matched.vehiclePlate;
        setPlateFilter(detectedFilter);
      }

      const driveMatch = driveFiles.find((f) => f.id === meta.spreadsheetId);
      autoInspectedKeyRef.current = `${accessToken}:${meta.spreadsheetId}`;
      onUpdateConnection({
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.title,
        webViewLink:
          driveMatch?.webViewLink ||
          `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}/edit`,
        jadwalSheet: detectedJadwal,
        suratJalanSheet: detectedSuratJalan || undefined,
        unitSheet: detectedUnit,
        logSheet: detectedLog,
        driverSheet: detectedDriver || undefined,
        dealerSheet: detectedDealer || undefined,
        photoUploadWebAppUrl: resolvedSavedPhotoWebAppUrl,
        vehiclePlateFilter: detectedFilter || undefined,
        lastSyncedAt: connection?.lastSyncedAt,
      });

      setStatusMsg(`Terhubung ke "${meta.title}" (${titles.length} tab ditemukan).`);
    } catch (err) {
      handleApiError(err);
    } finally {
      inspectInFlightRef.current = false;
      setIsBusy(false);
    }
  };

  const handleTabSelectionChange = async (
    nextJadwal: string,
    nextSuratJalan: string,
    nextUnit: string,
    nextLog: string,
    nextDriver: string = driverTab,
    nextPlateFilter: string = plateFilter,
    nextDealer: string = dealerTab
  ) => {
    const jadwalChanged = nextJadwal !== jadwalTab;
    const driverChanged = nextDriver !== driverTab;
    setJadwalTab(nextJadwal);
    setSuratJalanTab(nextSuratJalan);
    setUnitTab(nextUnit);
    setLogTab(nextLog);
    setDriverTab(nextDriver);
    setDealerTab(nextDealer);
    setPlateFilter(nextPlateFilter);

    if (selectedMeta) {
      let resolvedFilter = nextPlateFilter;
      if (jadwalChanged) {
        resolvedFilter = await loadPlatesPreview(
          selectedMeta.spreadsheetId,
          nextJadwal,
          nextPlateFilter
        );
      }
      if (driverChanged) {
        const res = await inspectDriverMappingTab(selectedMeta.spreadsheetId, nextDriver);
        if (res.matched?.role === 'driver' && res.matched.vehiclePlate) {
          resolvedFilter = res.matched.vehiclePlate;
          setPlateFilter(resolvedFilter);
        }
      }
      onUpdateConnection({
        spreadsheetId: selectedMeta.spreadsheetId,
        spreadsheetTitle: selectedMeta.title,
        webViewLink:
          connection?.webViewLink ||
          `https://docs.google.com/spreadsheets/d/${selectedMeta.spreadsheetId}/edit`,
        jadwalSheet: nextJadwal,
        suratJalanSheet: nextSuratJalan,
        unitSheet: nextUnit,
        logSheet: nextLog,
        driverSheet: nextDriver || undefined,
        dealerSheet: nextDealer || undefined,
        photoUploadWebAppUrl: resolvedSavedPhotoWebAppUrl,
        vehiclePlateFilter: resolvedFilter || undefined,
        lastSyncedAt: connection?.lastSyncedAt,
      });
    }
  };

  const handleImportFromSheet = async () => {
    if (!accessToken || !selectedMeta || !jadwalTab) {
      setErrorMsg('Pilih file Spreadsheet dan Tab Jadwal terlebih dahulu.');
      return;
    }

    setIsBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const sheetTitles = selectedMeta.sheets.map((s) => s.title);
      const findCompanionTab = (keywords: string[]) =>
        sheetTitles.find(
          (t) =>
            t !== jadwalTab &&
            t !== logTab &&
            keywords.some((k) => t.toLowerCase().includes(k))
        ) || '';

      const effectiveDriverTab =
        driverTab ||
        findCompanionTab([
          'master_driver',
          'master driver',
          'mapping_driver',
          'driver_mapping',
          'akun',
        ]);
      const effectiveSuratJalanTab =
        suratJalanTab || findCompanionTab(['surat_jalan', 'surat jalan', 'suratjalan']);
      const effectiveDealerTab =
        dealerTab ||
        findCompanionTab(['master_dealer', 'master dealer', 'daftar_dealer', 'dealer_master']);
      const effectiveUnitTab =
        unitTab ||
        findUnitTabTitle(sheetTitles, [
          jadwalTab,
          effectiveSuratJalanTab,
          effectiveDealerTab,
          effectiveDriverTab,
          logTab,
        ]);

      if (effectiveDriverTab && effectiveDriverTab !== driverTab) {
        setDriverTab(effectiveDriverTab);
      }
      if (effectiveSuratJalanTab && effectiveSuratJalanTab !== suratJalanTab) {
        setSuratJalanTab(effectiveSuratJalanTab);
      }
      if (effectiveDealerTab && effectiveDealerTab !== dealerTab) {
        setDealerTab(effectiveDealerTab);
      }
      if (effectiveUnitTab && effectiveUnitTab !== unitTab) {
        setUnitTab(effectiveUnitTab);
      }

      let activeMapping: DriverMappingRecord | null = driverMapping;
      let allMappings: DriverMappingRecord[] = [];
      let effectivePlateFilter = plateFilter;

      const companionTabs = [
        effectiveDriverTab && googleUser?.email ? effectiveDriverTab : '',
        effectiveSuratJalanTab,
        effectiveUnitTab,
        effectiveDealerTab,
      ].filter(Boolean);

      const [batchedCompanion, jadwalRows] = await Promise.all([
        companionTabs.length > 0
          ? readMultipleSheetValues(accessToken, selectedMeta.spreadsheetId, companionTabs)
          : Promise.resolve({} as Record<string, string[][]>),
        readTripSheetValues(accessToken, selectedMeta.spreadsheetId, jadwalTab),
      ]);

      if (effectiveDriverTab && googleUser?.email) {
        const driverRows = batchedCompanion[effectiveDriverTab] || [];
        const mappingRes = findDriverMappingByEmail(driverRows, googleUser.email);
        setDriverMapping(mappingRes.matched);
        setHasDriverMappings(mappingRes.hasAnyMappings);
        activeMapping = mappingRes.matched;

        if (mappingRes.hasAnyMappings && !mappingRes.matched) {
          const msg = `Akses ditolak: Email ${googleUser.email} belum terdaftar di tab "${effectiveDriverTab}". Hubungi Admin untuk mendaftarkan email & No. Pol truk Anda.`;
          setDriverMappingError(msg);
          setErrorMsg(msg);
          return;
        }

        if (mappingRes.matched) {
          setDriverMappingError(null);
          onApplyDriverMapping?.(mappingRes.matched);
          if (mappingRes.matched.role === 'driver' && mappingRes.matched.vehiclePlate) {
            effectivePlateFilter = mappingRes.matched.vehiclePlate;
            setPlateFilter(effectivePlateFilter);
          } else if (mappingRes.matched.role === 'admin') {
            allMappings = parseAllDriverMappings(driverRows);
          }
        }
      }

      const suratJalanRows = effectiveSuratJalanTab
        ? batchedCompanion[effectiveSuratJalanTab] || []
        : [];
      const unitRows = effectiveUnitTab ? batchedCompanion[effectiveUnitTab] || [] : [];
      const dealerRows = effectiveDealerTab ? batchedCompanion[effectiveDealerTab] || [] : [];

      const { truckTrips, importedCount, primaryTripId } = parseSheetsToTrips(
        jadwalRows,
        unitRows,
        allTrips,
        {
          vehiclePlateFilter: effectivePlateFilter || undefined,
          driverMapping: activeMapping,
          allDriverMappings: allMappings,
          userEmailFilter: googleUser?.email || undefined,
          suratJalanRows,
          dealerRows,
        }
      );

      const nowTime =
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';

      onApplyImportedTrips(truckTrips, importedCount, primaryTripId);
      onUpdateConnection({
        spreadsheetId: selectedMeta.spreadsheetId,
        spreadsheetTitle: selectedMeta.title,
        webViewLink:
          connection?.webViewLink ||
          `https://docs.google.com/spreadsheets/d/${selectedMeta.spreadsheetId}/edit`,
        jadwalSheet: jadwalTab,
        suratJalanSheet: effectiveSuratJalanTab,
        unitSheet: effectiveUnitTab,
        logSheet: logTab,
        driverSheet: effectiveDriverTab || undefined,
        dealerSheet: effectiveDealerTab || undefined,
        photoUploadWebAppUrl: resolvedSavedPhotoWebAppUrl,
        vehiclePlateFilter: effectivePlateFilter || undefined,
        lastSyncedAt: nowTime,
      });

      const filterText = effectivePlateFilter ? ` (Nopol ${effectivePlateFilter})` : '';
      setStatusMsg(
        `Berhasil memuat ${importedCount} baris pengiriman (${truckTrips.length} trip)${filterText} dari Google Sheet.`
      );
      onNotify(
        `✓ ${importedCount} jadwal dealer (${truckTrips.length} trip)${filterText} dimuat dari "${selectedMeta.title}".`
      );
    } catch (err) {
      handleApiError(err);
    } finally {
      setIsBusy(false);
    }
  };

  const requestAddDaftarUnitTab = () => {
    if (!accessToken || !selectedMeta) return;
    setConfirmState({
      payload: {
        title: 'Konfirmasi Tambah Tab Daftar_Unit',
        description:
          'Aplikasi akan menambahkan tab baru bernama "Daftar_Unit" ke Google Sheet ini untuk menyimpan rincian unit motor (No_Surat_Jalan, Kode_Motor, Tipe_Motor, Warna, No_Mesin, No_Rangka, Status_Unit).',
        targetName: selectedMeta.title,
        details: [
          'Membuat tab baru: Daftar_Unit',
          'Mengisi 7 kolom standar (No_Surat_Jalan, Kode_Motor, Tipe_Motor, Warna, No_Mesin, No_Rangka, Status_Unit)',
          'Cocokkan No_Surat_Jalan di tab Daftar_Unit dengan Surat Jalan pada tab Trip agar No. Mesin tampil di detail dealer',
        ],
        confirmLabel: 'Tambah Tab Daftar_Unit',
      },
      action: async () => {
        const res = await addDaftarUnitTabToSpreadsheet(
          accessToken,
          selectedMeta.spreadsheetId,
          allTrips
        );
        await handleInspectSpreadsheet(selectedMeta.spreadsheetId, true);
        setUnitTab(res.tabTitle);
        const msg = `Tab "${res.tabTitle}" siap${
          res.unitCount > 0 ? ` (${res.unitCount} unit disalin)` : ''
        }.`;
        setStatusMsg(msg);
        onNotify(`✓ ${msg}`);
      },
    });
  };

  const requestAddMasterDriverTab = () => {
    if (!accessToken || !selectedMeta) return;
    setConfirmState({
      payload: {
        title: 'Konfirmasi Tambah Tab Master_Driver',
        description:
          'Aplikasi akan menambahkan tab baru bernama "Master_Driver" ke Google Sheet ini untuk pemetaan Email Google driver ke No. Pol truk.',
        targetName: selectedMeta.title,
        details: [
          'Membuat tab baru: Master_Driver',
          'Mengisi 8 kolom header standar (Email_Google, Nama_Driver, No_Telp, No_Pol, Ekspedisi, Gudang_Asal, Role, Status_Akun)',
          googleUser?.email
            ? `Menambahkan email Anda (${googleUser.email}) otomatis sebagai admin`
            : 'Siap diisi daftar email Google masing-masing driver',
        ],
        confirmLabel: 'Tambah Tab Master_Driver',
      },
      action: async () => {
        await addMasterDriverTabToSpreadsheet(
          accessToken,
          selectedMeta.spreadsheetId,
          googleUser?.email,
          googleUser?.displayName
        );
        await handleInspectSpreadsheet(selectedMeta.spreadsheetId, true);
        setDriverTab('Master_Driver');
        setStatusMsg('Tab "Master_Driver" berhasil ditambahkan ke Spreadsheet.');
        onNotify('✓ Tab Master_Driver berhasil ditambahkan ke Google Sheet.');
      },
    });
  };

  const requestAddMasterDealerTab = () => {
    if (!accessToken || !selectedMeta) return;
    setConfirmState({
      payload: {
        title: 'Konfirmasi Tambah Tab Master_Dealer',
        description:
          'Aplikasi akan menambahkan tab "Master_Dealer" sebagai database koordinat dealer & waktu tempuh standar, lalu menghubungkannya ke kolom ETA pada tab Trip.',
        targetName: selectedMeta.title,
        details: [
          'Membuat tab Master_Dealer (Kode_Dealer, Nama_Dealer, Kota, Alamat_Dealer, Gudang, Koordinat, Waktu_Tempuh_Standar)',
          jadwalTab
            ? `Menarik daftar dealer unik dari tab "${jadwalTab}" ke Master_Dealer & mengisi rumus ETA`
            : 'Mengisi header kolom Master_Dealer siap pakai',
          'Rumus ETA = Waktu_Berangkat + Waktu_Tempuh_Standar (dari Master_Dealer)',
        ],
        confirmLabel: 'Tambah Tab Master_Dealer',
      },
      action: async () => {
        const res = await addMasterDealerTabToSpreadsheet(
          accessToken,
          selectedMeta.spreadsheetId,
          allTrips,
          jadwalTab || undefined
        );
        await handleInspectSpreadsheet(selectedMeta.spreadsheetId, true);
        setDealerTab(res.tabTitle);
        const msg = `Tab "${res.tabTitle}" siap (${res.dealerCount} dealer disalin${
          res.etaAppliedRows > 0 ? `, rumus ETA diterapkan pada ${res.etaAppliedRows} baris` : ''
        }).`;
        setStatusMsg(msg);
        onNotify(`✓ ${msg}`);
      },
    });
  };

  const requestApplyEtaFormulas = () => {
    if (!accessToken || !selectedMeta || !jadwalTab || !dealerTab) return;
    setConfirmState({
      payload: {
        title: 'Terapkan Rumus ETA ke Tab Trip',
        description: `Mengisi kolom ETA pada tab "${jadwalTab}" dengan rumus otomatis (Waktu_Berangkat + Waktu_Tempuh_Standar) dari tab "${dealerTab}".`,
        targetName: selectedMeta.title,
        details: [
          `Mengacu pada Kode_Dealer / Nama_Dealer di tab "${dealerTab}"`,
          'Menghitung ETA otomatis setiap kali driver melakukan Check Out Gudang',
        ],
        confirmLabel: 'Terapkan Rumus ETA',
      },
      action: async () => {
        const res = await applyEtaFormulasToTripSheet(accessToken, {
          spreadsheetId: selectedMeta.spreadsheetId,
          spreadsheetTitle: selectedMeta.title,
          jadwalSheet: jadwalTab,
          suratJalanSheet: suratJalanTab,
          unitSheet: unitTab,
          logSheet: logTab,
          driverSheet: driverTab || undefined,
          dealerSheet: dealerTab,
        });
        const msg = `✓ Rumus ETA diterapkan pada ${res.updatedRows} baris di kolom ${res.etaColumnLetter} tab "${jadwalTab}".`;
        setStatusMsg(msg);
        onNotify(msg);
      },
    });
  };

  const requestCreateTemplate = () => {
    if (!accessToken) return;
    const hasLoadedStops = allTrips.some((t) => t.stops.length > 0);

    setConfirmState({
      payload: {
        title: 'Konfirmasi Buat Google Sheet Baru',
        description: hasLoadedStops
          ? 'Aplikasi akan membuat file Google Spreadsheet baru di Google Drive Anda beserta data jadwal pengiriman yang sedang dimuat.'
          : 'Aplikasi akan membuat file Google Spreadsheet template baru di Google Drive Anda dengan format terpadu (Trip + Surat Jalan + Daftar Unit + Master Dealer + Master Driver).',
        targetName: 'DAMTrack_Logistik_Motor_Honda',
        details: [
          'Membuat 5 tab terpadu: Trip (termasuk Serah Terima, Foto & rumus ETA), Surat_Jalan, Daftar_Unit (No. Mesin & Rangka), Master_Dealer, dan Master_Driver',
          googleUser?.email
            ? `Mendaftarkan ${googleUser.email} sebagai admin di tab Master_Driver`
            : 'Mengisi header mapping email driver pada tab Master_Driver',
          hasLoadedStops
            ? 'Menyalin baris pengiriman aktif, rincian unit, master dealer & tautan foto ke template baru'
            : 'Mengisi baris header kolom siap pakai (tanpa data bawaan)',
        ],
        confirmLabel: 'Buat Template Sheet',
      },
      action: async () => {
        const createdConfig = await createLogisticsTemplateSpreadsheet(
          accessToken,
          allTrips,
          'DAMTrack_Logistik_Motor_Honda',
          googleUser?.email,
          googleUser?.displayName
        );
        onUpdateConnection({
          ...createdConfig,
          photoUploadWebAppUrl: resolvedSavedPhotoWebAppUrl,
        });
        setSelectedMeta({
          spreadsheetId: createdConfig.spreadsheetId,
          title: createdConfig.spreadsheetTitle,
          sheets: [
            { sheetId: 0, title: 'Trip' },
            { sheetId: 1, title: 'Surat_Jalan' },
            { sheetId: 2, title: 'Daftar_Unit' },
            { sheetId: 3, title: 'Master_Dealer' },
            { sheetId: 4, title: 'Master_Driver' },
          ],
        });
        setJadwalTab(createdConfig.jadwalSheet);
        setSuratJalanTab(createdConfig.suratJalanSheet || 'Surat_Jalan');
        setUnitTab(createdConfig.unitSheet || 'Daftar_Unit');
        setLogTab(createdConfig.logSheet);
        setDriverTab(createdConfig.driverSheet || 'Master_Driver');
        setDealerTab(createdConfig.dealerSheet || 'Master_Dealer');
        await inspectDriverMappingTab(
          createdConfig.spreadsheetId,
          createdConfig.driverSheet || 'Master_Driver'
        );
        await handleLoadDriveFiles();
        setStatusMsg(
          `Spreadsheet baru "${createdConfig.spreadsheetTitle}" (Trip, Surat_Jalan, Daftar_Unit, Master_Dealer & Master_Driver) berhasil dibuat!`
        );
        onNotify(`✓ Template "${createdConfig.spreadsheetTitle}" berhasil dibuat di Google Drive.`);
      },
    });
  };

  const requestExportToSheet = () => {
    if (!accessToken || !selectedMeta || !jadwalTab) {
      setErrorMsg('Pilih file Spreadsheet dan Tab Trip terlebih dahulu.');
      return;
    }

    const totalStops = allTrips.reduce((sum, t) => sum + t.stops.length, 0);

    setConfirmState({
      payload: {
        title: 'Konfirmasi Perbarui Google Sheet',
        description:
          'Data jadwal yang sudah ada pada tab target di Google Sheet akan diperbarui sesuai kondisi trip saat ini.',
        targetName: selectedMeta.title,
        details: [
          `Memperbarui tab "${jadwalTab}" dengan ${totalStops} baris terpadu (${allTrips.length} trip · termasuk Penerima, Catatan & tautan Foto)`,
          suratJalanTab
            ? `Memperbarui tab "${suratJalanTab}" (Tgl Surat Jalan, Check Out, Terima, Lead Time)`
            : 'Tab Surat Jalan tidak dipilih',
          dealerTab
            ? `Menggunakan rumus ETA dari tab "${dealerTab}" (Waktu_Berangkat + Waktu_Tempuh_Standar)`
            : 'Tab Master Dealer belum dipilih (ETA ditulis nilai statis)',
        ],
        confirmLabel: 'Konfirmasi & Kirim Data',
      },
      action: async () => {
        const activeConfig: SheetConnectionConfig = {
          spreadsheetId: selectedMeta.spreadsheetId,
          spreadsheetTitle: selectedMeta.title,
          webViewLink:
            connection?.webViewLink ||
            `https://docs.google.com/spreadsheets/d/${selectedMeta.spreadsheetId}/edit`,
          jadwalSheet: jadwalTab,
          suratJalanSheet: suratJalanTab,
          unitSheet: unitTab,
          logSheet: logTab,
          driverSheet: driverTab || undefined,
          dealerSheet: dealerTab || undefined,
          photoUploadWebAppUrl: resolvedSavedPhotoWebAppUrl,
          vehiclePlateFilter: plateFilter || undefined,
        };
        await exportTripsToSheet(accessToken, activeConfig, allTrips);
        const nowTime =
          new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
        onUpdateConnection({ ...activeConfig, lastSyncedAt: nowTime });
        setStatusMsg(`Data jadwal berhasil dikirim ke "${selectedMeta.title}".`);
        onNotify(`✓ Data berhasil diperbarui di Google Sheet "${selectedMeta.title}".`);
      },
    });
  };

  const requestMergeLegacyLogTab = (legacyTabName: string) => {
    if (!accessToken || !selectedMeta || !jadwalTab || !legacyTabName) return;
    setConfirmState({
      payload: {
        title: 'Gabung Data Tab Serah Terima ke Tab Trip',
        description: `Menambahkan kolom Foto_CheckOut, Tgl_Serah_Terima, Nama_Penerima, Jabatan_Penerima, Catatan, dan Foto_Serah_Terima ke tab "${jadwalTab}" lalu menyalin riwayat dari tab "${legacyTabName}" yang belum terisi.`,
        targetName: selectedMeta.title,
        details: [
          `Menyelaraskan kolom terpadu pada tab "${jadwalTab}" tanpa menimpa data yang sudah ada`,
          `Menyalin data dari "${legacyTabName}" berdasarkan No_Surat_Jalan`,
          `Tab "${legacyTabName}" lama tetap disimpan utuh (tidak dihapus) agar mudah ditinjau/dikembalikan`,
        ],
        confirmLabel: 'Gabungkan ke Tab Trip',
      },
      action: async () => {
        const activeConfig: SheetConnectionConfig = {
          spreadsheetId: selectedMeta.spreadsheetId,
          spreadsheetTitle: selectedMeta.title,
          webViewLink:
            connection?.webViewLink ||
            `https://docs.google.com/spreadsheets/d/${selectedMeta.spreadsheetId}/edit`,
          jadwalSheet: jadwalTab,
          suratJalanSheet: suratJalanTab,
          unitSheet: unitTab,
          logSheet: legacyTabName,
          driverSheet: driverTab || undefined,
          vehiclePlateFilter: plateFilter || undefined,
        };
        const res = await mergeLogSheetIntoTripSheet(accessToken, activeConfig, legacyTabName);
        const addedNote =
          res.columnsAdded.length > 0
            ? `${res.columnsAdded.length} kolom disiapkan`
            : 'kolom sudah lengkap';
        const msg = `✓ Penggabungan selesai (${addedNote}, ${res.backfilledRows} baris disalin dari "${legacyTabName}").`;
        setStatusMsg(msg);
        onNotify(msg);
      },
    });
  };

  const requestResetTripStatuses = () => {
    if (!accessToken || !selectedMeta || !jadwalTab) {
      setErrorMsg('Pilih file Spreadsheet dan Tab Jadwal terlebih dahulu.');
      return;
    }

    const activePlate = isDriverLocked
      ? driverMapping?.vehiclePlate
      : plateFilter || undefined;

    setConfirmState({
      payload: {
        title: 'Reset Status Perjalanan & Check Out',
        description:
          'Mengosongkan riwayat check out gudang (Tgl/Waktu Berangkat, Koordinat/Foto CheckOut), data serah terima (Tanggal, Waktu, Koordinat, Penerima, Catatan, Foto), lead time, dan mengembalikan semua status dealer ke "Menunggu".',
        targetName: selectedMeta.title,
        details: [
          activePlate
            ? `Khusus armada Nopol: ${activePlate}`
            : 'Semua armada pada tab ' + jadwalTab,
          'Mengosongkan kolom check out, serah terima, foto & lead time pada tab Trip & Surat Jalan',
          'Mengubah Status stop kembali menjadi "Menunggu" dan menarik ulang data bersih ke aplikasi',
        ],
        confirmLabel: 'Reset & Muat Ulang',
      },
      action: async () => {
        const sheetTitles = selectedMeta.sheets.map((s) => s.title);
        const effectiveResetUnitTab =
          unitTab ||
          findUnitTabTitle(sheetTitles, [jadwalTab, suratJalanTab, dealerTab, driverTab, logTab]);
        const activeConfig: SheetConnectionConfig = {
          spreadsheetId: selectedMeta.spreadsheetId,
          spreadsheetTitle: selectedMeta.title,
          webViewLink:
            connection?.webViewLink ||
            `https://docs.google.com/spreadsheets/d/${selectedMeta.spreadsheetId}/edit`,
          jadwalSheet: jadwalTab,
          suratJalanSheet: suratJalanTab,
          unitSheet: effectiveResetUnitTab,
          logSheet: logTab,
          driverSheet: driverTab || undefined,
          dealerSheet: dealerTab || undefined,
          vehiclePlateFilter: activePlate,
        };
        const res = await resetTripStatusesInSheet(accessToken, activeConfig, activePlate);
        onApplyImportedTrips([], 0, '');
        const resetCompanionTabs = [
          suratJalanTab,
          effectiveResetUnitTab,
          dealerTab,
          driverTab && effectiveRole === 'admin' ? driverTab : '',
        ].filter(Boolean);
        const [jadwalRows, resetBatched] = await Promise.all([
          readTripSheetValues(accessToken, selectedMeta.spreadsheetId, jadwalTab),
          resetCompanionTabs.length > 0
            ? readMultipleSheetValues(accessToken, selectedMeta.spreadsheetId, resetCompanionTabs)
            : Promise.resolve({} as Record<string, string[][]>),
        ]);
        const suratJalanRows = suratJalanTab ? resetBatched[suratJalanTab] || [] : [];
        const unitRows = effectiveResetUnitTab
          ? resetBatched[effectiveResetUnitTab] || []
          : [];
        const dealerRows = dealerTab ? resetBatched[dealerTab] || [] : [];
        const allMappings =
          driverTab && effectiveRole === 'admin'
            ? parseAllDriverMappings(resetBatched[driverTab] || [])
            : [];
        const { truckTrips, importedCount, primaryTripId } = parseSheetsToTrips(
          jadwalRows,
          unitRows,
          [],
          {
            vehiclePlateFilter: activePlate,
            driverMapping,
            allDriverMappings: allMappings,
            userEmailFilter: googleUser?.email || undefined,
            suratJalanRows,
            dealerRows,
          }
        );
        onApplyImportedTrips(truckTrips, importedCount, primaryTripId);
        setStatusMsg(
          `✓ ${res.resetRows} baris direset ke "Menunggu". Silakan lakukan Check Out Gudang dari Dashboard.`
        );
        onNotify('✓ Riwayat & status direset. Siap melakukan Check Out Gudang.');
      },
    });
  };

  const requestSaveCloudPrimarySheet = () => {
    if (!selectedMeta || !jadwalTab || !onSaveCloudPrimarySheet) return;

    const targetConfig: SheetConnectionConfig = {
      spreadsheetId: selectedMeta.spreadsheetId,
      spreadsheetTitle: selectedMeta.title,
      webViewLink:
        connection?.webViewLink ||
        `https://docs.google.com/spreadsheets/d/${selectedMeta.spreadsheetId}/edit`,
      jadwalSheet: jadwalTab,
      suratJalanSheet: suratJalanTab,
      unitSheet: unitTab,
      logSheet: logTab,
      driverSheet: driverTab || undefined,
      dealerSheet: dealerTab || undefined,
      photoUploadWebAppUrl: resolvedSavedPhotoWebAppUrl,
    };

    setConfirmState({
      payload: {
        title: 'Jadikan Sheet Utama Semua Driver',
        description:
          'Google Sheet ini akan disimpan di database pusat agar setiap driver yang login dengan Google otomatis terhubung tanpa perlu menempelkan link lagi.',
        targetName: selectedMeta.title,
        details: [
          `Tab Jadwal: ${jadwalTab} · Mapping Driver: ${driverTab || 'Belum dipilih'}`,
          'Driver cukup Sign in with Google di perangkat mana pun dan data langsung tersaring sesuai Master_Driver',
          'Admin dapat mengganti ke Google Sheet lain kapan saja lewat menu ini',
        ],
        confirmLabel: 'Simpan sebagai Sheet Utama',
      },
      action: async () => {
        await onSaveCloudPrimarySheet(targetConfig);
        setStatusMsg(
          `✓ "${selectedMeta.title}" disimpan di Cloud sebagai Google Sheet utama semua driver!`
        );
        onNotify(`✓ Sheet utama terpusat diperbarui ke "${selectedMeta.title}".`);
      },
    });
  };

  const requestClearCloudPrimarySheet = () => {
    if (!cloudPrimarySheet || !onClearCloudPrimarySheet) return;
    setConfirmState({
      payload: {
        title: 'Lepas Sheet Utama Terpusat',
        description:
          'Pengaturan Google Sheet terpusat akan dihapus dari database. Driver perlu memilih atau menempelkan link sheet secara manual hingga Admin mengatur ulang.',
        targetName: cloudPrimarySheet.spreadsheetTitle,
        details: [
          'Menghapus pointer Sheet utama di Cloud (data di Google Sheet Anda tidak ikut terhapus)',
        ],
        confirmLabel: 'Lepas Pengaturan Pusat',
      },
      action: async () => {
        await onClearCloudPrimarySheet();
        setStatusMsg('Pengaturan Google Sheet terpusat berhasil dilepas.');
        onNotify('Pengaturan Sheet utama terpusat telah dihapus.');
      },
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmState) return;
    setConfirmState((prev) =>
      prev ? { ...prev, payload: { ...prev.payload, isLoading: true } } : null
    );
    setErrorMsg(null);
    try {
      await confirmState.action();
      setConfirmState(null);
    } catch (err) {
      setConfirmState(null);
      handleApiError(err);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-[2200] flex items-center justify-center p-3 sm:p-4 bg-slate-950/45 backdrop-blur-sm">
        <div className="fixed inset-0" onClick={onClose} />

        <div className="relative z-10 w-full max-w-xl max-h-[88vh] glass-modal rounded-3xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-150">
          {/* Header */}
          <div className="px-4 py-3.5 bg-slate-900/90 backdrop-blur-xl text-white border-b border-white/15 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="font-bold text-xs sm:text-sm truncate">
                  Sinkronisasi Google Sheets & Drive
                </h2>
                <p className="text-[10px] sm:text-[11px] text-slate-300 truncate">
                  {connection
                    ? `Terhubung: ${connection.spreadsheetTitle}`
                    : 'Hubungkan jadwal & log serah terima dengan Google Sheet'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
              aria-label="Tutup jendela sinkronisasi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
            {/* Step 1: Google Sign-In Status */}
            {needsAuth ? (
              <div className="glass-subsurface rounded-2xl p-5 text-center space-y-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/25 text-emerald-700 flex items-center justify-center mx-auto">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-slate-900 text-sm">
                    Masuk dengan Akun Google Anda
                  </h3>
                  <p className="text-xs text-slate-600 max-w-sm mx-auto leading-relaxed">
                    Masuk menggunakan Google agar aplikasi dapat melihat daftar Google Sheet di Google Drive Anda, memuat jadwal pengiriman, dan memperbarui log serah terima.
                  </p>
                </div>
                <div className="pt-1 flex justify-center">
                  <GoogleSignInButton
                    onClick={() => handleLoginClick(false)}
                    disabled={isLoggingIn}
                    label={isLoggingIn ? 'Menghubungkan...' : 'Sign in with Google'}
                  />
                </div>
              </div>
            ) : (
              <>
                {/* Signed-in Banner */}
                <div className="flex items-center justify-between gap-2 bg-emerald-500/10 backdrop-blur-md border border-emerald-500/25 rounded-2xl px-3 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {googleUser?.photoURL ? (
                      <img
                        src={googleUser.photoURL}
                        alt={googleUser.displayName || 'Google User'}
                        className="w-8 h-8 rounded-full object-cover shrink-0 ring-2 ring-white/80"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                        {(googleUser?.displayName || 'G')[0]}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 text-xs truncate">
                        {googleUser?.displayName || 'Akun Google Terhubung'}
                      </p>
                      <p className="text-[11px] text-slate-600 truncate">
                        {googleUser?.email || 'Sesi Google Drive & Sheets Aktif'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onGoogleLogout}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white/75 hover:bg-white border border-white/85 rounded-xl shadow-xs transition-colors cursor-pointer shrink-0"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Putuskan</span>
                  </button>
                </div>

                {hasDriveAccess === false &&
                  !isValidAppsScriptWebAppUrl(resolvedSavedPhotoWebAppUrl) && (
                  <div className="p-2.5 bg-amber-500/10 backdrop-blur-md border border-amber-500/25 rounded-2xl flex items-center justify-between gap-2.5 text-amber-950">
                    <div className="flex items-start gap-2 min-w-0">
                      <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 text-[11px] leading-snug">
                        <p className="font-bold">Izin Simpan Foto ke Google Drive Belum Aktif</p>
                        <p className="text-amber-800">
                          Aktifkan izin Google Drive agar foto Check Out &amp; Serah Terima dapat disimpan.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleLoginClick(true)}
                      disabled={isLoggingIn}
                      className="px-2.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isLoggingIn ? 'Memproses...' : 'Izinkan Drive'}
                    </button>
                  </div>
                )}

                {/* Centralized Cloud Sheet Banner */}
                <div className="p-2.5 bg-indigo-500/10 backdrop-blur-md border border-indigo-500/25 rounded-2xl space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-indigo-950 font-bold text-[11px] min-w-0">
                      <Cloud className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      <span className="truncate">
                        {cloudPrimarySheet
                          ? `Sheet Utama Pusat: ${cloudPrimarySheet.spreadsheetTitle}`
                          : 'Sheet Utama Pusat (Cloud): Belum Diatur'}
                      </span>
                    </div>
                    {cloudPrimarySheet &&
                      selectedMeta?.spreadsheetId !== cloudPrimarySheet.spreadsheetId && (
                        <button
                          type="button"
                          onClick={() => handleInspectSpreadsheet(cloudPrimarySheet.spreadsheetId, false)}
                          disabled={isBusy}
                          className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-[10px] cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          Pakai Sheet Pusat
                        </button>
                      )}
                  </div>
                  <p className="text-[10px] text-indigo-950/80 leading-relaxed">
                    {cloudPrimarySheet
                      ? 'Semua driver yang Sign in with Google otomatis menarik jadwal dari sheet ini tanpa menempelkan link.'
                      : isFirestoreAdmin
                      ? 'Pilih atau buat Google Sheet di bawah lalu klik "Jadikan Sheet Utama Semua Driver" agar driver tinggal login saja.'
                      : 'Admin belum menetapkan Google Sheet terpusat. Anda dapat memilih atau menempelkan link Google Sheet di bawah.'}
                  </p>
                  {cloudPrimarySheet && isFirestoreAdmin && onClearCloudPrimarySheet && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={requestClearCloudPrimarySheet}
                        disabled={isBusy}
                        className="text-[10px] font-semibold text-indigo-700 hover:text-rose-600 cursor-pointer disabled:opacity-50"
                      >
                        Lepas Pengaturan Pusat
                      </button>
                    </div>
                  )}
                </div>

                {/* Error & Status Feedback */}
                {errorMsg && (
                  <div className="p-2.5 bg-rose-500/10 backdrop-blur-md border border-rose-500/25 rounded-2xl flex items-start gap-2 text-rose-800 text-[11px]">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {statusMsg && (
                  <div className="p-2.5 bg-emerald-500/10 backdrop-blur-md border border-emerald-500/25 rounded-2xl flex items-start gap-2 text-emerald-900 text-[11px]">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{statusMsg}</span>
                  </div>
                )}

                {/* Step 2: Pilih Spreadsheet dari Google Drive atau ID / Buat Baru */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-slate-900 text-xs">
                      1. Pilih File Google Sheet di Google Drive
                    </h3>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={requestCreateTemplate}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-[11px] shadow-xs cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Buat Template Baru</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleLoadDriveFiles}
                        disabled={isLoadingFiles}
                        className="p-1.5 text-slate-600 hover:text-slate-900 bg-white/75 hover:bg-white border border-white/85 rounded-xl cursor-pointer transition-colors"
                        title="Segarkan daftar Google Drive"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Manual URL / ID input */}
                  <div className="flex gap-1.5">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                      <input
                        type="text"
                        value={manualInput}
                        onChange={(e) => setManualInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !isBusy && manualInput.trim()) {
                            e.preventDefault();
                            handleInspectSpreadsheet(manualInput);
                          }
                        }}
                        placeholder="Tempel Link Google Sheet atau Spreadsheet ID..."
                        className="glass-input w-full pl-8 pr-2.5 py-2 text-xs rounded-xl"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleInspectSpreadsheet(manualInput)}
                      disabled={isBusy || !manualInput.trim()}
                      className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs cursor-pointer disabled:opacity-50 shrink-0 shadow-xs"
                    >
                      Buka ID
                    </button>
                  </div>

                  {/* Drive Spreadsheet List */}
                  <div className="border border-slate-200/75 rounded-2xl overflow-hidden max-h-36 overflow-y-auto divide-y divide-slate-200/60 bg-white/55 backdrop-blur-md">
                    {isLoadingFiles ? (
                      <div className="p-3 text-center text-slate-500 text-[11px]">
                        Memuat daftar Google Sheet dari Drive...
                      </div>
                    ) : driveFiles.length === 0 ? (
                      <div className="p-3 text-center text-slate-500 text-[11px]">
                        Belum ada file Google Sheet ditemukan. Anda bisa klik <strong>Buat Template Baru</strong> atau tempel ID Sheet di atas.
                      </div>
                    ) : (
                      driveFiles.map((file) => {
                        const isSelected = selectedMeta?.spreadsheetId === file.id;
                        return (
                          <button
                            key={file.id}
                            type="button"
                            onClick={() => handleInspectSpreadsheet(file.id)}
                            className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-emerald-500/12 text-emerald-950'
                                : 'bg-transparent hover:bg-white/75 text-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileSpreadsheet
                                className={`w-4 h-4 shrink-0 ${
                                  isSelected ? 'text-emerald-600' : 'text-slate-400'
                                }`}
                              />
                              <span className="font-semibold text-xs truncate">
                                {file.name}
                              </span>
                              {file.shared && (
                                <span className="text-[9px] font-semibold text-sky-700 shrink-0">
                                  · Dibagikan
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-mono text-slate-500 shrink-0">
                              {isSelected ? 'Dipilih ✓' : 'Pilih'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Step 3: Mapping Tab Sheet & Aksi Sinkronisasi */}
                {selectedMeta && (
                  <div className="glass-subsurface rounded-2xl p-3.5 space-y-3">
                    {isFirestoreAdmin &&
                      cloudPrimarySheet &&
                      cloudPrimarySheet.spreadsheetId !== selectedMeta.spreadsheetId &&
                      onSaveCloudPrimarySheet && (
                        <div className="p-2.5 bg-amber-500/10 backdrop-blur-md border border-amber-500/25 rounded-2xl space-y-2 text-[11px] text-amber-950">
                          <div className="flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <div className="min-w-0 leading-snug">
                              <p className="font-bold">
                                Sheet Utama Pusat masih memakai file lama (&ldquo;{cloudPrimarySheet.spreadsheetTitle}&rdquo;)
                              </p>
                              <p className="text-amber-900/90 mt-0.5">
                                Agar Check Out, Serah Terima &amp; semua akun berpindah permanen ke &ldquo;{selectedMeta.title}&rdquo;, klik tombol di bawah.
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={requestSaveCloudPrimarySheet}
                            disabled={isBusy || !jadwalTab}
                            className="w-full py-2 px-3 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
                          >
                            <CloudUpload className="w-3.5 h-3.5" />
                            <span>Pindahkan Sheet Utama ke File Ini Sekarang</span>
                          </button>
                        </div>
                      )}

                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block">
                          Spreadsheet Terpilih
                        </span>
                        <h4 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
                          {selectedMeta.title}
                        </h4>
                      </div>
                      {connection?.webViewLink && (
                        <a
                          href={connection.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 shrink-0"
                        >
                          <span>Buka Sheet</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                          Tab Trip / Jadwal Pengiriman
                        </label>
                        <select
                          value={jadwalTab}
                          onChange={(e) =>
                            handleTabSelectionChange(
                              e.target.value,
                              suratJalanTab,
                              unitTab,
                              logTab,
                              driverTab
                            )
                          }
                          className="glass-input w-full px-2.5 py-1.5 text-xs rounded-xl"
                        >
                          {selectedMeta.sheets.map((s) => (
                            <option key={s.sheetId} value={s.title}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                          Tab Surat Jalan (Opsional)
                        </label>
                        <select
                          value={suratJalanTab}
                          onChange={(e) =>
                            handleTabSelectionChange(
                              jadwalTab,
                              e.target.value,
                              unitTab,
                              logTab,
                              driverTab
                            )
                          }
                          className="glass-input w-full px-2.5 py-1.5 text-xs rounded-xl"
                        >
                          <option value="">-- Tidak Dipakai --</option>
                          {selectedMeta.sheets.map((s) => (
                            <option key={s.sheetId} value={s.title}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <label className="block text-[10px] font-semibold text-slate-600">
                            Tab Detail Unit (No. Mesin / Daftar_Unit)
                          </label>
                          {!unitTab && (
                            <button
                              type="button"
                              onClick={requestAddDaftarUnitTab}
                              disabled={isBusy}
                              className="text-[10px] font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer disabled:opacity-50"
                            >
                              + Buat Tab
                            </button>
                          )}
                        </div>
                        <select
                          value={unitTab}
                          onChange={(e) =>
                            handleTabSelectionChange(
                              jadwalTab,
                              suratJalanTab,
                              e.target.value,
                              logTab,
                              driverTab
                            )
                          }
                          className="glass-input w-full px-2.5 py-1.5 text-xs rounded-xl"
                        >
                          <option value="">-- Otomatis / Tidak Dipakai --</option>
                          {selectedMeta.sheets.map((s) => (
                            <option key={s.sheetId} value={s.title}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <label className="block text-[10px] font-semibold text-slate-600">
                            Tab Master Dealer (Koordinat &amp; ETA)
                          </label>
                          {!dealerTab && (
                            <button
                              type="button"
                              onClick={requestAddMasterDealerTab}
                              disabled={isBusy}
                              className="text-[10px] font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer disabled:opacity-50"
                            >
                              + Buat Tab
                            </button>
                          )}
                        </div>
                        <select
                          value={dealerTab}
                          onChange={(e) =>
                            handleTabSelectionChange(
                              jadwalTab,
                              suratJalanTab,
                              unitTab,
                              logTab,
                              driverTab,
                              plateFilter,
                              e.target.value
                            )
                          }
                          className="glass-input w-full px-2.5 py-1.5 text-xs rounded-xl"
                        >
                          <option value="">-- Tidak Dipakai --</option>
                          {selectedMeta.sheets.map((s) => (
                            <option key={s.sheetId} value={s.title}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                        {dealerTab && jadwalTab && (
                          <button
                            type="button"
                            onClick={requestApplyEtaFormulas}
                            disabled={isBusy}
                            className="mt-1.5 w-full px-2 py-1 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-800 border border-indigo-500/25 rounded-xl text-[10px] font-semibold cursor-pointer disabled:opacity-50 text-center transition-colors"
                          >
                            Terapkan Rumus ETA ke Tab {jadwalTab}
                          </button>
                        )}
                      </div>

                      <div className="bg-emerald-500/10 backdrop-blur-md border border-emerald-500/25 rounded-2xl p-2.5 flex flex-col justify-between gap-1.5">
                        <div>
                          <span className="block text-[10px] font-bold text-emerald-900">
                            Serah Terima &amp; Foto (Terpadu)
                          </span>
                          <p className="text-[10px] text-emerald-800/90 leading-snug">
                            Penerima, Catatan &amp; Foto Drive langsung disimpan ke tab{' '}
                            <strong>{jadwalTab || 'Trip'}</strong>.
                          </p>
                        </div>
                        {logTab && logTab !== jadwalTab && logTab !== suratJalanTab && (
                          <button
                            type="button"
                            onClick={() => requestMergeLegacyLogTab(logTab)}
                            disabled={isBusy}
                            className="w-full px-2 py-1 bg-white/80 hover:bg-white text-emerald-800 border border-emerald-500/25 rounded-xl text-[10px] font-semibold cursor-pointer disabled:opacity-50 text-center"
                          >
                            Gabung Data &ldquo;{logTab}&rdquo; → {jadwalTab}
                          </button>
                        )}
                      </div>

                      <div className="sm:col-span-2">
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <label className="block text-[10px] font-semibold text-slate-600">
                            Tab Master Driver (Mapping Email)
                          </label>
                          {!driverTab && (
                            <button
                              type="button"
                              onClick={requestAddMasterDriverTab}
                              disabled={isBusy}
                              className="text-[10px] font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer disabled:opacity-50"
                            >
                              + Buat Tab
                            </button>
                          )}
                        </div>
                        <select
                          value={driverTab}
                          onChange={(e) =>
                            handleTabSelectionChange(
                              jadwalTab,
                              suratJalanTab,
                              unitTab,
                              logTab,
                              e.target.value
                            )
                          }
                          className="glass-input w-full px-2.5 py-1.5 text-xs rounded-xl"
                        >
                          <option value="">-- Tidak Dipakai --</option>
                          {selectedMeta.sheets.map((s) => (
                            <option key={s.sheetId} value={s.title}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Status Validasi Master_Driver */}
                    {driverMapping && (
                      <div className="p-2.5 bg-emerald-500/10 backdrop-blur-md border border-emerald-500/25 rounded-2xl flex items-start gap-2 text-emerald-950 text-[11px]">
                        <UserCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p className="font-bold">
                            Akun Terverifikasi: {driverMapping.driverName}{' '}
                            <span className="uppercase text-[10px] font-mono text-emerald-700 ml-1">
                              · {driverMapping.role}
                            </span>
                          </p>
                          <p className="text-[10px] text-emerald-800 mt-0.5">
                            {driverMapping.role === 'admin'
                              ? 'Akses penuh seluruh jadwal pengiriman & Nopol.'
                              : `Dedicated Nopol: ${driverMapping.vehiclePlate || '-'} · Gudang: ${
                                  driverMapping.warehouseName || 'Sesuai Jadwal'
                                }`}
                          </p>
                        </div>
                      </div>
                    )}

                    {driverMappingError && (
                      <div className="p-2.5 bg-amber-500/10 backdrop-blur-md border border-amber-500/25 rounded-2xl flex items-start gap-2 text-amber-900 text-[11px]">
                        <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>{driverMappingError}</span>
                      </div>
                    )}

                    {/* Filter Khusus Driver (1 Nopol) */}
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                        Filter No. Pol Truk (Dedicated 1 Nopol)
                      </label>
                      {isDriverLocked ? (
                        <div className="w-full px-3 py-2 text-xs bg-white/55 border border-white/85 rounded-xl text-slate-800 font-semibold flex items-center justify-between gap-2">
                          <span>{driverMapping?.vehiclePlate}</span>
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
                            <Lock className="w-3 h-3" />
                            <span>Terkunci sesuai Master_Driver</span>
                          </span>
                        </div>
                      ) : availablePlates.length > 0 ? (
                        <select
                          value={plateFilter}
                          onChange={(e) =>
                            handleTabSelectionChange(
                              jadwalTab,
                              suratJalanTab,
                              unitTab,
                              logTab,
                              driverTab,
                              e.target.value
                            )
                          }
                          className="glass-input w-full px-2.5 py-1.5 text-xs rounded-xl font-medium"
                        >
                          <option value="">Semua Nopol (Seluruh Isi Sheet)</option>
                          {availablePlates.map((item) => (
                            <option key={item.plate} value={item.plate}>
                              {item.plate}
                              {item.driverName ? ` — ${item.driverName}` : ''}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={plateFilter}
                          onChange={(e) =>
                            handleTabSelectionChange(
                              jadwalTab,
                              suratJalanTab,
                              unitTab,
                              logTab,
                              driverTab,
                              e.target.value
                            )
                          }
                          placeholder="Kosongkan untuk semua Nopol, atau ketik No. Pol truk Anda..."
                          className="glass-input w-full px-2.5 py-1.5 text-xs rounded-xl"
                        />
                      )}
                    </div>

                    <div
                      className={`grid grid-cols-1 ${
                        effectiveRole === 'admin' ? 'sm:grid-cols-2' : ''
                      } gap-2 pt-1`}
                    >
                      <button
                        type="button"
                        onClick={handleImportFromSheet}
                        disabled={isBusy || !jadwalTab || (hasDriverMappings && !driverMapping)}
                        className="py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Tarik Data ke Dashboard</span>
                      </button>

                      {effectiveRole === 'admin' && (
                        <button
                          type="button"
                          onClick={requestExportToSheet}
                          disabled={isBusy || !jadwalTab}
                          className="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Kirim Jadwal ke Sheet</span>
                        </button>
                      )}
                    </div>

                    {isFirestoreAdmin && onSaveCloudPrimarySheet && (
                      <button
                        type="button"
                        onClick={requestSaveCloudPrimarySheet}
                        disabled={isBusy || !jadwalTab}
                        className="w-full py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
                      >
                        <CloudUpload className="w-3.5 h-3.5" />
                        <span>
                          {cloudPrimarySheet?.spreadsheetId === selectedMeta.spreadsheetId
                            ? 'Perbarui Pengaturan Sheet Utama Pusat (Cloud)'
                            : 'Jadikan Sheet Utama Semua Driver (Cloud)'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={requestResetTripStatuses}
                      disabled={isBusy || !jadwalTab}
                      className="w-full py-2 px-3 bg-white/75 hover:bg-amber-500/10 text-amber-800 border border-amber-500/30 font-semibold rounded-xl text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                      <span>Reset Riwayat Check Out &amp; Status ke Menunggu</span>
                    </button>

                    {/* Pengaturan Penyimpanan Foto Terpusat via Google Apps Script */}
                    <div className="p-3 bg-sky-500/10 backdrop-blur-md border border-sky-500/25 rounded-2xl space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Camera className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                          <span className="font-bold text-sky-950 text-[11px] truncate">
                            Arsip Foto Terpusat ke Drive Pusat (DAMTrack)
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-bold shrink-0 ${
                            isValidAppsScriptWebAppUrl(resolvedSavedPhotoWebAppUrl)
                              ? 'text-emerald-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {isValidAppsScriptWebAppUrl(resolvedSavedPhotoWebAppUrl)
                            ? '· Aktif Semua User'
                            : '· Belum Aktif'}
                        </span>
                      </div>

                      {isFirestoreAdmin ? (
                        <div className="space-y-2">
                          <p className="text-[10px] text-sky-950/85 leading-snug">
                            Tempel URL Web App Google Apps Script milik akun pemilik Sheet (<strong>damtracking@gmail.com</strong>) agar foto Check Out &amp; Serah Terima dari driver mana pun langsung tersimpan ke folder <strong>DAMTrack</strong> di Drive pusat.
                          </p>
                          <input
                            type="url"
                            value={photoWebAppUrl}
                            onChange={(e) => {
                              setPhotoWebAppUrl(e.target.value);
                              setWebAppTestResult(null);
                            }}
                            placeholder="https://script.google.com/macros/s/.../exec"
                            className="glass-input w-full px-2.5 py-1.5 text-[11px] font-mono rounded-xl"
                          />
                          {webAppTestResult && (
                            <div className="p-2 bg-emerald-500/10 border border-emerald-500/25 rounded-xl text-[10px] text-emerald-900 flex items-start gap-1.5">
                              <FolderCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                              <span>{webAppTestResult}</span>
                            </div>
                          )}
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={handleTestPhotoWebApp}
                              disabled={isTestingWebApp || isBusy || !photoWebAppUrl.trim()}
                              className="px-2.5 py-1.5 bg-white/80 hover:bg-white text-sky-800 border border-sky-500/25 rounded-xl text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              {isTestingWebApp ? 'Menguji...' : 'Tes Koneksi'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSavePhotoWebAppUrl()}
                              disabled={isBusy || isTestingWebApp || !photoWebAppUrl.trim()}
                              className="px-2.5 py-1.5 bg-sky-700 hover:bg-sky-800 text-white rounded-xl text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              Simpan &amp; Aktifkan ke Semua User
                            </button>
                            {isValidAppsScriptWebAppUrl(resolvedSavedPhotoWebAppUrl) && (
                              <button
                                type="button"
                                onClick={() => handleSavePhotoWebAppUrl('')}
                                disabled={isBusy}
                                className="px-2 py-1.5 text-[10px] font-semibold text-slate-600 hover:text-rose-600 cursor-pointer disabled:opacity-50"
                              >
                                Nonaktifkan
                              </button>
                            )}
                          </div>

                          <div className="border border-sky-500/20 rounded-xl bg-white/75 backdrop-blur-md overflow-hidden">
                            <button
                              type="button"
                              onClick={() => setShowAppsScriptGuide((prev) => !prev)}
                              className="w-full px-2.5 py-1.5 flex items-center justify-between text-left bg-sky-500/10 hover:bg-sky-500/15 text-[10px] font-bold text-sky-950 cursor-pointer transition-colors"
                            >
                              <span>Panduan &amp; Kode Google Apps Script (Copy-Paste)</span>
                              {showAppsScriptGuide ? (
                                <ChevronUp className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                              )}
                            </button>

                            {showAppsScriptGuide && (
                              <div className="p-2.5 space-y-2 text-[10px] text-slate-700 border-t border-sky-500/20">
                                <ol className="list-decimal pl-4 space-y-1 leading-relaxed">
                                  <li>
                                    Buka <strong>jendela Incognito / Profil Chrome khusus</strong> lalu login <strong>hanya</strong> dengan akun <strong>damtracking@gmail.com</strong> (agar tidak bentrok multi-akun saat membuka Apps Script).
                                  </li>
                                  <li>
                                    Buka <code className="font-mono bg-slate-900/5 px-1 rounded">script.google.com</code> → klik <strong>Project Baru (New project)</strong>.
                                  </li>
                                  <li>
                                    Hapus isi awal editor, klik <strong>Salin Kode Apps Script</strong> di bawah, tempelkan, lalu tekan ikon <strong>Simpan (Ctrl+S)</strong>.
                                  </li>
                                  <li>
                                    Klik <strong>Terapkan (Deploy) → Deployment baru</strong> → pilih jenis <strong>Aplikasi web (Web app)</strong>.
                                  </li>
                                  <li>
                                    Pada <em>Jalankan sebagai (Execute as)</em> pilih <strong>Saya (damtracking@gmail.com)</strong>, dan pada <em>Yang memiliki akses</em> pilih <strong>Siapa saja (Anyone)</strong>.
                                  </li>
                                  <li>
                                    Klik <strong>Terapkan</strong>, pilih <em>Advanced → Go to ... (unsafe) → Allow</em> jika muncul peringatan izin, lalu salin <strong>URL Aplikasi Web</strong> (<code className="font-mono bg-slate-900/5 px-1 rounded">.../exec</code>) dan tempel ke kolom di atas.
                                  </li>
                                </ol>
                                <button
                                  type="button"
                                  onClick={handleCopyAppsScript}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-semibold cursor-pointer"
                                >
                                  {copiedScript ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>
                                    {copiedScript
                                      ? 'Kode Apps Script Disalin!'
                                      : 'Salin Kode Apps Script'}
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <p className="text-[10px] text-sky-950/85 leading-snug">
                          {isValidAppsScriptWebAppUrl(resolvedSavedPhotoWebAppUrl)
                            ? 'Foto Check Out & Serah Terima Anda otomatis diarsipkan ke folder DAMTrack pada Google Drive pusat (tidak memakai kuota Drive pribadi).'
                            : 'Saat ini foto diarsipkan ke folder DAMTrack pada Google Drive akun yang login.'}
                        </p>
                      )}
                    </div>

                    <p className="text-[10px] text-slate-500 leading-relaxed">
                      Saat driver menekan <strong>Konfirmasi Check Out</strong>, aplikasi otomatis mengunggah foto ke Google Drive ({isValidAppsScriptWebAppUrl(resolvedSavedPhotoWebAppUrl) ? 'Drive Pusat DAMTrack' : 'Drive akun aktif'}) dan mencatat <em>Tgl_Berangkat</em>, <em>Waktu_Berangkat</em>, <em>Koordinat_CheckOut</em>, &amp; <em>Foto_CheckOut</em> di tab <strong>{jadwalTab || 'Trip'}</strong>{suratJalanTab ? <> serta memperbarui <strong>{suratJalanTab}</strong></> : ''}. Saat serah terima dealer, aplikasi mengunggah foto bukti dan mencatat <em>Tgl_Serah_Terima</em>, <em>Waktu_Serah_Terima</em>, <em>Koordinat_Serah_Terima</em>, <em>Waktu_Tempuh</em>, <em>Nama_Penerima</em>, <em>Jabatan_Penerima</em>, <em>Catatan</em>, &amp; <em>Foto_Serah_Terima</em> langsung di tab <strong>{jadwalTab || 'Trip'}</strong>.
                    </p>

                    {connection?.lastSyncedAt && (
                      <p className="text-[10px] text-slate-500 text-right font-mono tabular-nums">
                        Terakhir sinkronisasi: {connection.lastSyncedAt}
                      </p>
                    )}
                  </div>
                )}

                {/* Collapsible Format Sheet Guide for Master_Driver & Master_Dealer */}
                <div className="glass-subsurface rounded-2xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowFormatGuide((prev) => !prev)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-left bg-white/50 hover:bg-white/80 transition-colors cursor-pointer"
                  >
                    <span className="font-bold text-slate-800 text-[11px]">
                      Format Kolom Daftar_Unit, Master_Driver, Master_Dealer &amp; Rumus ETA
                    </span>
                    {showFormatGuide ? (
                      <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                  </button>

                  {showFormatGuide && (
                    <div className="p-3 space-y-3 border-t border-slate-200/60 text-[11px] text-slate-700 bg-white/45">
                      <div className="space-y-1.5">
                        <p className="text-[10px] text-slate-600 leading-relaxed">
                          1. Tab <strong>Master_Dealer</strong> menyimpan lokasi koordinat &amp; waktu tempuh standar (format <code className="font-mono bg-slate-900/5 px-1 rounded">J:MM</code>, mis. <code className="font-mono bg-slate-900/5 px-1 rounded">1:30</code>) untuk menghitung kolom <strong>ETA</strong> di tab Trip (<code className="font-mono bg-slate-900/5 px-1 rounded">Waktu_Berangkat + Waktu_Tempuh_Standar</code>):
                        </p>

                        <div className="overflow-x-auto border border-slate-200/75 rounded-xl bg-white/75">
                          <table className="w-full text-left text-[10px] border-collapse">
                            <thead className="bg-slate-100 text-slate-700 font-bold">
                              <tr>
                                {MASTER_DEALER_HEADERS.map((h) => (
                                  <th key={h} className="px-2 py-1.5 border-b border-slate-200 whitespace-nowrap">
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-slate-600 font-mono">
                              <tr>
                                <td className="px-2 py-1.5 whitespace-nowrap">DLR-001</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Honda Karawang Motor</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Karawang</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Jl. Tuparev No. 12</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Karawang</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">-6.3065, 107.3025</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">1:30</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-[10px] text-slate-600 leading-relaxed">
                          2. Tab <strong>Master_Driver</strong> memetakan Email Google setiap driver ke No. Pol truk masing-masing:
                        </p>

                        <div className="overflow-x-auto border border-slate-200/75 rounded-xl bg-white/75">
                          <table className="w-full text-left text-[10px] border-collapse">
                            <thead className="bg-slate-900/5 text-slate-700 font-bold">
                              <tr>
                                {MASTER_DRIVER_HEADERS.map((h) => (
                                  <th key={h} className="px-2 py-1.5 border-b border-slate-200/70 whitespace-nowrap">
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/60 text-slate-600 font-mono">
                              <tr>
                                <td className="px-2 py-1.5 whitespace-nowrap">driver1@gmail.com</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Budi Santoso</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">08123456789</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">B 9102 KXR</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">DAM Express</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Karawang</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">driver</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Aktif</td>
                              </tr>
                              <tr>
                                <td className="px-2 py-1.5 whitespace-nowrap">dispatcher@gmail.com</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Admin Logistik</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">08129876543</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">-</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">DAM</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Karawang</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">admin</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Aktif</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-[10px] text-slate-600 leading-relaxed">
                          3. Tab <strong>Daftar_Unit</strong> menyimpan rincian No. Mesin &amp; No. Rangka per <strong>No_Surat_Jalan</strong> (atau kolom <em>No_Mesin</em> bisa langsung diletakkan di tab Trip / Surat_Jalan):
                        </p>

                        <div className="overflow-x-auto border border-slate-200/75 rounded-xl bg-white/75">
                          <table className="w-full text-left text-[10px] border-collapse">
                            <thead className="bg-slate-900/5 text-slate-700 font-bold">
                              <tr>
                                {UNIT_HEADERS.map((h) => (
                                  <th key={h} className="px-2 py-1.5 border-b border-slate-200/70 whitespace-nowrap">
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/60 text-slate-600 font-mono">
                              <tr>
                                <td className="px-2 py-1.5 whitespace-nowrap">SJ/DAM/001</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">BEAT-CBS</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">All New Honda Beat CBS</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Hard Rock Black</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">JM91E-1048291</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">MH1JM9118RK104829</td>
                                <td className="px-2 py-1.5 whitespace-nowrap">Siap Kirim</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => handleCopyHeaders('unit')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-[10px] font-semibold cursor-pointer"
                        >
                          {copiedTab === 'unit' ? (
                            <Check className="w-3 h-3 text-emerald-200" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>
                            {copiedTab === 'unit'
                              ? 'Header Daftar_Unit Disalin!'
                              : 'Salin Header Daftar_Unit'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyHeaders('dealer')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-[10px] font-semibold cursor-pointer"
                        >
                          {copiedTab === 'dealer' ? (
                            <Check className="w-3 h-3 text-emerald-200" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>
                            {copiedTab === 'dealer'
                              ? 'Header Master_Dealer Disalin!'
                              : 'Salin Header Master_Dealer'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyHeaders('master')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-semibold cursor-pointer"
                        >
                          {copiedTab === 'master' ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>
                            {copiedTab === 'master'
                              ? 'Header Master_Driver Disalin!'
                              : 'Salin Header Master_Driver'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyHeaders('jadwal')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white/80 hover:bg-white text-slate-700 border border-slate-300/75 rounded-xl text-[10px] font-semibold cursor-pointer"
                        >
                          {copiedTab === 'jadwal' ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>
                            {copiedTab === 'jadwal'
                              ? 'Header Trip Disalin!'
                              : 'Salin Header Trip'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Modal for Write Operations */}
      <SheetConfirmDialog
        payload={confirmState?.payload || null}
        onConfirm={executeConfirmedAction}
        onCancel={() => setConfirmState(null)}
      />
    </>
  );
};
