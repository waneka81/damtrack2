import {
  DeliveryTrip,
  DealerStop,
  DeliveryStatus,
  HandoverConfirmation,
  GeotagInfo,
  MotorcycleUnit,
  WarehouseId,
} from '../types/logistics';
import {
  WAREHOUSE_LIST,
  resolveWarehouseByCity,
  createEmptyTripForWarehouse,
  formatCleanWarehouseName,
} from '../data/warehouses';
import {
  computeEtaTime,
  computeLeadTimeFromCheckout,
  formatDurationHHMM,
} from '../utils/formatDuration';

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
  shared?: boolean;
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  columnCount?: number;
  rowCount?: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  locale?: string;
  sheets: SheetTabInfo[];
}

export interface SheetConnectionConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  webViewLink?: string;
  jadwalSheet: string;
  suratJalanSheet?: string;
  unitSheet: string;
  logSheet: string;
  driverSheet?: string;
  dealerSheet?: string;
  photoUploadWebAppUrl?: string;
  vehiclePlateFilter?: string;
  lastSyncedAt?: string;
}

export interface MasterDealerRecord {
  dealerCode: string;
  dealerName: string;
  city: string;
  address: string;
  warehouseName: string;
  coordinates: [number, number] | null;
  standardTravelTime: string;
}

export interface DriverMappingRecord {
  email: string;
  driverName: string;
  driverPhone: string;
  vehiclePlate: string;
  expeditionName: string;
  warehouseName: string;
  role: 'driver' | 'admin';
  status: 'aktif' | 'nonaktif';
}

export class GoogleAuthExpiredError extends Error {
  constructor(message = 'Sesi Google berakhir. Silakan login kembali.') {
    super(message);
    this.name = 'GoogleAuthExpiredError';
  }
}

export class GoogleDrivePermissionError extends Error {
  constructor(
    message = 'Izin Google Drive belum diberikan pada sesi login Anda. Silakan setujui akses Google Drive saat diminta.'
  ) {
    super(message);
    this.name = 'GoogleDrivePermissionError';
  }
}

export class GoogleDriveStorageError extends Error {
  constructor(
    message = 'Penyimpanan Google Drive pada akun Google yang login penuh atau mencapai batas kuota.'
  ) {
    super(message);
    this.name = 'GoogleDriveStorageError';
  }
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed;
}

function quoteSheetName(sheetName: string): string {
  const escaped = sheetName.replace(/'/g, "''");
  return `'${escaped}'`;
}

function columnIndexToLetter(colIdxZeroBased: number): string {
  let temp = colIdxZeroBased + 1;
  let letter = '';
  while (temp > 0) {
    const rem = (temp - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    temp = Math.floor((temp - rem - 1) / 26);
  }
  return letter;
}

async function googleFetch(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    cache: init?.cache ?? 'no-store',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new GoogleAuthExpiredError('Token Google kedaluwarsa. Silakan Sign in with Google ulang.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawMsg = String(data?.error?.message || '');
    if (
      res.status === 429 ||
      rawMsg.toLowerCase().includes('quota exceeded') ||
      rawMsg.toLowerCase().includes('rate limit')
    ) {
      throw new Error(
        'Batas permintaan baca Google Sheets per menit sementara tercapai. Tunggu ±30–60 detik lalu coba lagi.'
      );
    }
    const apiMsg = rawMsg || `Permintaan Google API gagal (${res.status})`;
    throw new Error(apiMsg);
  }
  return data;
}

export async function listDriveSpreadsheets(
  accessToken: string
): Promise<DriveSpreadsheetFile[]> {
  const query = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink,shared)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${query}&orderBy=modifiedTime%20desc&pageSize=30&includeItemsFromAllDrives=true&supportsAllDrives=true&fields=${fields}`;

  const data = await googleFetch(url, accessToken);
  return (data.files || []) as DriveSpreadsheetFile[];
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetIdInput: string
): Promise<SpreadsheetMetadata> {
  const spreadsheetId = extractSpreadsheetId(spreadsheetIdInput);
  const fields = encodeURIComponent(
    'spreadsheetId,properties(title,locale),sheets.properties(sheetId,title,gridProperties)'
  );
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=${fields}`;

  const data = await googleFetch(url, accessToken);
  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: data.properties?.title || 'Spreadsheet Tanpa Judul',
    locale: data.properties?.locale || undefined,
    sheets: (data.sheets || []).map((s: any) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || 'Sheet1',
      columnCount: s.properties?.gridProperties?.columnCount,
      rowCount: s.properties?.gridProperties?.rowCount,
    })),
  };
}

export async function readSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<string[][]> {
  const range = encodeURIComponent(quoteSheetName(sheetTitle));
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${range}`;
  const data = await googleFetch(url, accessToken);
  return (data.values || []) as string[][];
}

export async function readMultipleSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitles: string[]
): Promise<Record<string, string[][]>> {
  const uniqueTitles = Array.from(
    new Set(sheetTitles.map((t) => (t || '').trim()).filter(Boolean))
  );
  const result: Record<string, string[][]> = {};
  if (uniqueTitles.length === 0) return result;

  if (uniqueTitles.length === 1) {
    result[uniqueTitles[0]] = await readSheetValues(accessToken, spreadsheetId, uniqueTitles[0]);
    return result;
  }

  const rangesQuery = uniqueTitles
    .map((title) => `ranges=${encodeURIComponent(quoteSheetName(title))}`)
    .join('&');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values:batchGet?${rangesQuery}`;
  const data = await googleFetch(url, accessToken);
  const valueRanges: Array<{ values?: string[][] }> = data.valueRanges || [];
  uniqueTitles.forEach((title, idx) => {
    result[title] = (valueRanges[idx]?.values || []) as string[][];
  });
  return result;
}

export async function readTripSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<string[][]> {
  const range = encodeURIComponent(quoteSheetName(sheetTitle));
  const baseUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${range}`;
  const [formattedRes, formulaRes] = await Promise.all([
    googleFetch(baseUrl, accessToken),
    googleFetch(`${baseUrl}?valueRenderOption=FORMULA`, accessToken).catch(() => null),
  ]);

  const rows = (formattedRes.values || []) as string[][];
  const formulaRows = (formulaRes?.values || []) as string[][];
  if (rows.length === 0 || formulaRows.length === 0) {
    return rows;
  }

  return rows.map((row, rIdx) => {
    const fRow = formulaRows[rIdx];
    if (!fRow) return row;
    const maxLen = Math.max(row.length, fRow.length);
    const merged: string[] = [];
    for (let c = 0; c < maxLen; c++) {
      const fVal = typeof fRow[c] === 'string' ? fRow[c] : '';
      if (fVal && /^=\s*(HYPERLINK|IMAGE)\s*\(/i.test(fVal)) {
        merged[c] = fVal;
      } else {
        merged[c] = row[c] !== undefined ? String(row[c]) : fVal ? String(fVal) : '';
      }
    }
    return merged;
  });
}

const DRIVE_PHOTO_FOLDER_NAME = 'DAMTrack';
let cachedPhotoFolderId: string | null = null;

export function clearDrivePhotoFolderCache() {
  cachedPhotoFolderId = null;
}

async function tokenHasDriveFileScope(accessToken: string): Promise<boolean> {
  if (!accessToken) return false;
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return false;
    const data = await res.json().catch(() => ({}));
    const scopeStr = String(data?.scope || '');
    return (
      scopeStr.includes('https://www.googleapis.com/auth/drive.file') ||
      scopeStr.includes('https://www.googleapis.com/auth/drive')
    );
  } catch {
    return false;
  }
}

function classifyDriveError(status: number, errData: any, fallbackMessage: string): Error {
  const apiMessage = String(errData?.error?.message || '');
  const reason = String(errData?.error?.errors?.[0]?.reason || '').toLowerCase();
  const lowerMsg = apiMessage.toLowerCase();

  if (status === 401) {
    return new GoogleAuthExpiredError('Token Google kedaluwarsa. Silakan Sign in with Google ulang.');
  }
  if (
    status === 507 ||
    reason === 'storagequotaexceeded' ||
    reason.includes('quota') ||
    lowerMsg.includes('storage quota') ||
    lowerMsg.includes('quota has been exceeded')
  ) {
    return new GoogleDriveStorageError(
      'Penyimpanan akun Google yang login mencapai batas kuota (termasuk Gmail, Google Foto & Sampah Drive).'
    );
  }
  if (reason === 'accessnotconfigured' || lowerMsg.includes('has not been used in project') || lowerMsg.includes('is disabled')) {
    return new Error(
      'Google Drive API belum aktif di Google Cloud Project aplikasi ini. Aktifkan Google Drive API di Google Cloud Console terlebih dahulu.'
    );
  }
  if (
    status === 403 &&
    (reason.includes('insufficient') ||
      reason.includes('permission') ||
      reason.includes('forbidden') ||
      reason.includes('auth') ||
      lowerMsg.includes('insufficient') ||
      lowerMsg.includes('scope') ||
      lowerMsg.includes('permission') ||
      !apiMessage)
  ) {
    return new GoogleDrivePermissionError(
      'Aplikasi belum memiliki izin akses Google Drive pada sesi login Anda. Klik lanjutkan untuk menyetujui izin Google Drive.'
    );
  }
  return new Error(apiMessage || fallbackMessage);
}

function extractDriveFileId(rawUrl: string): string | null {
  if (!rawUrl) return null;
  const dMatch = rawUrl.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (dMatch?.[1]) return dMatch[1];
  const idMatch = rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch?.[1]) return idMatch[1];
  return null;
}

export function extractPhotoUrlFromSheetCell(cellValue?: string): string {
  const raw = (cellValue || '').trim();
  if (!raw) return '';
  if (raw.startsWith('data:image/')) return raw;

  const urls = raw.match(/https?:\/\/[^\s"';)]+/gi) || [];
  for (const u of urls) {
    const fileId = extractDriveFileId(u);
    if (fileId) {
      return `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`;
    }
  }
  if (urls.length > 0 && urls[0]) return urls[0];
  return '';
}

function usesSemicolonFormulaLocale(locale?: string): boolean {
  if (!locale) return false;
  const lower = locale.toLowerCase();
  return (
    lower.startsWith('id') ||
    lower.startsWith('in') ||
    lower.startsWith('de') ||
    lower.startsWith('fr') ||
    lower.startsWith('nl') ||
    lower.startsWith('es') ||
    lower.startsWith('pt') ||
    lower.startsWith('it')
  );
}

export function buildSheetPhotoCellValue(
  rawOrViewUrl: string,
  imageUrl?: string,
  _locale?: string
): string {
  const trimmed = (rawOrViewUrl || '').trim();
  if (!trimmed && !imageUrl) return '';
  if (trimmed.startsWith('data:image/')) return '';

  const fileId = extractDriveFileId(trimmed) || (imageUrl ? extractDriveFileId(imageUrl) : null);
  if (fileId) {
    return `https://drive.google.com/file/d/${fileId}/view`;
  }
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

function parseDataUrlBase64(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('Format data URL foto tidak valid.');
  }
  return {
    mimeType: match[1] || 'image/jpeg',
    base64: match[2],
  };
}

function formatBytesGB(bytesNum: number): string {
  if (!Number.isFinite(bytesNum) || bytesNum <= 0) return '0 GB';
  const gb = bytesNum / (1024 * 1024 * 1024);
  if (gb >= 0.1) return `${gb.toFixed(2)} GB`;
  const mb = bytesNum / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

async function fetchDriveStorageDiagnostic(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)',
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' }
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data) return null;
    const email = data.user?.emailAddress ? String(data.user.emailAddress) : '';
    const q = data.storageQuota || {};
    const limit = Number(q.limit || 0);
    const usage = Number(q.usage || 0);
    const trash = Number(q.usageInDriveTrash || 0);
    const pct = limit > 0 ? Math.min(100, Math.round((usage / limit) * 100)) : null;
    const trashNote = trash > 50 * 1024 * 1024 ? `, Sampah Drive: ${formatBytesGB(trash)}` : '';
    if (limit > 0) {
      return `Akun ${email || 'Google'} terpakai ${formatBytesGB(usage)} / ${formatBytesGB(limit)} (${pct}%${trashNote}). Kosongkan Sampah Drive atau periksa akun Google yang login.`;
    }
    if (email) {
      return `Kuota Drive akun ${email} dibatasi administrator/organisasi.`;
    }
    return null;
  } catch {
    return null;
  }
}

async function createDrivePhotoFolder(accessToken: string): Promise<string | undefined> {
  const createFetch = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: DRIVE_PHOTO_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
        appProperties: {
          damtrackPhotoFolder: 'true',
        },
      }),
    }
  );
  const createData = await createFetch.json().catch(() => ({}));
  if (!createFetch.ok) {
    throw classifyDriveError(
      createFetch.status,
      createData,
      `Gagal membuat folder foto di Google Drive (${createFetch.status}).`
    );
  }
  cachedPhotoFolderId = createData.id || null;
  return cachedPhotoFolderId || undefined;
}

async function ensureDrivePhotoFolder(accessToken: string): Promise<string | undefined> {
  if (cachedPhotoFolderId) {
    try {
      const checkRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          cachedPhotoFolderId
        )}?fields=id,name,trashed,ownedByMe,capabilities(canAddChildren)`,
        { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' }
      );
      if (checkRes.status === 401) {
        cachedPhotoFolderId = null;
        throw new GoogleAuthExpiredError('Token Google kedaluwarsa. Silakan Sign in with Google ulang.');
      }
      if (checkRes.ok) {
        const info = await checkRes.json();
        if (
          info?.id &&
          !info?.trashed &&
          info?.name === DRIVE_PHOTO_FOLDER_NAME &&
          info?.ownedByMe !== false &&
          info?.capabilities?.canAddChildren !== false
        ) {
          return info.id;
        }
      }
      cachedPhotoFolderId = null;
    } catch (err) {
      if (err instanceof GoogleAuthExpiredError) throw err;
      cachedPhotoFolderId = null;
    }
  }

  // Only select folders owned by the signed-in user ('me' in owners) so a shared folder
  // belonging to another account with full storage or restricted permissions is never picked.
  const q = encodeURIComponent(
    `name='${DRIVE_PHOTO_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false and 'me' in owners`
  );
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,ownedByMe,appProperties,capabilities(canAddChildren))&pageSize=10`,
    { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' }
  );
  if (!listRes.ok) {
    const listErr = await listRes.json().catch(() => ({}));
    throw classifyDriveError(
      listRes.status,
      listErr,
      `Gagal mengakses folder Google Drive (${listRes.status}).`
    );
  }
  const listData = await listRes.json().catch(() => ({}));
  const candidateFolders = (listData?.files || []).filter(
    (f: any) => f?.id && f?.ownedByMe !== false && f?.capabilities?.canAddChildren !== false
  );
  const appOwnedFolder = candidateFolders.find(
    (f: any) => f?.appProperties?.damtrackPhotoFolder === 'true'
  );
  const writableFolder = appOwnedFolder || candidateFolders[0];
  if (writableFolder?.id) {
    cachedPhotoFolderId = writableFolder.id;
    return cachedPhotoFolderId || undefined;
  }

  return createDrivePhotoFolder(accessToken);
}

async function performDriveMultipartUpload(
  accessToken: string,
  safeName: string,
  mimeType: string,
  base64: string,
  parentFolderId?: string
): Promise<Response> {
  const boundary = `damtrack_upload_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const metadata = {
    name: safeName,
    mimeType,
    ...(parentFolderId ? { parents: [parentFolderId] } : {}),
  };

  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n` +
    `Content-Transfer-Encoding: base64\r\n\r\n` +
    `${base64}\r\n` +
    `--${boundary}--`;

  return fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );
}

export const APPS_SCRIPT_UPLOADER_TEMPLATE = `const FOLDER_NAME = 'DAMTrack';

function getOrCreateFolder_() {
  var folders = DriveApp.getFoldersByName(FOLDER_NAME);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(FOLDER_NAME);
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  var folder = getOrCreateFolder_();
  return jsonOut_({
    ok: true,
    service: 'DAMTrack Photo Uploader',
    folderName: folder.getName(),
    folderId: folder.getId(),
  });
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!payload.base64) {
      return jsonOut_({ ok: false, error: 'Data foto base64 kosong.' });
    }
    var mimeType = payload.mimeType || 'image/jpeg';
    var fileName = String(payload.fileName || ('DAMTrack_' + Date.now() + '.jpg'))
      .replace(/[^a-zA-Z0-9._-]+/g, '_');
    var bytes = Utilities.base64Decode(payload.base64);
    var blob = Utilities.newBlob(bytes, mimeType, fileName);
    var folder = getOrCreateFolder_();
    var file = folder.createFile(blob);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (shareErr) {}
    var fileId = file.getId();
    return jsonOut_({
      ok: true,
      fileId: fileId,
      viewUrl: 'https://drive.google.com/file/d/' + fileId + '/view',
      imageUrl: 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w800',
    });
  } catch (err) {
    return jsonOut_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}`;

export function isValidAppsScriptWebAppUrl(url?: string | null): boolean {
  const trimmed = (url || '').trim();
  return /^https:\/\/script\.google\.com\/.+$/i.test(trimmed);
}

export async function testPhotoUploaderWebApp(
  webAppUrl: string
): Promise<{ ok: boolean; folderName?: string }> {
  const trimmed = webAppUrl.trim();
  if (!isValidAppsScriptWebAppUrl(trimmed)) {
    throw new Error(
      'URL Google Apps Script tidak valid. Harus diawali https://script.google.com/...'
    );
  }

  let res: Response;
  try {
    res = await fetch(trimmed, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
    });
  } catch {
    throw new Error(
      'Tidak dapat terhubung ke Apps Script. Pastikan saat Deploy Web App: "Execute as" = Me (pemilik Drive) dan "Who has access" = Anyone (Siapa saja).'
    );
  }

  const rawText = await res.text().catch(() => '');
  let data: any = null;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      'Respon Apps Script bukan JSON. Pastikan URL berakhir "/exec" dan "Who has access" diatur ke "Anyone (Siapa saja)".'
    );
  }

  if (!res.ok || !data?.ok) {
    throw new Error(
      String(data?.error || 'Apps Script mengembalikan error saat uji koneksi.')
    );
  }

  return {
    ok: true,
    folderName: data.folderName ? String(data.folderName) : DRIVE_PHOTO_FOLDER_NAME,
  };
}

async function uploadPhotoViaAppsScript(
  webAppUrl: string,
  mimeType: string,
  base64: string,
  fileName: string
): Promise<{ fileId: string; viewUrl: string; imageUrl: string }> {
  let res: Response;
  try {
    res = await fetch(webAppUrl.trim(), {
      method: 'POST',
      redirect: 'follow',
      cache: 'no-store',
      headers: {
        // Use text/plain so the browser skips CORS preflight OPTIONS, which Google Apps Script does not support.
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        fileName,
        mimeType,
        base64,
        folderName: DRIVE_PHOTO_FOLDER_NAME,
      }),
    });
  } catch {
    throw new Error(
      'Gagal mengirim foto ke Apps Script Drive Pusat. Periksa koneksi atau pastikan akses deployment diatur ke "Anyone (Siapa saja)".'
    );
  }

  const rawText = await res.text().catch(() => '');
  let data: any = null;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(
      'Respon Apps Script Drive Pusat tidak valid. Pastikan Web App aktif dengan akses "Anyone (Siapa saja)".'
    );
  }

  if (!res.ok || !data?.ok || !data?.fileId) {
    throw new Error(
      String(data?.error || 'Apps Script Drive Pusat gagal menyimpan foto.')
    );
  }

  const fileId = String(data.fileId);
  return {
    fileId,
    viewUrl: String(data.viewUrl || `https://drive.google.com/file/d/${fileId}/view`),
    imageUrl: String(
      data.imageUrl || `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`
    ),
  };
}

export async function uploadPhotoToGoogleDrive(
  accessToken: string,
  photoDataUrlOrLink: string,
  fileName: string,
  options?: { webAppUrl?: string }
): Promise<{ fileId: string; viewUrl: string; imageUrl: string } | null> {
  const raw = (photoDataUrlOrLink || '').trim();
  if (!raw) return null;

  if (/^https?:\/\//i.test(raw)) {
    const existingId = extractDriveFileId(raw);
    if (existingId) {
      return {
        fileId: existingId,
        viewUrl: `https://drive.google.com/file/d/${existingId}/view`,
        imageUrl: `https://drive.google.com/thumbnail?id=${existingId}&sz=w800`,
      };
    }
    return { fileId: '', viewUrl: raw, imageUrl: raw };
  }

  const { mimeType, base64 } = parseDataUrlBase64(raw);
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, '_');

  if (options?.webAppUrl && isValidAppsScriptWebAppUrl(options.webAppUrl)) {
    return uploadPhotoViaAppsScript(options.webAppUrl, mimeType, base64, safeName);
  }

  let folderId: string | undefined;
  try {
    folderId = await ensureDrivePhotoFolder(accessToken);
  } catch (err) {
    if (err instanceof GoogleAuthExpiredError || err instanceof GoogleDrivePermissionError) {
      throw err;
    }
    // If folder creation/lookup hits non-auth issue, fall back to uploading directly to My Drive root
    folderId = undefined;
  }

  let uploadRes = await performDriveMultipartUpload(
    accessToken,
    safeName,
    mimeType,
    base64,
    folderId
  );
  let uploadData = await uploadRes.json().catch(() => ({}));

  // If upload with parent folder failed (e.g. manually-created "Tracking" folder not writable under drive.file scope),
  // create an app-managed "Tracking" folder (when drive.file scope is active) or fall back to My Drive root.
  if (!uploadRes.ok && folderId) {
    const firstClassified = classifyDriveError(
      uploadRes.status,
      uploadData,
      `Gagal mengunggah foto ke Google Drive (${uploadRes.status}).`
    );
    if (!(firstClassified instanceof GoogleAuthExpiredError)) {
      const canFallbackFolder =
        !(firstClassified instanceof GoogleDrivePermissionError) ||
        (await tokenHasDriveFileScope(accessToken));

      if (canFallbackFolder) {
        cachedPhotoFolderId = null;
        let retryRes: Response | null = null;
        try {
          const freshFolderId = await createDrivePhotoFolder(accessToken);
          if (freshFolderId && freshFolderId !== folderId) {
            retryRes = await performDriveMultipartUpload(
              accessToken,
              safeName,
              mimeType,
              base64,
              freshFolderId
            );
          }
        } catch {
          // Fallback to My Drive root below
        }

        if (!retryRes || !retryRes.ok) {
          retryRes = await performDriveMultipartUpload(accessToken, safeName, mimeType, base64);
        }

        if (retryRes && retryRes.ok) {
          uploadRes = retryRes;
          uploadData = await retryRes.json().catch(() => ({}));
        }
      }
    }
  }

  if (!uploadRes.ok) {
    const classified = classifyDriveError(
      uploadRes.status,
      uploadData,
      `Gagal mengunggah foto ke Google Drive (${uploadRes.status}).`
    );
    if (classified instanceof GoogleDriveStorageError) {
      const diag = await fetchDriveStorageDiagnostic(accessToken);
      if (diag) {
        throw new GoogleDriveStorageError(`${classified.message} (${diag})`);
      }
    }
    throw classified;
  }

  const fileId: string = uploadData.id;
  try {
    await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          role: 'reader',
          type: 'anyone',
        }),
      }
    );
  } catch {
    // Non-fatal if organization domain restricts public sharing
  }

  return {
    fileId,
    viewUrl: `https://drive.google.com/file/d/${fileId}/view`,
    imageUrl: `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`,
  };
}

export const JADWAL_HEADERS = [
  'Trip_Code',
  'Tanggal',
  'Nama_Driver',
  'No_Telp_Driver',
  'No_Pol',
  'Ekspedisi',
  'Gudang',
  'Tgl_Berangkat',
  'Waktu_Berangkat',
  'Koordinat_CheckOut',
  'Foto_CheckOut',
  'Tgl_Serah_Terima',
  'Waktu_Serah_Terima',
  'Koordinat_Serah_Terima',
  'Waktu_Tempuh',
  'Nama_Penerima',
  'Jabatan_Penerima',
  'Catatan',
  'Foto_Serah_Terima',
  'Urutan_Stop',
  'Kode_Dealer',
  'Nama_Dealer',
  'Alamat_Dealer',
  'No_Surat_Jalan',
  'Tgl_Surat_Jalan',
  'No_Sales_Order',
  'Tgl_Sales_Order',
  'Qty_Unit',
  'Status',
  'ETA',
];

export const SURAT_JALAN_HEADERS = [
  'No_Surat_Jalan',
  'Tgl Surat Jalan',
  'No_Sales_Order',
  'Tgl_Sales_Order',
  'Kode_Dealer',
  'Nama_Dealer',
  'Qty_Unit',
  'Status',
  'Tgl Check Out',
  'Waktu Check Out',
  'Tgl Terima',
  'Waktu Terima',
  'Lead Time',
];

export const UNIT_HEADERS = [
  'No_Surat_Jalan',
  'Kode_Motor',
  'Tipe_Motor',
  'Warna',
  'No_Mesin',
  'No_Rangka',
  'Status_Unit',
];

export const MASTER_DRIVER_HEADERS = [
  'Email_Google',
  'Nama_Driver',
  'No_Telp',
  'No_Pol',
  'Ekspedisi',
  'Gudang_Asal',
  'Role',
  'Status_Akun',
];

export const MASTER_DEALER_HEADERS = [
  'Kode_Dealer',
  'Nama_Dealer',
  'Kota',
  'Alamat_Dealer',
  'Gudang',
  'Koordinat',
  'Waktu_Tempuh_Standar',
];

export function buildTripEtaFormula(params: {
  rowNumber: number;
  departureTimeColLetter: string;
  dealerKeyColLetter: string;
  dealerSheetTitle: string;
  masterKeyColLetter: string;
  masterTravelTimeColLetter: string;
  locale?: string;
}): string {
  const sep = usesSemicolonFormulaLocale(params.locale) ? ';' : ',';
  const depRef = `${params.departureTimeColLetter}${params.rowNumber}`;
  const keyRef = `${params.dealerKeyColLetter}${params.rowNumber}`;
  const qSheet = quoteSheetName(params.dealerSheetTitle);
  const keyRange = `${qSheet}!$${params.masterKeyColLetter}:$${params.masterKeyColLetter}`;
  const timeRange = `${qSheet}!$${params.masterTravelTimeColLetter}:$${params.masterTravelTimeColLetter}`;

  const parseTimeExpr = (cellExpr: string) =>
    `IF(ISNUMBER(${cellExpr})${sep} ${cellExpr}${sep} TIMEVALUE(SUBSTITUTE(TRIM(SUBSTITUTE(UPPER(TO_TEXT(${cellExpr}))${sep} "WIB"${sep} ""))${sep} "."${sep} ":")))`;

  const matchKeyExpr = `IFERROR(MATCH(${keyRef}${sep} ${keyRange}${sep} 0)${sep} ARRAYFORMULA(MATCH(TRIM(TO_TEXT(${keyRef}))${sep} TRIM(TO_TEXT(${keyRange}))${sep} 0)))`;
  const lookupExpr = `INDEX(${timeRange}${sep} ${matchKeyExpr})`;
  const depSerial = parseTimeExpr(depRef);
  const durSerial = parseTimeExpr(lookupExpr);

  return `=IF(OR(TRIM(TO_TEXT(${depRef}))=""${sep} TRIM(TO_TEXT(${depRef}))="-")${sep} ""${sep} IFERROR(TEXT(MOD(${depSerial} + ${durSerial}${sep} 1)${sep} "hh:mm") & " WIB"${sep} ""))`;
}

function getLocalTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function extractReceiveDate(confirmation?: HandoverConfirmation): string {
  if (!confirmation) return '';
  if (confirmation.confirmedIsoDate) return confirmation.confirmedIsoDate;
  const isoMatch = confirmation.timestamp?.match(/\d{4}-\d{2}-\d{2}/);
  if (isoMatch) return isoMatch[0];
  return getLocalTodayIsoDate();
}

function buildJadwalRowsFromTrips(
  trips: DeliveryTrip[],
  locale?: string,
  dealerEtaConfig?: {
    dealerSheetTitle: string;
    masterKeyColLetter: string;
    masterTravelTimeColLetter: string;
  }
): string[][] {
  const rows: string[][] = [JADWAL_HEADERS];
  const idxDepCol = JADWAL_HEADERS.indexOf('Waktu_Berangkat');
  const idxCodeCol = JADWAL_HEADERS.indexOf('Kode_Dealer');
  const depColLetter = columnIndexToLetter(idxDepCol !== -1 ? idxDepCol : 8);
  const codeColLetter = columnIndexToLetter(idxCodeCol !== -1 ? idxCodeCol : 20);

  let rowNum = 1;
  trips.forEach((trip) => {
    const cleanWarehouse = formatCleanWarehouseName(trip.originDepo.name);
    const checkoutPhotoCell = trip.originDepo.checkoutPhotoUrl
      ? buildSheetPhotoCellValue(trip.originDepo.checkoutPhotoUrl, undefined, locale)
      : '';
    trip.stops.forEach((stop) => {
      rowNum++;
      const statusText =
        stop.status === 'completed'
          ? 'Selesai'
          : stop.status === 'arrived' || stop.status === 'in_transit'
          ? 'Dalam Perjalanan'
          : 'Menunggu';
      const receiveDate = stop.status === 'completed' ? extractReceiveDate(stop.confirmation) : '';
      const handoverPhotoCell = stop.confirmation?.photoEvidenceUrl
        ? buildSheetPhotoCellValue(stop.confirmation.photoEvidenceUrl, undefined, locale)
        : '';
      const etaCellValue = dealerEtaConfig
        ? buildTripEtaFormula({
            rowNumber: rowNum,
            departureTimeColLetter: depColLetter,
            dealerKeyColLetter: codeColLetter,
            dealerSheetTitle: dealerEtaConfig.dealerSheetTitle,
            masterKeyColLetter: dealerEtaConfig.masterKeyColLetter,
            masterTravelTimeColLetter: dealerEtaConfig.masterTravelTimeColLetter,
            locale,
          })
        : stop.eta || '';

      rows.push([
        trip.tripCode !== '-' ? trip.tripCode : '',
        trip.date,
        trip.driverName !== 'Belum ada data driver' ? trip.driverName : '',
        trip.driverPhone !== '-' ? trip.driverPhone : '',
        trip.vehiclePlate !== '-' ? trip.vehiclePlate : '',
        trip.expeditionName !== 'Menunggu sinkronisasi Google Sheet' ? trip.expeditionName : '',
        cleanWarehouse,
        trip.originDepo.departureDate || '',
        trip.originDepo.departureTime !== '-' ? trip.originDepo.departureTime : '',
        trip.originDepo.checkoutLocation
          ? `${trip.originDepo.checkoutLocation.latitude}, ${trip.originDepo.checkoutLocation.longitude}`
          : '',
        checkoutPhotoCell,
        receiveDate,
        stop.confirmation?.confirmedTime || stop.actionTime || '',
        stop.confirmation?.gpsTag
          ? `${stop.confirmation.gpsTag.latitude}, ${stop.confirmation.gpsTag.longitude}`
          : '',
        stop.travelDurationFromDepo || '',
        stop.confirmation?.recipientName || '',
        stop.confirmation?.recipientRole || '',
        stop.confirmation?.notes || '',
        handoverPhotoCell,
        String(stop.orderIndex),
        stop.dealerCode,
        stop.dealerName,
        stop.dealerAddress,
        stop.suratJalanNo,
        stop.suratJalanDate,
        stop.salesOrderNo,
        stop.salesOrderDate,
        String(stop.qtyUnit),
        statusText,
        etaCellValue,
      ]);
    });
  });
  return rows;
}

function buildMasterDealerRowsFromTrips(trips: DeliveryTrip[]): string[][] {
  const rows: string[][] = [MASTER_DEALER_HEADERS];
  const seen = new Set<string>();
  trips.forEach((trip) => {
    const cleanWh = formatCleanWarehouseName(trip.originDepo.name);
    trip.stops.forEach((stop) => {
      const key = (stop.dealerCode || stop.dealerName || '').trim().toLowerCase();
      if (!key || key === '-' || seen.has(key)) return;
      seen.add(key);
      const hasValidCoords =
        stop.coordinates &&
        (Math.abs(stop.coordinates[0] - trip.originDepo.coordinates[0]) > 0.0001 ||
          Math.abs(stop.coordinates[1] - trip.originDepo.coordinates[1]) > 0.0001);
      rows.push([
        stop.dealerCode !== '-' ? stop.dealerCode : '',
        stop.dealerName !== '-' ? stop.dealerName : '',
        stop.dealerCity || '',
        stop.dealerAddress !== '-' ? stop.dealerAddress : '',
        cleanWh,
        hasValidCoords ? `${stop.coordinates[0]}, ${stop.coordinates[1]}` : '',
        stop.standardTravelDuration || stop.travelDurationFromDepo || '',
      ]);
    });
  });
  return rows;
}

function buildSuratJalanRowsFromTrips(trips: DeliveryTrip[]): string[][] {
  const rows: string[][] = [SURAT_JALAN_HEADERS];
  trips.forEach((trip) => {
    trip.stops.forEach((stop) => {
      const statusText =
        stop.status === 'completed'
          ? 'Selesai'
          : stop.status === 'arrived' || stop.status === 'in_transit'
          ? 'Dalam Perjalanan'
          : 'Menunggu';
      const receiveDate = stop.status === 'completed' ? extractReceiveDate(stop.confirmation) : '';
      const receiveTime =
        stop.status === 'completed'
          ? stop.confirmation?.confirmedTime || stop.actionTime || ''
          : '';
      const leadTime =
        stop.status === 'completed'
          ? computeLeadTimeFromCheckout(
              trip.originDepo.departureDate,
              trip.originDepo.departureTime,
              receiveDate,
              receiveTime,
              stop.travelDurationFromDepo
            )
          : '';

      rows.push([
        stop.suratJalanNo !== '-' ? stop.suratJalanNo : '',
        stop.suratJalanDate !== '-' ? stop.suratJalanDate : '',
        stop.salesOrderNo !== '-' ? stop.salesOrderNo : '',
        stop.salesOrderDate !== '-' ? stop.salesOrderDate : '',
        stop.dealerCode,
        stop.dealerName,
        String(stop.qtyUnit),
        statusText,
        trip.originDepo.departureDate || '',
        trip.originDepo.departureTime !== '-' ? trip.originDepo.departureTime : '',
        receiveDate,
        receiveTime,
        leadTime,
      ]);
    });
  });
  return rows;
}

function buildUnitRowsFromTrips(trips: DeliveryTrip[]): string[][] {
  const rows: string[][] = [UNIT_HEADERS];
  trips.forEach((trip) => {
    trip.stops.forEach((stop) => {
      stop.units.forEach((u) => {
        rows.push([
          stop.suratJalanNo,
          u.motorCode,
          u.description,
          u.color,
          u.engineNumber,
          u.frameNumber,
          u.status === 'received' ? 'Diterima' : u.status === 'inspected' ? 'Diperiksa' : 'Dimuat',
        ]);
      });
    });
  });
  return rows;
}

function normalizeTripsList(
  source: DeliveryTrip[] | Record<WarehouseId, DeliveryTrip>
): DeliveryTrip[] {
  if (Array.isArray(source)) {
    return source;
  }
  return [source.karawang, source.cirebon, source.baros];
}

export async function createLogisticsTemplateSpreadsheet(
  accessToken: string,
  tripsSource: DeliveryTrip[] | Record<WarehouseId, DeliveryTrip>,
  title = 'DAMTrack_Logistik_Motor_Honda',
  ownerEmail?: string | null,
  ownerName?: string | null
): Promise<SheetConnectionConfig> {
  const createRes = await googleFetch(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title },
        sheets: [
          { properties: { title: 'Trip' } },
          { properties: { title: 'Surat_Jalan' } },
          { properties: { title: 'Daftar_Unit' } },
          { properties: { title: 'Master_Dealer' } },
          { properties: { title: 'Master_Driver' } },
        ],
      }),
    }
  );

  const spreadsheetId: string = createRes.spreadsheetId;
  const webViewLink: string | undefined = createRes.spreadsheetUrl;
  const locale: string | undefined = createRes.properties?.locale;
  const allTrips = normalizeTripsList(tripsSource);

  const driverRows: string[][] = [MASTER_DRIVER_HEADERS];
  if (ownerEmail) {
    driverRows.push([
      ownerEmail,
      ownerName || 'Admin Dispatcher',
      '-',
      '-',
      '-',
      '-',
      'admin',
      'Aktif',
    ]);
  }

  const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values:batchUpdate`;

  await googleFetch(batchUrl, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: [
        {
          range: `${quoteSheetName('Trip')}!A1`,
          values: buildJadwalRowsFromTrips(allTrips, locale, {
            dealerSheetTitle: 'Master_Dealer',
            masterKeyColLetter: 'A',
            masterTravelTimeColLetter: 'G',
          }),
        },
        {
          range: `${quoteSheetName('Surat_Jalan')}!A1`,
          values: buildSuratJalanRowsFromTrips(allTrips),
        },
        {
          range: `${quoteSheetName('Daftar_Unit')}!A1`,
          values: buildUnitRowsFromTrips(allTrips),
        },
        {
          range: `${quoteSheetName('Master_Dealer')}!A1`,
          values: buildMasterDealerRowsFromTrips(allTrips),
        },
        {
          range: `${quoteSheetName('Master_Driver')}!A1`,
          values: driverRows,
        },
      ],
    }),
  });

  return {
    spreadsheetId,
    spreadsheetTitle: createRes.properties?.title || title,
    webViewLink,
    jadwalSheet: 'Trip',
    suratJalanSheet: 'Surat_Jalan',
    unitSheet: 'Daftar_Unit',
    logSheet: '',
    driverSheet: 'Master_Driver',
    dealerSheet: 'Master_Dealer',
    lastSyncedAt: new Date().toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB',
  };
}

export async function addDaftarUnitTabToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  tripsSource?: DeliveryTrip[] | Record<WarehouseId, DeliveryTrip>
): Promise<{ tabTitle: string; unitCount: number }> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const existingUnit = meta.sheets.find((s) =>
    ['daftar_unit', 'detail_unit', 'unit_motor', 'data_unit', 'rincian_unit'].some((k) =>
      s.title.toLowerCase().includes(k)
    )
  );
  const targetTitle = existingUnit ? existingUnit.title : 'Daftar_Unit';

  if (!existingUnit) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: { title: targetTitle },
              },
            },
          ],
        }),
      }
    );
  }

  const existingValues = existingUnit
    ? await readSheetValues(accessToken, spreadsheetId, targetTitle).catch(() => [] as string[][])
    : [];

  let writtenCount = 0;
  if (!existingUnit || existingValues.length === 0) {
    const unitRows = tripsSource
      ? buildUnitRowsFromTrips(normalizeTripsList(tripsSource))
      : [UNIT_HEADERS];
    writtenCount = Math.max(0, unitRows.length - 1);
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            {
              range: `${quoteSheetName(targetTitle)}!A1`,
              values: unitRows,
            },
          ],
        }),
      }
    );
  }

  return { tabTitle: targetTitle, unitCount: writtenCount };
}

export async function addMasterDriverTabToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  ownerEmail?: string | null,
  ownerName?: string | null
): Promise<void> {
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: { title: 'Master_Driver' },
            },
          },
        ],
      }),
    }
  );

  const driverRows: string[][] = [MASTER_DRIVER_HEADERS];
  if (ownerEmail) {
    driverRows.push([
      ownerEmail,
      ownerName || 'Admin Dispatcher',
      '-',
      '-',
      '-',
      '-',
      'admin',
      'Aktif',
    ]);
  }

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          {
            range: `${quoteSheetName('Master_Driver')}!A1`,
            values: driverRows,
          },
        ],
      }),
    }
  );
}

export async function addMasterDealerTabToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  tripsSource?: DeliveryTrip[] | Record<WarehouseId, DeliveryTrip>,
  tripSheetTitle?: string
): Promise<{
  tabTitle: string;
  dealerCount: number;
  etaAppliedRows: number;
}> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const existingMasterDealer = meta.sheets.find((s) =>
    ['master_dealer', 'master dealer', 'daftar_dealer'].some((k) =>
      s.title.toLowerCase().includes(k)
    )
  );
  const targetTitle = existingMasterDealer ? existingMasterDealer.title : 'Master_Dealer';

  if (!existingMasterDealer) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: { title: targetTitle },
              },
            },
          ],
        }),
      }
    );
  }

  const dealerRowsMap = new Map<string, string[]>();
  if (tripSheetTitle) {
    const tripRows = await readSheetValues(accessToken, spreadsheetId, tripSheetTitle).catch(
      () => [] as string[][]
    );
    if (tripRows.length > 1) {
      const h = tripRows[0].map(normalizeHeader);
      const col = (...c: string[]) => findColIndex(h, ...c);
      const iCode = col('kode_dealer', 'dealer_code');
      const iName = col('nama_dealer', 'dealer_name', 'dealer');
      const iCity = col('kota_dealer', 'kota', 'kabupaten', 'city');
      const iAddr = col('alamat_dealer', 'alamat', 'address');
      const iGudang = col('gudang', 'depo_asal', 'depo', 'warehouse');
      const iKoor = col('koordinat', 'koordinat_dealer', 'koordinat_tujuan', 'lokasi', 'gps');
      const iLat = h.findIndex((x) => x === 'lat' || x === 'latitude' || x === 'lat_dealer');
      const iLng = h.findIndex((x) => x === 'lng' || x === 'lon' || x === 'longitude' || x === 'lng_dealer');

      tripRows.slice(1).forEach((r) => {
        const dCode = iCode !== -1 ? (r[iCode] || '').trim() : '';
        const dName = iName !== -1 ? (r[iName] || '').trim() : '';
        const key = (dCode || dName).toLowerCase();
        if (!key || key === '-' || dealerRowsMap.has(key)) return;
        const coordStr =
          (iKoor !== -1 ? (r[iKoor] || '').trim() : '') ||
          (iLat !== -1 && iLng !== -1 && r[iLat]?.trim() && r[iLng]?.trim()
            ? `${r[iLat].trim()}, ${r[iLng].trim()}`
            : '');
        dealerRowsMap.set(key, [
          dCode,
          dName,
          iCity !== -1 ? (r[iCity] || '').trim() : '',
          iAddr !== -1 ? (r[iAddr] || '').trim() : '',
          formatCleanWarehouseName(iGudang !== -1 ? (r[iGudang] || '').trim() : ''),
          coordStr,
          '',
        ]);
      });
    }
  }

  if (tripsSource) {
    const fallbackRows = buildMasterDealerRowsFromTrips(normalizeTripsList(tripsSource)).slice(1);
    fallbackRows.forEach((row) => {
      const key = (row[0] || row[1] || '').trim().toLowerCase();
      if (key && !dealerRowsMap.has(key)) {
        dealerRowsMap.set(key, row);
      }
    });
  }

  const existingMasterValues = existingMasterDealer
    ? await readSheetValues(accessToken, spreadsheetId, targetTitle).catch(() => [] as string[][])
    : [];

  let writtenCount = 0;
  if (!existingMasterDealer || existingMasterValues.length === 0) {
    const finalDealerRows = [MASTER_DEALER_HEADERS, ...Array.from(dealerRowsMap.values())];
    writtenCount = finalDealerRows.length - 1;
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            {
              range: `${quoteSheetName(targetTitle)}!A1`,
              values: finalDealerRows,
            },
          ],
        }),
      }
    );
  }

  let etaAppliedRows = 0;
  if (tripSheetTitle) {
    const etaRes = await applyEtaFormulasToTripSheet(accessToken, {
      spreadsheetId,
      spreadsheetTitle: meta.title,
      jadwalSheet: tripSheetTitle,
      unitSheet: '',
      logSheet: '',
      dealerSheet: targetTitle,
    });
    etaAppliedRows = etaRes.updatedRows;
  }

  return { tabTitle: targetTitle, dealerCount: writtenCount, etaAppliedRows };
}

export async function applyEtaFormulasToTripSheet(
  accessToken: string,
  config: SheetConnectionConfig
): Promise<{ updatedRows: number; etaColumnLetter: string }> {
  if (!config.spreadsheetId || !config.jadwalSheet) {
    return { updatedRows: 0, etaColumnLetter: '' };
  }

  const meta = await getSpreadsheetMetadata(accessToken, config.spreadsheetId);
  const resolvedDealerTitle =
    config.dealerSheet ||
    meta.sheets.find(
      (s) =>
        s.title !== config.jadwalSheet &&
        s.title !== config.suratJalanSheet &&
        ['master_dealer', 'master dealer', 'daftar_dealer'].some((k) =>
          s.title.toLowerCase().includes(k)
        )
    )?.title;

  if (!resolvedDealerTitle) {
    throw new Error('Tab Master_Dealer belum ditemukan di Spreadsheet.');
  }

  const [tripRows, dealerRows] = await Promise.all([
    readSheetValues(accessToken, config.spreadsheetId, config.jadwalSheet),
    readSheetValues(accessToken, config.spreadsheetId, resolvedDealerTitle),
  ]);

  if (tripRows.length < 1 || dealerRows.length < 1) {
    return { updatedRows: 0, etaColumnLetter: '' };
  }

  const dHeaders = dealerRows[0].map(normalizeHeader);
  const dCol = (...c: string[]) => findColIndex(dHeaders, ...c);
  const dIdxCode = dCol('kode_dealer', 'dealer_code', 'kode');
  const dIdxName = dCol('nama_dealer', 'dealer_name', 'dealer', 'nama');
  const dIdxTravel = dCol(
    'waktu_tempuh_standar',
    'waktu_tempuh',
    'standar_waktu_tempuh',
    'durasi_standar',
    'lead_time_standar',
    'travel_time'
  );

  if (dIdxTravel === -1 || (dIdxCode === -1 && dIdxName === -1)) {
    throw new Error(
      `Format tab "${resolvedDealerTitle}" harus memiliki kolom Kode_Dealer (atau Nama_Dealer) dan Waktu_Tempuh_Standar.`
    );
  }

  const tHeaderRow = [...tripRows[0]];
  const tHeaders = tHeaderRow.map(normalizeHeader);
  const tCol = (...c: string[]) => findColIndex(tHeaders, ...c);

  const tIdxDep = tCol(
    'waktu_berangkat',
    'jam_berangkat',
    'waktu_check_out',
    'waktu_checkout',
    'jam_check_out',
    'departure'
  );
  const tIdxCode = tCol('kode_dealer', 'dealer_code');
  const tIdxName = tCol('nama_dealer', 'dealer_name', 'dealer');

  if (tIdxDep === -1) {
    throw new Error(`Tab "${config.jadwalSheet}" belum memiliki kolom Waktu_Berangkat.`);
  }

  const useCodeKey = dIdxCode !== -1 && tIdxCode !== -1;
  const tripKeyColLetter = columnIndexToLetter(useCodeKey ? tIdxCode : tIdxName);
  const masterKeyColLetter = columnIndexToLetter(useCodeKey ? dIdxCode : dIdxName);
  const masterTravelColLetter = columnIndexToLetter(dIdxTravel);
  if ((useCodeKey ? tIdxCode : tIdxName) === -1) {
    throw new Error(`Tab "${config.jadwalSheet}" belum memiliki kolom Kode_Dealer atau Nama_Dealer.`);
  }

  let tIdxEta = findEtaColIndex(tHeaders);
  const headerUpdates: { range: string; values: string[][] }[] = [];
  if (tIdxEta === -1) {
    tIdxEta = tHeaderRow.length;
    tHeaderRow.push('ETA');
    const tripTabInfo = meta.sheets.find((s) => s.title === config.jadwalSheet);
    if (tripTabInfo && tHeaderRow.length > (tripTabInfo.columnCount ?? tripRows[0].length)) {
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          config.spreadsheetId
        )}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: [
              {
                appendDimension: {
                  sheetId: tripTabInfo.sheetId,
                  dimension: 'COLUMNS',
                  length: tHeaderRow.length - (tripTabInfo.columnCount ?? tripRows[0].length),
                },
              },
            ],
          }),
        }
      );
    }
    headerUpdates.push({
      range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(tIdxEta)}1`,
      values: [['ETA']],
    });
  }

  const etaColLetter = columnIndexToLetter(tIdxEta);
  const depColLetter = columnIndexToLetter(tIdxDep);
  const dataUpdates: { range: string; values: string[][] }[] = [...headerUpdates];

  let updatedRows = 0;
  tripRows.forEach((r, i) => {
    if (i === 0) return;
    const hasRowKey = (r[useCodeKey ? tIdxCode : tIdxName] || '').trim() !== '';
    if (!hasRowKey) return;
    const formula = buildTripEtaFormula({
      rowNumber: i + 1,
      departureTimeColLetter: depColLetter,
      dealerKeyColLetter: tripKeyColLetter,
      dealerSheetTitle: resolvedDealerTitle,
      masterKeyColLetter,
      masterTravelTimeColLetter: masterTravelColLetter,
      locale: meta.locale,
    });
    dataUpdates.push({
      range: `${quoteSheetName(config.jadwalSheet)}!${etaColLetter}${i + 1}`,
      values: [[formula]],
    });
    updatedRows++;
  });

  if (dataUpdates.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        config.spreadsheetId
      )}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: dataUpdates,
        }),
      }
    );
  }

  return { updatedRows, etaColumnLetter: etaColLetter };
}

export async function exportTripsToSheet(
  accessToken: string,
  config: SheetConnectionConfig,
  tripsSource: DeliveryTrip[] | Record<WarehouseId, DeliveryTrip>
): Promise<void> {
  const allTrips = normalizeTripsList(tripsSource);
  const meta = await getSpreadsheetMetadata(accessToken, config.spreadsheetId).catch(() => undefined);

  let dealerEtaConfig:
    | {
        dealerSheetTitle: string;
        masterKeyColLetter: string;
        masterTravelTimeColLetter: string;
      }
    | undefined;

  if (config.dealerSheet) {
    const dealerRows = await readSheetValues(
      accessToken,
      config.spreadsheetId,
      config.dealerSheet
    ).catch(() => [] as string[][]);
    if (dealerRows.length > 0) {
      const dh = dealerRows[0].map(normalizeHeader);
      const dCode = findColIndex(dh, 'kode_dealer', 'dealer_code', 'kode');
      const dTravel = findColIndex(
        dh,
        'waktu_tempuh_standar',
        'waktu_tempuh',
        'standar_waktu_tempuh',
        'durasi_standar',
        'lead_time_standar',
        'travel_time'
      );
      if (dCode !== -1 && dTravel !== -1) {
        dealerEtaConfig = {
          dealerSheetTitle: config.dealerSheet,
          masterKeyColLetter: columnIndexToLetter(dCode),
          masterTravelTimeColLetter: columnIndexToLetter(dTravel),
        };
      }
    }
  }

  const dataPayload: { range: string; values: string[][] }[] = [
    {
      range: `${quoteSheetName(config.jadwalSheet)}!A1`,
      values: buildJadwalRowsFromTrips(allTrips, meta?.locale, dealerEtaConfig),
    },
  ];

  if (config.suratJalanSheet) {
    dataPayload.push({
      range: `${quoteSheetName(config.suratJalanSheet)}!A1`,
      values: buildSuratJalanRowsFromTrips(allTrips),
    });
  }

  if (config.unitSheet) {
    dataPayload.push({
      range: `${quoteSheetName(config.unitSheet)}!A1`,
      values: buildUnitRowsFromTrips(allTrips),
    });
  }

  // Clear existing sheets first so stale rows don't linger
  const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    config.spreadsheetId
  )}/values/${encodeURIComponent(quoteSheetName(config.jadwalSheet))}:clear`;
  await googleFetch(clearUrl, accessToken, { method: 'POST', body: '{}' });

  if (config.suratJalanSheet) {
    const clearSJUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      config.spreadsheetId
    )}/values/${encodeURIComponent(quoteSheetName(config.suratJalanSheet))}:clear`;
    await googleFetch(clearSJUrl, accessToken, { method: 'POST', body: '{}' });
  }

  if (config.unitSheet) {
    const clearUnitUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      config.spreadsheetId
    )}/values/${encodeURIComponent(quoteSheetName(config.unitSheet))}:clear`;
    await googleFetch(clearUnitUrl, accessToken, { method: 'POST', body: '{}' });
  }

  const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    config.spreadsheetId
  )}/values:batchUpdate`;
  await googleFetch(batchUrl, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: dataPayload,
    }),
  });
}

export const UNIT_TAB_KEYWORDS = [
  'daftar_unit',
  'daftar unit',
  'detail_unit',
  'detail unit',
  'unit_motor',
  'unit motor',
  'data_unit',
  'data unit',
  'rincian_unit',
  'rincian unit',
  'unit',
  'motor',
  'mesin',
  'rangka',
];

export function findUnitTabTitle(titles: string[], excludeTitles: string[] = []): string {
  const excluded = new Set(excludeTitles.filter(Boolean).map((t) => t.toLowerCase()));
  const candidates = titles.filter((t) => !excluded.has(t.toLowerCase()));
  for (const kw of UNIT_TAB_KEYWORDS) {
    const match = candidates.find((t) => t.toLowerCase().includes(kw));
    if (match) return match;
  }
  return '';
}

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function findColIndex(headers: string[], ...candidates: string[]): number {
  for (const c of candidates) {
    const idx = headers.findIndex((h) => h === c);
    if (idx !== -1) return idx;
  }
  for (const c of candidates) {
    if (c.length < 4) continue;
    const idx = headers.findIndex((h) => h.includes(c));
    if (idx !== -1) return idx;
  }
  return -1;
}

function findEtaColIndex(headers: string[]): number {
  const exact = findColIndex(
    headers,
    'eta',
    'eta_tiba',
    'eta_wib',
    'jam_eta',
    'estimasi',
    'estimasi_tiba'
  );
  if (exact !== -1) return exact;
  return headers.findIndex(
    (h) => h === 'eta' || h.startsWith('eta_') || h.endsWith('_eta') || h.includes('estimasi')
  );
}

function mapStatusFromSheet(val: string): DeliveryStatus {
  const lower = (val || '').trim().toLowerCase();
  if (lower.includes('selesai') || lower === 'completed' || lower === 'done') {
    return 'completed';
  }
  if (
    lower.includes('perjalanan') ||
    lower.includes('intransit') ||
    lower.includes('transit') ||
    lower === 'arrived' ||
    lower === 'in_transit'
  ) {
    return 'in_transit';
  }
  return 'pending';
}

export interface DetectedDriverPlate {
  plate: string;
  driverName?: string;
  driverEmail?: string;
}

export function extractVehiclePlatesFromRows(
  jadwalRows: string[][]
): DetectedDriverPlate[] {
  if (!jadwalRows || jadwalRows.length < 2) return [];
  const headers = jadwalRows[0].map(normalizeHeader);
  const col = (...candidates: string[]) => findColIndex(headers, ...candidates);
  const idxPlate = col('no_pol', 'plat', 'plate');
  const idxDriver = col('nama_driver', 'driver');
  const idxEmail = col('email_driver', 'email');

  if (idxPlate === -1) return [];

  const map = new Map<string, DetectedDriverPlate>();
  jadwalRows.slice(1).forEach((row) => {
    const plate = (row[idxPlate] || '').trim();
    if (!plate) return;
    const key = plate.toUpperCase();
    if (!map.has(key)) {
      map.set(key, {
        plate,
        driverName: idxDriver !== -1 ? row[idxDriver]?.trim() : undefined,
        driverEmail: idxEmail !== -1 ? row[idxEmail]?.trim() : undefined,
      });
    }
  });
  return Array.from(map.values());
}

export function findDriverMappingByEmail(
  driverRows: string[][],
  userEmail: string
): { matched: DriverMappingRecord | null; hasAnyMappings: boolean } {
  if (!driverRows || driverRows.length < 2) {
    return { matched: null, hasAnyMappings: false };
  }

  const headers = driverRows[0].map(normalizeHeader);
  const col = (...candidates: string[]) => findColIndex(headers, ...candidates);

  const idxEmail = col('email_google', 'email_driver', 'email');
  const idxName = col('nama_driver', 'nama', 'driver');
  const idxPhone = col('no_telp', 'telp', 'hp', 'telepon');
  const idxPlate = col('no_pol', 'plat', 'plate', 'nopol');
  const idxExp = col('ekspedisi', 'expedition');
  const idxGudang = col('gudang_asal', 'gudang', 'depo');
  const idxRole = col('role', 'peran', 'akses');
  const idxStatus = col('status_akun', 'status');

  if (idxEmail === -1) {
    throw new Error(
      'Format tab Master_Driver tidak dikenali. Pastikan ada kolom Email_Google.'
    );
  }

  const cleanTargetEmail = userEmail.trim().toLowerCase();
  let hasAnyMappings = false;
  let matched: DriverMappingRecord | null = null;

  for (const row of driverRows.slice(1)) {
    const emailVal = (row[idxEmail] || '').trim();
    if (!emailVal) continue;
    hasAnyMappings = true;

    if (emailVal.toLowerCase() === cleanTargetEmail) {
      const statusRaw = idxStatus !== -1 ? (row[idxStatus] || '').trim().toLowerCase() : 'aktif';
      const isInactive =
        statusRaw.includes('nonaktif') ||
        statusRaw === 'inactive' ||
        statusRaw === 'disabled';

      if (isInactive) {
        throw new Error(
          `Akun Google (${userEmail}) berstatus Nonaktif pada tab Master_Driver. Hubungi Admin/Dispatcher.`
        );
      }

      const roleRaw = idxRole !== -1 ? (row[idxRole] || '').trim().toLowerCase() : 'driver';
      matched = {
        email: emailVal,
        driverName: (idxName !== -1 ? row[idxName]?.trim() : '') || userEmail,
        driverPhone: (idxPhone !== -1 ? row[idxPhone]?.trim() : '') || '-',
        vehiclePlate: (idxPlate !== -1 ? row[idxPlate]?.trim() : '') || '',
        expeditionName: (idxExp !== -1 ? row[idxExp]?.trim() : '') || '-',
        warehouseName:
          formatCleanWarehouseName(idxGudang !== -1 ? row[idxGudang]?.trim() : '') || '',
        role: roleRaw.includes('admin') || roleRaw.includes('dispatch') ? 'admin' : 'driver',
        status: 'aktif',
      };
      break;
    }
  }

  return { matched, hasAnyMappings };
}

export function parseAllDriverMappings(
  driverRows: string[][]
): DriverMappingRecord[] {
  if (!driverRows || driverRows.length < 2) return [];
  const headers = driverRows[0].map(normalizeHeader);
  const col = (...candidates: string[]) => findColIndex(headers, ...candidates);
  const idxEmail = col('email_google', 'email_driver', 'email');
  const idxName = col('nama_driver', 'nama', 'driver');
  const idxPhone = col('no_telp', 'telp', 'hp', 'telepon');
  const idxPlate = col('no_pol', 'plat', 'plate', 'nopol');
  const idxExp = col('ekspedisi', 'expedition');
  const idxGudang = col('gudang_asal', 'gudang', 'depo');
  const idxRole = col('role', 'peran', 'akses');
  const idxStatus = col('status_akun', 'status');

  const records: DriverMappingRecord[] = [];
  for (const row of driverRows.slice(1)) {
    const emailVal = idxEmail !== -1 ? (row[idxEmail] || '').trim() : '';
    const nameVal = idxName !== -1 ? (row[idxName] || '').trim() : '';
    const plateVal = idxPlate !== -1 ? (row[idxPlate] || '').trim() : '';
    if (!emailVal && !nameVal && !plateVal) continue;
    const statusRaw = idxStatus !== -1 ? (row[idxStatus] || '').trim().toLowerCase() : 'aktif';
    const isInactive =
      statusRaw.includes('nonaktif') || statusRaw === 'inactive' || statusRaw === 'disabled';
    if (isInactive) continue;

    const roleRaw = idxRole !== -1 ? (row[idxRole] || '').trim().toLowerCase() : 'driver';
    records.push({
      email: emailVal,
      driverName: nameVal || emailVal || '-',
      driverPhone: (idxPhone !== -1 ? row[idxPhone]?.trim() : '') || '-',
      vehiclePlate: plateVal,
      expeditionName: (idxExp !== -1 ? row[idxExp]?.trim() : '') || '-',
      warehouseName:
        formatCleanWarehouseName(idxGudang !== -1 ? row[idxGudang]?.trim() : '') || '',
      role: roleRaw.includes('admin') || roleRaw.includes('dispatch') ? 'admin' : 'driver',
      status: 'aktif',
    });
  }
  return records;
}

function parseCoordinatePair(raw?: string): [number, number] | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/[,;\s]+/).filter(Boolean);
  if (parts.length < 2) return null;
  const lat = parseFloat(parts[0]);
  const lng = parseFloat(parts[1]);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  return [lat, lng];
}

interface SuratJalanRowMeta {
  tglSuratJalan?: string;
  noSalesOrder?: string;
  tglSalesOrder?: string;
  qtyUnit?: number;
  status?: DeliveryStatus;
  tglCheckOut?: string;
  waktuCheckOut?: string;
  tglTerima?: string;
  waktuTerima?: string;
  leadTime?: string;
}

export function parseMasterDealerRows(dealerRows?: string[][]): {
  byCode: Map<string, MasterDealerRecord>;
  byName: Map<string, MasterDealerRecord>;
  records: MasterDealerRecord[];
} {
  const byCode = new Map<string, MasterDealerRecord>();
  const byName = new Map<string, MasterDealerRecord>();
  const records: MasterDealerRecord[] = [];
  if (!dealerRows || dealerRows.length < 2) {
    return { byCode, byName, records };
  }

  const headers = dealerRows[0].map(normalizeHeader);
  const col = (...candidates: string[]) => findColIndex(headers, ...candidates);

  const idxCode = col('kode_dealer', 'dealer_code', 'kode');
  const idxName = col('nama_dealer', 'dealer_name', 'dealer', 'nama');
  const idxCity = col('kota', 'kota_dealer', 'kabupaten', 'city');
  const idxAddress = col('alamat_dealer', 'alamat', 'address');
  const idxGudang = col('gudang', 'gudang_asal', 'depo');
  const idxKoordinat = col(
    'koordinat',
    'koordinat_dealer',
    'lokasi',
    'gps',
    'coordinate',
    'coordinates'
  );
  const idxLat = headers.findIndex((h) => h === 'lat' || h === 'latitude');
  const idxLng = headers.findIndex((h) => h === 'lng' || h === 'lon' || h === 'longitude');
  const idxTravelTime = col(
    'waktu_tempuh_standar',
    'waktu_tempuh',
    'standar_waktu_tempuh',
    'durasi_standar',
    'lead_time_standar',
    'travel_time'
  );

  dealerRows.slice(1).forEach((row) => {
    const dealerCode = idxCode !== -1 ? (row[idxCode] || '').trim() : '';
    const dealerName = idxName !== -1 ? (row[idxName] || '').trim() : '';
    if (!dealerCode && !dealerName) return;

    const coordFromSingle = idxKoordinat !== -1 ? parseCoordinatePair(row[idxKoordinat]) : null;
    const lat = idxLat !== -1 ? parseFloat(row[idxLat] || '') : NaN;
    const lng = idxLng !== -1 ? parseFloat(row[idxLng] || '') : NaN;
    const coordinates: [number, number] | null = coordFromSingle
      ? coordFromSingle
      : !Number.isNaN(lat) && !Number.isNaN(lng)
      ? [lat, lng]
      : null;

    const rawTravel = idxTravelTime !== -1 ? (row[idxTravelTime] || '').trim() : '';
    const standardTravelTime = rawTravel
      ? formatDurationHHMM(rawTravel.replace(/\s*WIB$/i, '').trim())
      : '';

    const rec: MasterDealerRecord = {
      dealerCode,
      dealerName,
      city: idxCity !== -1 ? (row[idxCity] || '').trim() : '',
      address: idxAddress !== -1 ? (row[idxAddress] || '').trim() : '',
      warehouseName: formatCleanWarehouseName(idxGudang !== -1 ? (row[idxGudang] || '').trim() : ''),
      coordinates,
      standardTravelTime,
    };

    records.push(rec);
    if (dealerCode && dealerCode !== '-') {
      byCode.set(dealerCode.toLowerCase(), rec);
    }
    if (dealerName && dealerName !== '-') {
      byName.set(dealerName.toLowerCase(), rec);
    }
  });

  return { byCode, byName, records };
}

export function parseSheetsToTrips(
  jadwalRows: string[][],
  unitRows: string[][],
  previousTrips?: DeliveryTrip[] | Record<WarehouseId, DeliveryTrip>,
  options?: {
    vehiclePlateFilter?: string;
    driverMapping?: DriverMappingRecord | null;
    allDriverMappings?: DriverMappingRecord[];
    userEmailFilter?: string;
    suratJalanRows?: string[][];
    dealerRows?: string[][];
  }
): {
  truckTrips: DeliveryTrip[];
  importedCount: number;
  primaryTripId: string;
} {
  if (!jadwalRows || jadwalRows.length < 2) {
    throw new Error('Tab jadwal tidak memiliki baris data (minimal header + 1 baris data).');
  }

  const headers = jadwalRows[0].map(normalizeHeader);
  const col = (...candidates: string[]) => findColIndex(headers, ...candidates);
  const exactOrPrefixCol = (...candidates: string[]) => {
    for (const c of candidates) {
      const idx = headers.findIndex((h) => h === c);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxTripCode = col('trip_code', 'kode_trip');
  const idxDate = col('tanggal', 'date', 'tgl_trip');
  const idxDriver = col('nama_driver', 'driver');
  const idxEmailDriver = col('email_driver', 'email_google', 'email');
  const idxPhone = col('no_telp_driver', 'telp', 'telepon', 'hp');
  const idxPlate = col('no_pol', 'plat', 'plate');
  const idxExp = col('ekspedisi', 'expedition');
  const idxGudang = col('gudang', 'depo_asal', 'depo', 'warehouse');
  const idxDepartureDate = col(
    'tgl_berangkat',
    'tanggal_berangkat',
    'tgl_check_out',
    'tgl_checkout',
    'tanggal_check_out',
    'tanggal_checkout',
    'departure_date'
  );
  const idxDeparture = col(
    'waktu_berangkat',
    'jam_berangkat',
    'waktu_check_out',
    'waktu_checkout',
    'jam_check_out',
    'jam_checkout',
    'departure'
  );
  const idxKoordinatCheckout = col(
    'koordinat_check_out',
    'koordinat_checkout',
    'lokasi_checkout',
    'gps_checkout',
    'koordinat_berangkat'
  );
  const idxLatCheckout = col('lat_checkout', 'latitude_checkout', 'lat_berangkat');
  const idxLngCheckout = col('lng_checkout', 'longitude_checkout', 'lng_berangkat');
  const idxPhotoCheckout = col(
    'foto_check_out',
    'foto_checkout',
    'photo_checkout',
    'bukti_check_out',
    'bukti_checkout'
  );
  const idxOrder = col('urutan_stop', 'urutan', 'order', 'stop');
  const idxDealerCode = col('kode_dealer', 'dealer_code');
  const idxDealerName = col('nama_dealer', 'dealer_name', 'dealer');
  const idxCity = col('kota_dealer', 'kota', 'kabupaten', 'city');
  const idxAddress = col('alamat_dealer', 'alamat', 'address');
  const idxSJ = col('no_surat_jalan', 'surat_jalan', 'no_sj', 'no_do', 'do');
  const idxSJDate = col('tgl_surat_jalan', 'tanggal_surat_jalan', 'tgl_sj');
  const idxSO = col('no_sales_order', 'sales_order', 'no_so');
  const idxSODate = col('tgl_sales_order', 'tgl_so');
  const idxQty = col('qty_unit', 'jumlah_unit', 'qty', 'unit');
  const idxStatus = col('status');
  const idxReceiveDate = col(
    'tgl_serah_terima',
    'tanggal_serah_terima',
    'tgl_konfirmasi',
    'tanggal_konfirmasi',
    'tgl_terima',
    'tanggal_terima'
  );
  const idxActionTime = col(
    'waktu_serah_terima',
    'waktu_terima',
    'waktu_konfirmasi',
    'jam_serah_terima',
    'jam_terima',
    'jam'
  );
  const idxHandoverCoord = col(
    'koordinat_serah_terima',
    'koordinat_terima',
    'gps_serah_terima',
    'lokasi_serah_terima'
  );
  const idxDuration = col('waktu_tempuh', 'lead_time', 'leadtime', 'durasi');
  const idxRecipientName = col('nama_penerima', 'penerima', 'pic_penerima');
  const idxRecipientRole = col('jabatan_penerima', 'jabatan');
  const idxNotes = col('catatan', 'notes', 'keterangan');
  const idxPhotoHandover = col(
    'foto_serah_terima',
    'foto_terima',
    'foto_konfirmasi',
    'photo_handover',
    'bukti_serah_terima'
  );
  const idxEta = findEtaColIndex(headers);
  const idxKoordinat = exactOrPrefixCol(
    'koordinat',
    'koordinat_dealer',
    'koordinat_tujuan',
    'coordinate',
    'coordinates',
    'lokasi',
    'gps'
  );
  const idxLat = headers.findIndex(
    (h) => h === 'lat' || h === 'latitude' || h === 'lat_dealer'
  );
  const idxLng = headers.findIndex(
    (h) => h === 'lng' || h === 'lon' || h === 'longitude' || h === 'lng_dealer'
  );

  if (idxDealerName === -1 && idxSJ === -1) {
    throw new Error(
      'Format header Google Sheet tidak dikenali. Pastikan minimal ada kolom Nama_Dealer atau No_Surat_Jalan.'
    );
  }

  const normalizeSjKey = (raw: string) => raw.trim().toLowerCase();
  const compactSjKey = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9]/g, '');

  const unitsBySJ = new Map<string, MotorcycleUnit[]>();
  const unitsByCompactSJ = new Map<string, MotorcycleUnit[]>();
  const appendUnitToSJ = (sjRaw: string, unit: MotorcycleUnit) => {
    const key = normalizeSjKey(sjRaw);
    const cKey = compactSjKey(sjRaw);
    if (!key) return;

    const existingList = unitsBySJ.get(key) || [];
    const isDuplicate = existingList.some(
      (u) =>
        (unit.engineNumber &&
          unit.engineNumber !== '-' &&
          u.engineNumber.toLowerCase() === unit.engineNumber.toLowerCase()) ||
        (unit.frameNumber &&
          unit.frameNumber !== '-' &&
          u.frameNumber.toLowerCase() === unit.frameNumber.toLowerCase())
    );
    if (isDuplicate) return;

    existingList.push(unit);
    unitsBySJ.set(key, existingList);

    if (cKey) {
      const compactList = unitsByCompactSJ.get(cKey) || [];
      compactList.push(unit);
      unitsByCompactSJ.set(cKey, compactList);
    }
  };

  const parseUnitRowsIntoMap = (sourceRows: string[][], idPrefix: string) => {
    if (!sourceRows || sourceRows.length < 2) return;
    const uHeaders = sourceRows[0].map(normalizeHeader);
    const uCol = (...candidates: string[]) => findColIndex(uHeaders, ...candidates);
    const uSJ = uCol(
      'no_surat_jalan',
      'surat_jalan',
      'suratjalan',
      'no_sj',
      'sj',
      'no_do',
      'do'
    );
    const uCode = uCol(
      'kode_motor',
      'motor_code',
      'kode_unit',
      'kode_tipe',
      'type_code',
      'item_code',
      'sku'
    );
    const uDesc = uCol(
      'tipe_motor',
      'type_motor',
      'model_motor',
      'nama_motor',
      'nama_unit',
      'unit_motor',
      'deskripsi',
      'description',
      'model',
      'varian'
    );
    const uColor = uCol('warna', 'color', 'colour');
    const uEngine = uCol(
      'no_mesin',
      'nomor_mesin',
      'nomer_mesin',
      'engine_number',
      'engine_no',
      'sn_mesin',
      'engine',
      'mesin'
    );
    const uFrame = uCol(
      'no_rangka',
      'nomor_rangka',
      'nomer_rangka',
      'frame_number',
      'frame_no',
      'frame',
      'rangka',
      'vin'
    );
    const uStatus = uCol('status_unit', 'status');

    if (
      uSJ === -1 ||
      (uEngine === -1 && uFrame === -1 && uCode === -1 && uDesc === -1)
    ) {
      return;
    }

    let lastSeenSJ = '';
    sourceRows.slice(1).forEach((row, rIdx) => {
      const rawSJ = (row[uSJ] || '').trim();
      const codeVal = uCode !== -1 ? (row[uCode] || '').trim() : '';
      const descVal = uDesc !== -1 ? (row[uDesc] || '').trim() : '';
      const colorVal = uColor !== -1 ? (row[uColor] || '').trim() : '';
      const engineVal = uEngine !== -1 ? (row[uEngine] || '').trim() : '';
      const frameVal = uFrame !== -1 ? (row[uFrame] || '').trim() : '';

      const isDateStr = (val: string) => /^\d{4}-\d{2}-\d{2}$/.test(val);
      const hasRealInfo = Boolean(
        (engineVal && engineVal !== '-' && !isDateStr(engineVal)) ||
        (frameVal && frameVal !== '-' && !isDateStr(frameVal)) ||
        (codeVal && codeVal !== '-' && !isDateStr(codeVal)) ||
        (descVal && descVal !== '-' && !isDateStr(descVal))
      );
      if (!rawSJ && !hasRealInfo) {
        lastSeenSJ = '';
        return;
      }

      const sj = rawSJ || lastSeenSJ;
      if (!sj) return;
      lastSeenSJ = sj;
      if (!hasRealInfo) return;

      const statusRaw = uStatus !== -1 ? (row[uStatus] || '').toLowerCase() : '';
      const unitStatus: MotorcycleUnit['status'] =
        statusRaw.includes('terima') || statusRaw.includes('received')
          ? 'received'
          : statusRaw.includes('periksa') || statusRaw.includes('inspected')
          ? 'inspected'
          : 'loaded';

      appendUnitToSJ(sj, {
        id: `${idPrefix}-${sj}-${rIdx + 1}`,
        motorCode: codeVal || '-',
        description: descVal || '-',
        color: colorVal || '-',
        engineNumber: engineVal || '-',
        frameNumber: frameVal || '-',
        status: unitStatus,
      });
    });
  };

  // Parse optional Surat Jalan sheet metadata keyed by No_Surat_Jalan
  const sjMetaMap = new Map<string, SuratJalanRowMeta>();
  let sjSheetHasCheckoutCols = false;
  if (options?.suratJalanRows && options.suratJalanRows.length > 1) {
    const sjHeaders = options.suratJalanRows[0].map(normalizeHeader);
    const sjCol = (...candidates: string[]) => findColIndex(sjHeaders, ...candidates);
    const sSJ = sjCol('no_surat_jalan', 'surat_jalan', 'suratjalan', 'no_sj', 'no_do');
    const sSJDate = sjCol('tgl_surat_jalan', 'tanggal_surat_jalan', 'tgl_sj');
    const sSO = sjCol('no_sales_order', 'sales_order', 'no_so');
    const sSODate = sjCol('tgl_sales_order', 'tgl_so');
    const sQty = sjCol('qty_unit', 'jumlah_unit', 'qty');
    const sStatus = sjCol('status');
    const sTglCheckout = sjCol(
      'tgl_check_out',
      'tgl_checkout',
      'tanggal_check_out',
      'tanggal_checkout',
      'tgl_berangkat'
    );
    const sWaktuCheckout = sjCol(
      'waktu_check_out',
      'waktu_checkout',
      'jam_check_out',
      'jam_checkout',
      'waktu_berangkat'
    );
    const sTglTerima = sjCol('tgl_terima', 'tanggal_terima', 'tgl_serah_terima');
    const sWaktuTerima = sjCol('waktu_terima', 'jam_terima', 'waktu_serah_terima', 'waktu_konfirmasi');
    const sLeadTime = sjCol('lead_time', 'leadtime', 'waktu_tempuh', 'durasi');

    if (sTglCheckout !== -1 || sWaktuCheckout !== -1) {
      sjSheetHasCheckoutCols = true;
    }

    if (sSJ !== -1) {
      options.suratJalanRows.slice(1).forEach((row) => {
        const key = (row[sSJ] || '').trim().toLowerCase();
        if (!key) return;
        const parsedQty = sQty !== -1 ? parseInt(row[sQty] || '', 10) : NaN;
        if (!sjMetaMap.has(key)) {
          sjMetaMap.set(key, {
            tglSuratJalan: sSJDate !== -1 ? row[sSJDate]?.trim() || undefined : undefined,
            noSalesOrder: sSO !== -1 ? row[sSO]?.trim() || undefined : undefined,
            tglSalesOrder: sSODate !== -1 ? row[sSODate]?.trim() || undefined : undefined,
            qtyUnit: !Number.isNaN(parsedQty) ? parsedQty : undefined,
            status:
              sStatus !== -1 && row[sStatus]?.trim()
                ? mapStatusFromSheet(row[sStatus])
                : undefined,
            tglCheckOut: sTglCheckout !== -1 ? row[sTglCheckout]?.trim() || undefined : undefined,
            waktuCheckOut:
              sWaktuCheckout !== -1 ? row[sWaktuCheckout]?.trim() || undefined : undefined,
            tglTerima: sTglTerima !== -1 ? row[sTglTerima]?.trim() || undefined : undefined,
            waktuTerima: sWaktuTerima !== -1 ? row[sWaktuTerima]?.trim() || undefined : undefined,
            leadTime: sLeadTime !== -1 ? row[sLeadTime]?.trim() || undefined : undefined,
          });
        }
      });
    }
  }

  // Group units from Daftar_Unit tab, and also check Surat_Jalan / Trip tabs for embedded unit columns
  parseUnitRowsIntoMap(unitRows, 'gs-unit');
  if (options?.suratJalanRows && options.suratJalanRows.length > 1) {
    parseUnitRowsIntoMap(options.suratJalanRows, 'gs-sj-unit');
  }
  parseUnitRowsIntoMap(jadwalRows, 'gs-trip-unit');

  const idxTripUnitEngine = col(
    'no_mesin',
    'nomor_mesin',
    'nomer_mesin',
    'engine_number',
    'engine_no',
    'sn_mesin'
  );
  const idxTripUnitFrame = col(
    'no_rangka',
    'nomor_rangka',
    'nomer_rangka',
    'frame_number',
    'frame_no',
    'vin'
  );
  const idxTripUnitCode = col('kode_motor', 'motor_code', 'kode_unit', 'kode_tipe');
  const idxTripUnitDesc = col(
    'tipe_motor',
    'type_motor',
    'model_motor',
    'nama_motor',
    'nama_unit',
    'deskripsi_unit'
  );
  const idxTripUnitColor = col('warna', 'color', 'colour');

  const masterDealers = parseMasterDealerRows(options?.dealerRows);

  const prevTripsList: DeliveryTrip[] = previousTrips ? normalizeTripsList(previousTrips) : [];
  const prevStopList: DealerStop[] = prevTripsList.flatMap((t) => t.stops || []);

  const driverByPlate = new Map<string, DriverMappingRecord>();
  if (options?.driverMapping?.role === 'admin' && options.allDriverMappings) {
    options.allDriverMappings.forEach((m) => {
      if (m.vehiclePlate && m.vehiclePlate !== '-') {
        driverByPlate.set(m.vehiclePlate.trim().toLowerCase(), m);
      }
    });
  } else if (options?.driverMapping?.vehiclePlate && options.driverMapping.vehiclePlate !== '-') {
    driverByPlate.set(
      options.driverMapping.vehiclePlate.trim().toLowerCase(),
      options.driverMapping
    );
  }

  const groupOrder: string[] = [];
  const stopsByGroup = new Map<string, DealerStop[]>();
  const metaByGroup = new Map<
    string,
    {
      whId: WarehouseId;
      tripCode?: string;
      date?: string;
      driverName?: string;
      driverPhone?: string;
      vehiclePlate?: string;
      expeditionName?: string;
      departureDate?: string;
      departureTime?: string;
      koordinatCheckout?: string;
      latCheckout?: string;
      lngCheckout?: string;
      checkoutPhotoUrl?: string;
    }
  >();

  let importedCount = 0;
  const isAdminUser = options?.driverMapping?.role === 'admin';
  const activePlateFilter =
    options?.vehiclePlateFilter?.trim().toLowerCase() ||
    (options?.driverMapping && !isAdminUser
      ? options.driverMapping.vehiclePlate.trim().toLowerCase()
      : '');
  const activeEmailFilter = !isAdminUser
    ? options?.userEmailFilter?.trim().toLowerCase() || ''
    : '';

  jadwalRows.slice(1).forEach((row, rIdx) => {
    const dealerName = idxDealerName !== -1 ? (row[idxDealerName] || '').trim() : '';
    const sjNo = idxSJ !== -1 ? (row[idxSJ] || '').trim() : '';
    if (!dealerName && !sjNo) return;

    const rowPlateRaw = idxPlate !== -1 ? (row[idxPlate] || '').trim() : '';
    const rowDriverRaw = idxDriver !== -1 ? (row[idxDriver] || '').trim() : '';

    if (activePlateFilter && idxPlate !== -1) {
      if (rowPlateRaw.toLowerCase() !== activePlateFilter) return;
    } else if (activeEmailFilter && idxEmailDriver !== -1) {
      const rowEmail = (row[idxEmailDriver] || '').trim().toLowerCase();
      if (rowEmail && rowEmail !== activeEmailFilter) return;
    }

    const sjMeta = sjNo ? sjMetaMap.get(sjNo.toLowerCase()) : undefined;
    const gudangRaw = formatCleanWarehouseName(
      idxGudang !== -1 ? (row[idxGudang] || '').trim() : ''
    );
    const dealerAddress = idxAddress !== -1 ? (row[idxAddress] || '').trim() : '';

    let whConfig = resolveWarehouseByCity(`${dealerName} ${dealerAddress}`);
    if (gudangRaw.toLowerCase().includes('baros')) {
      whConfig = WAREHOUSE_LIST.find((w) => w.id === 'baros')!;
    } else if (gudangRaw.toLowerCase().includes('cirebon')) {
      whConfig = WAREHOUSE_LIST.find((w) => w.id === 'cirebon')!;
    } else if (gudangRaw.toLowerCase().includes('karawang')) {
      whConfig = WAREHOUSE_LIST.find((w) => w.id === 'karawang')!;
    }

    const whId = whConfig.id;
    const rowTripCodeRaw = idxTripCode !== -1 ? (row[idxTripCode] || '').trim() : '';
    const plateKey = (rowPlateRaw || rowDriverRaw || 'ARMADA')
      .toUpperCase()
      .replace(/\s+/g, ' ')
      .trim();
    const groupKey = rowTripCodeRaw && rowTripCodeRaw !== '-'
      ? `trip::${rowTripCodeRaw.toLowerCase()}`
      : `${whId}::${plateKey}`;

    const hasExplicitRowStatus = idxStatus !== -1 && (row[idxStatus] || '').trim() !== '';
    const sheetStatus = idxStatus !== -1 ? mapStatusFromSheet(row[idxStatus]) : 'pending';
    const status: DeliveryStatus = hasExplicitRowStatus
      ? sheetStatus
      : sjMeta?.status || 'pending';

    const allowSjCheckoutFallback = !hasExplicitRowStatus || status !== 'pending';
    const rowDepDate =
      (idxDepartureDate !== -1 ? row[idxDepartureDate]?.trim() : '') ||
      (allowSjCheckoutFallback ? sjMeta?.tglCheckOut || '' : '');
    const rowDepTime =
      (idxDeparture !== -1 ? row[idxDeparture]?.trim() : '') ||
      (allowSjCheckoutFallback ? sjMeta?.waktuCheckOut || '' : '');
    const rowCheckoutPhoto =
      idxPhotoCheckout !== -1 ? extractPhotoUrlFromSheetCell(row[idxPhotoCheckout]) : '';

    if (!stopsByGroup.has(groupKey)) {
      groupOrder.push(groupKey);
      stopsByGroup.set(groupKey, []);
      metaByGroup.set(groupKey, {
        whId,
        tripCode: idxTripCode !== -1 ? row[idxTripCode]?.trim() : undefined,
        date: idxDate !== -1 ? row[idxDate]?.trim() : undefined,
        driverName: rowDriverRaw || undefined,
        driverPhone: idxPhone !== -1 ? row[idxPhone]?.trim() : undefined,
        vehiclePlate: rowPlateRaw || undefined,
        expeditionName: idxExp !== -1 ? row[idxExp]?.trim() : undefined,
        departureDate: rowDepDate || undefined,
        departureTime: rowDepTime || undefined,
        koordinatCheckout:
          idxKoordinatCheckout !== -1 ? row[idxKoordinatCheckout]?.trim() : undefined,
        latCheckout: idxLatCheckout !== -1 ? row[idxLatCheckout]?.trim() : undefined,
        lngCheckout: idxLngCheckout !== -1 ? row[idxLngCheckout]?.trim() : undefined,
        checkoutPhotoUrl: rowCheckoutPhoto || undefined,
      });
    } else {
      const existingMeta = metaByGroup.get(groupKey)!;
      if (!existingMeta.driverName && rowDriverRaw) existingMeta.driverName = rowDriverRaw;
      if (!existingMeta.driverPhone && idxPhone !== -1 && row[idxPhone]?.trim()) {
        existingMeta.driverPhone = row[idxPhone]?.trim();
      }
      if (!existingMeta.expeditionName && idxExp !== -1 && row[idxExp]?.trim()) {
        existingMeta.expeditionName = row[idxExp]?.trim();
      }
      if (!existingMeta.departureDate && rowDepDate) {
        existingMeta.departureDate = rowDepDate;
      }
      if (!existingMeta.departureTime && rowDepTime) {
        existingMeta.departureTime = rowDepTime;
      }
      if (
        !existingMeta.koordinatCheckout &&
        idxKoordinatCheckout !== -1 &&
        row[idxKoordinatCheckout]?.trim()
      ) {
        existingMeta.koordinatCheckout = row[idxKoordinatCheckout]?.trim();
      }
      if (!existingMeta.latCheckout && idxLatCheckout !== -1 && row[idxLatCheckout]?.trim()) {
        existingMeta.latCheckout = row[idxLatCheckout]?.trim();
      }
      if (!existingMeta.lngCheckout && idxLngCheckout !== -1 && row[idxLngCheckout]?.trim()) {
        existingMeta.lngCheckout = row[idxLngCheckout]?.trim();
      }
      if (!existingMeta.checkoutPhotoUrl && rowCheckoutPhoto) {
        existingMeta.checkoutPhotoUrl = rowCheckoutPhoto;
      }
      if (!existingMeta.tripCode && idxTripCode !== -1 && row[idxTripCode]?.trim()) {
        existingMeta.tripCode = row[idxTripCode]?.trim();
      }
      if (!existingMeta.date && idxDate !== -1 && row[idxDate]?.trim()) {
        existingMeta.date = row[idxDate]?.trim();
      }
    }

    const sjNormalized = sjNo.trim().toLowerCase();
    const sjCompact = compactSjKey(sjNo);
    const matchedPrevStop = prevStopList.find((s) =>
      sjNormalized && sjNormalized !== '-'
        ? (s.suratJalanNo || '').trim().toLowerCase() === sjNormalized
        : Boolean(dealerName && s.dealerName === dealerName)
    );

    const parsedQty = idxQty !== -1 ? parseInt(row[idxQty] || '', 10) : NaN;
    let units: MotorcycleUnit[] = sjNormalized
      ? unitsBySJ.get(sjNormalized) || (sjCompact ? unitsByCompactSJ.get(sjCompact) || [] : [])
      : [];

    // Also split multi-line / semicolon-separated engine numbers if entered on a single Trip row cell
    const hasInlineTripUnitCols =
      idxTripUnitEngine !== -1 ||
      idxTripUnitFrame !== -1 ||
      idxTripUnitCode !== -1 ||
      idxTripUnitDesc !== -1;
    if (units.length <= 1 && hasInlineTripUnitCols) {
      const rawEngineCell = idxTripUnitEngine !== -1 ? (row[idxTripUnitEngine] || '').trim() : '';
      const rawFrameCell = idxTripUnitFrame !== -1 ? (row[idxTripUnitFrame] || '').trim() : '';
      const rawCodeCell = idxTripUnitCode !== -1 ? (row[idxTripUnitCode] || '').trim() : '';
      const rawDescCell = idxTripUnitDesc !== -1 ? (row[idxTripUnitDesc] || '').trim() : '';
      const rawColorCell = idxTripUnitColor !== -1 ? (row[idxTripUnitColor] || '').trim() : '';

      const splitMulti = (val: string) =>
        val
          .split(/[\n;]+/)
          .map((s) => s.trim())
          .filter(Boolean);
      const engines = splitMulti(rawEngineCell);
      const frames = splitMulti(rawFrameCell);
      const codes = splitMulti(rawCodeCell);
      const descs = splitMulti(rawDescCell);
      const colors = splitMulti(rawColorCell);
      const multiLen = Math.max(engines.length, frames.length, codes.length, descs.length);
      if (multiLen > 1) {
        units = Array.from({ length: multiLen }, (_, uIdx) => ({
          id: `gs-trip-multi-${sjNo || rIdx}-${uIdx + 1}`,
          motorCode: codes[uIdx] || codes[0] || '-',
          description: descs[uIdx] || descs[0] || '-',
          color: colors[uIdx] || colors[0] || '-',
          engineNumber: engines[uIdx] || '-',
          frameNumber: frames[uIdx] || '-',
          status: status === 'completed' ? ('received' as const) : ('loaded' as const),
        }));
      }
    }

    const qtyUnit =
      !Number.isNaN(parsedQty) && parsedQty >= 0
        ? parsedQty
        : sjMeta?.qtyUnit !== undefined
        ? sjMeta.qtyUnit
        : units.length;

    units = units.filter((u) => {
      const isDate = (val: string) => /^\d{4}-\d{2}-\d{2}$/.test(val);
      if (isDate(u.engineNumber) || isDate(u.frameNumber)) return false;
      if (u.engineNumber === '-' && u.frameNumber === '-' && (u.motorCode === '-' || !u.motorCode)) return false;
      return true;
    });

    if (qtyUnit > 0 && units.length > qtyUnit) {
      units = units.slice(0, qtyUnit);
    }

    const dealerCodeVal =
      (idxDealerCode !== -1 ? row[idxDealerCode]?.trim() : '') || '';
    const masterDealer =
      (dealerCodeVal ? masterDealers.byCode.get(dealerCodeVal.toLowerCase()) : undefined) ||
      (dealerName ? masterDealers.byName.get(dealerName.toLowerCase()) : undefined);

    const singleCoords =
      idxKoordinat !== -1 ? parseCoordinatePair(row[idxKoordinat]) : null;
    const lat = idxLat !== -1 ? parseFloat(row[idxLat] || '') : NaN;
    const lng = idxLng !== -1 ? parseFloat(row[idxLng] || '') : NaN;
    const coords: [number, number] = singleCoords
      ? singleCoords
      : !Number.isNaN(lat) && !Number.isNaN(lng)
      ? [lat, lng]
      : masterDealer?.coordinates
      ? masterDealer.coordinates
      : whConfig.coordinates;

    const groupStops = stopsByGroup.get(groupKey)!;
    if (
      hasInlineTripUnitCols &&
      sjNormalized &&
      sjNormalized !== '-' &&
      groupStops.some((s) => s.suratJalanNo.trim().toLowerCase() === sjNormalized)
    ) {
      return;
    }
    const orderVal =
      (idxOrder !== -1 ? parseInt(row[idxOrder] || '', 10) : NaN) ||
      groupStops.length + 1;

    const receiveDateVal =
      (idxReceiveDate !== -1 ? row[idxReceiveDate]?.trim() : '') || sjMeta?.tglTerima || '';
    const actionTimeVal =
      (idxActionTime !== -1 ? row[idxActionTime]?.trim() : '') || sjMeta?.waktuTerima || '';
    const rawDurationVal =
      (idxDuration !== -1 ? row[idxDuration]?.trim() : '') || sjMeta?.leadTime || '';
    const computedDurationVal =
      rawDurationVal ||
      (status === 'completed'
        ? computeLeadTimeFromCheckout(rowDepDate, rowDepTime, receiveDateVal, actionTimeVal, '')
        : '');

    const handoverCoordPair =
      idxHandoverCoord !== -1 ? parseCoordinatePair(row[idxHandoverCoord]) : null;
    const recipientNameVal =
      idxRecipientName !== -1 ? row[idxRecipientName]?.trim() || '' : '';
    const recipientRoleVal =
      idxRecipientRole !== -1 ? row[idxRecipientRole]?.trim() || '' : '';
    const notesVal = idxNotes !== -1 ? row[idxNotes]?.trim() || '' : '';
    const handoverPhotoVal =
      idxPhotoHandover !== -1 ? extractPhotoUrlFromSheetCell(row[idxPhotoHandover]) : '';

    const hasSheetHandoverData = Boolean(
      recipientNameVal ||
        receiveDateVal ||
        actionTimeVal ||
        handoverPhotoVal ||
        handoverCoordPair
    );

    const effectiveDealerAddress =
      (dealerAddress && dealerAddress !== '-' ? dealerAddress : '') ||
      masterDealer?.address ||
      '-';
    const effectiveDealerCity =
      (idxCity !== -1 ? row[idxCity]?.trim() : '') ||
      masterDealer?.city ||
      undefined;

    const rawSheetEta = idxEta !== -1 ? (row[idxEta] || '').trim() : '';
    const isValidSheetEta =
      Boolean(rawSheetEta) && rawSheetEta !== '-' && !rawSheetEta.startsWith('#');
    const resolvedEta = isValidSheetEta
      ? rawSheetEta
      : computeEtaTime(rowDepTime, masterDealer?.standardTravelTime) || '-';

    const prevConf = matchedPrevStop?.confirmation;
    const sheetReceiveDateChanged =
      Boolean(receiveDateVal) && prevConf?.confirmedIsoDate !== receiveDateVal;
    const sheetActionTimeChanged =
      Boolean(actionTimeVal) && prevConf?.confirmedTime !== actionTimeVal;
    const resolvedCapturedAt =
      `${receiveDateVal} ${actionTimeVal}`.trim() ||
      (idxReceiveDate === -1 && idxActionTime === -1 ? prevConf?.gpsTag?.capturedAt : '') ||
      '-';

    const prevGps = prevConf?.gpsTag;
    const sameHandoverCoords =
      Boolean(handoverCoordPair) &&
      Boolean(prevGps) &&
      Math.abs(prevGps!.latitude - handoverCoordPair![0]) < 0.0005 &&
      Math.abs(prevGps!.longitude - handoverCoordPair![1]) < 0.0005;

    const confirmationObj: HandoverConfirmation | undefined =
      status === 'completed' && (prevConf || hasSheetHandoverData)
        ? {
            timestamp:
              !sheetReceiveDateChanged && !sheetActionTimeChanged && prevConf?.timestamp
                ? prevConf.timestamp
                : receiveDateVal
                ? `${receiveDateVal}T00:00:00`
                : new Date().toISOString(),
            confirmedDate:
              receiveDateVal ||
              (idxReceiveDate === -1 ? prevConf?.confirmedDate : '') ||
              '-',
            confirmedIsoDate:
              receiveDateVal ||
              (idxReceiveDate === -1 ? prevConf?.confirmedIsoDate : undefined),
            confirmedTime:
              actionTimeVal ||
              (idxActionTime === -1 ? prevConf?.confirmedTime : '') ||
              '-',
            recipientName:
              idxRecipientName !== -1
                ? recipientNameVal || '-'
                : prevConf?.recipientName || '-',
            recipientRole:
              idxRecipientRole !== -1
                ? recipientRoleVal || '-'
                : prevConf?.recipientRole || '-',
            notes: idxNotes !== -1 ? notesVal || '-' : prevConf?.notes || '-',
            photoEvidenceUrl:
              idxPhotoHandover !== -1
                ? handoverPhotoVal
                : prevConf?.photoEvidenceUrl || '',
            gpsTag: handoverCoordPair
              ? {
                  latitude: handoverCoordPair[0],
                  longitude: handoverCoordPair[1],
                  accuracyMeters: sameHandoverCoords ? prevGps!.accuracyMeters : 10,
                  addressName:
                    (sameHandoverCoords && prevGps?.addressName) ||
                    (effectiveDealerAddress && effectiveDealerAddress !== '-'
                      ? effectiveDealerAddress
                      : '') ||
                    `(${handoverCoordPair[0]}, ${handoverCoordPair[1]})`,
                  capturedAt: resolvedCapturedAt,
                }
              : idxHandoverCoord === -1 && prevGps
              ? {
                  ...prevGps,
                  addressName:
                    effectiveDealerAddress && effectiveDealerAddress !== '-'
                      ? effectiveDealerAddress
                      : prevGps.addressName,
                  capturedAt: resolvedCapturedAt,
                }
              : {
                  latitude: coords[0],
                  longitude: coords[1],
                  accuracyMeters: 15,
                  addressName: effectiveDealerAddress || '-',
                  capturedAt: resolvedCapturedAt,
                },
            signatureDataUrl: prevConf?.signatureDataUrl,
          }
        : undefined;

    groupStops.push({
      id: `gs-${whId}-stop-${rIdx + 1}`,
      orderIndex: orderVal,
      dealerCode:
        dealerCodeVal ||
        `DLR-${whId.toUpperCase().slice(0, 3)}-${String(orderVal).padStart(2, '0')}`,
      dealerName: dealerName || masterDealer?.dealerName || '-',
      dealerCity: effectiveDealerCity,
      dealerAddress: effectiveDealerAddress,
      dealerPhone: '-',
      picName: '-',
      coordinates: coords,
      suratJalanNo: sjNo || '-',
      salesOrderNo:
        (idxSO !== -1 ? row[idxSO]?.trim() : '') || sjMeta?.noSalesOrder || '-',
      suratJalanDate:
        (idxSJDate !== -1 ? row[idxSJDate]?.trim() : '') || sjMeta?.tglSuratJalan || '-',
      salesOrderDate:
        (idxSODate !== -1 ? row[idxSODate]?.trim() : '') || sjMeta?.tglSalesOrder || '-',
      qtyUnit,
      units,
      status,
      actionTime: actionTimeVal,
      travelDurationFromDepo: computedDurationVal,
      standardTravelDuration: masterDealer?.standardTravelTime || undefined,
      eta: resolvedEta,
      confirmation: confirmationObj,
    });

    importedCount++;
  });

  if (importedCount === 0) {
    throw new Error('Tidak ada baris pengiriman valid yang ditemukan di tab tersebut.');
  }

  const truckTrips: DeliveryTrip[] = groupOrder.map((groupKey, idx) => {
    const stops = stopsByGroup.get(groupKey)!;
    const meta = metaByGroup.get(groupKey)!;
    const whConfig = WAREHOUSE_LIST.find((w) => w.id === meta.whId) || WAREHOUSE_LIST[0];
    const base = createEmptyTripForWarehouse(whConfig);
    const sortedStops = [...stops].sort((a, b) => a.orderIndex - b.orderIndex);
    const totalLoad = sortedStops.reduce((sum, s) => sum + s.qtyUnit, 0);
    const allCompleted = sortedStops.every((s) => s.status === 'completed');
    const activeIdx = sortedStops.findIndex((s) => s.status !== 'completed');
    const departureTime = meta.departureTime || '-';

    const mappedDriver = meta.vehiclePlate
      ? driverByPlate.get(meta.vehiclePlate.trim().toLowerCase())
      : undefined;

    const plateSlug = (meta.vehiclePlate || meta.driverName || 'armada')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const tripCodeSlug = (meta.tripCode || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const tripId = `gs-${meta.whId}-${tripCodeSlug || plateSlug || idx + 1}`;
    const matchedPrevTrip = prevTripsList.find((pt) => {
      if (pt.id === tripId) return true;
      if (meta.tripCode && meta.tripCode !== '-' && pt.tripCode && pt.tripCode !== '-') {
        return pt.tripCode.trim().toLowerCase() === meta.tripCode.trim().toLowerCase();
      }
      return (
        meta.vehiclePlate &&
        pt.vehiclePlate.trim().toLowerCase() === meta.vehiclePlate.trim().toLowerCase()
      );
    });

    const checkoutPair = parseCoordinatePair(meta.koordinatCheckout);
    const hasCheckoutCols =
      idxDepartureDate !== -1 ||
      idxKoordinatCheckout !== -1 ||
      idxLatCheckout !== -1 ||
      idxLngCheckout !== -1 ||
      sjSheetHasCheckoutCols;
    const hasActualCheckoutCols = Boolean(
      (meta.departureDate && meta.departureDate !== '-') ||
        checkoutPair ||
        (meta.latCheckout && meta.lngCheckout)
    );
    const hasSheetDepartureTime = departureTime !== '-' && departureTime.trim() !== '';
    const hasActiveOrDoneStops = sortedStops.some((s) => s.status !== 'pending');
    const isDeparted = hasCheckoutCols
      ? hasActualCheckoutCols || hasActiveOrDoneStops
      : hasSheetDepartureTime || hasActiveOrDoneStops;

    const effectiveDepartureTime = hasSheetDepartureTime ? departureTime : '-';
    const effectiveDepartureDate = isDeparted ? meta.departureDate || '' : '';

    const hasSheetCheckoutCoordCols =
      idxKoordinatCheckout !== -1 ||
      (idxLatCheckout !== -1 && idxLngCheckout !== -1);
    const latC = checkoutPair
      ? checkoutPair[0]
      : meta.latCheckout
      ? parseFloat(meta.latCheckout)
      : NaN;
    const lngC = checkoutPair
      ? checkoutPair[1]
      : meta.lngCheckout
      ? parseFloat(meta.lngCheckout)
      : NaN;
    let resolvedCheckoutLocation: GeotagInfo | undefined = undefined;
    if (isDeparted && !Number.isNaN(latC) && !Number.isNaN(lngC)) {
      const prevLoc = matchedPrevTrip?.originDepo?.checkoutLocation;
      const sameCoords =
        prevLoc &&
        Math.abs(prevLoc.latitude - latC) < 0.0005 &&
        Math.abs(prevLoc.longitude - lngC) < 0.0005;
      resolvedCheckoutLocation = {
        latitude: latC,
        longitude: lngC,
        accuracyMeters: sameCoords ? prevLoc.accuracyMeters : 10,
        addressName: sameCoords
          ? prevLoc.addressName
          : `Koordinat Check Out (${latC}, ${lngC})`,
        capturedAt:
          (effectiveDepartureDate && effectiveDepartureTime !== '-'
            ? `${effectiveDepartureDate} ${effectiveDepartureTime}`
            : effectiveDepartureTime) || '-',
      };
    } else if (
      isDeparted &&
      !hasSheetCheckoutCoordCols &&
      matchedPrevTrip?.originDepo?.checkoutLocation
    ) {
      resolvedCheckoutLocation = matchedPrevTrip.originDepo.checkoutLocation;
    }

    return {
      ...base,
      id: tripId,
      tripCode: meta.tripCode || '-',
      driverName:
        meta.driverName ||
        mappedDriver?.driverName ||
        (options?.driverMapping?.driverName && options.driverMapping.driverName !== '-'
          ? options.driverMapping.driverName
          : undefined) ||
        '-',
      driverPhone:
        (meta.driverPhone && meta.driverPhone !== '-' ? meta.driverPhone : undefined) ||
        mappedDriver?.driverPhone ||
        '-',
      vehiclePlate: meta.vehiclePlate || mappedDriver?.vehiclePlate || '-',
      expeditionName:
        (meta.expeditionName && meta.expeditionName !== '-'
          ? meta.expeditionName
          : undefined) ||
        mappedDriver?.expeditionName ||
        '-',
      departureTime: effectiveDepartureTime,
      originDepo: {
        ...base.originDepo,
        name: formatCleanWarehouseName(base.originDepo.name),
        departureDate: effectiveDepartureDate,
        departureTime: effectiveDepartureTime,
        status: isDeparted ? 'departed' : 'pending',
        checkoutLocation: resolvedCheckoutLocation,
        checkoutPhotoUrl: isDeparted
          ? idxPhotoCheckout !== -1
            ? meta.checkoutPhotoUrl || undefined
            : matchedPrevTrip?.originDepo?.checkoutPhotoUrl
          : undefined,
      },
      actualLoad: totalLoad,
      stops: sortedStops,
      overallStatus: allCompleted ? 'completed' : isDeparted ? 'in_progress' : 'ready',
      currentStopIndex: activeIdx === -1 ? sortedStops.length - 1 : activeIdx,
    };
  });

  let primaryTripId = truckTrips[0]?.id || '';
  const userOwnPlate =
    options?.driverMapping?.vehiclePlate && options.driverMapping.vehiclePlate !== '-'
      ? options.driverMapping.vehiclePlate.trim().toLowerCase()
      : options?.vehiclePlateFilter?.trim().toLowerCase() || '';

  if (userOwnPlate) {
    const matchedOwnTrip = truckTrips.find(
      (t) => t.vehiclePlate.trim().toLowerCase() === userOwnPlate
    );
    if (matchedOwnTrip) {
      primaryTripId = matchedOwnTrip.id;
    }
  } else if (options?.driverMapping?.driverName) {
    const ownName = options.driverMapping.driverName.trim().toLowerCase();
    const matchedByName = truckTrips.find(
      (t) => t.driverName.trim().toLowerCase() === ownName
    );
    if (matchedByName) {
      primaryTripId = matchedByName.id;
    }
  }

  return { truckTrips, importedCount, primaryTripId };
}

function ensureSheetColumns(
  sheetTitle: string,
  headerRow: string[],
  normalizedHeaders: string[],
  candidatesToMatch: string[],
  headerToCreate: string,
  columnsAdded: string[],
  headerUpdates: { range: string; values: string[][] }[]
): number {
  const existingIdx = findColIndex(normalizedHeaders, ...candidatesToMatch);
  if (existingIdx !== -1) return existingIdx;
  const newIdx = headerRow.length;
  headerRow.push(headerToCreate);
  normalizedHeaders.push(normalizeHeader(headerToCreate));
  columnsAdded.push(headerToCreate);
  headerUpdates.push({
    range: `${quoteSheetName(sheetTitle)}!${columnIndexToLetter(newIdx)}1`,
    values: [[headerToCreate]],
  });
  return newIdx;
}

async function resolveSuratJalanSheetTitle(
  accessToken: string,
  config: SheetConnectionConfig
): Promise<{ title?: string; meta?: SpreadsheetMetadata }> {
  if (config.suratJalanSheet && config.suratJalanSheet.trim()) {
    return { title: config.suratJalanSheet.trim() };
  }
  try {
    const meta = await getSpreadsheetMetadata(accessToken, config.spreadsheetId);
    const found = meta.sheets.find((s) => {
      if (s.title === config.jadwalSheet || s.title === config.logSheet) return false;
      const lower = s.title.trim().toLowerCase();
      return (
        lower.includes('surat_jalan') ||
        lower.includes('surat jalan') ||
        lower.includes('suratjalan') ||
        lower === 'sj'
      );
    });
    return { title: found?.title, meta };
  } catch {
    return {};
  }
}

async function syncStopsToSuratJalanTab(params: {
  accessToken: string;
  spreadsheetId: string;
  sjSheetTitle: string;
  trip: DeliveryTrip;
  targetStops: DealerStop[];
  mode: 'checkout' | 'handover';
  departureDate?: string;
  departureTime?: string;
  receiveDate?: string;
  receiveTime?: string;
  leadTime?: string;
  columnsAdded: string[];
  cachedMeta?: SpreadsheetMetadata;
}): Promise<boolean> {
  const {
    accessToken,
    spreadsheetId,
    sjSheetTitle,
    trip,
    targetStops,
    mode,
    departureDate,
    departureTime,
    receiveDate,
    receiveTime,
    leadTime,
    columnsAdded,
    cachedMeta,
  } = params;

  const sjRows = await readSheetValues(accessToken, spreadsheetId, sjSheetTitle);

  const resolveStopSJDate = (stop: DealerStop): string => {
    if (stop.suratJalanDate && stop.suratJalanDate !== '-') return stop.suratJalanDate;
    if (trip.date && trip.date !== '-') return trip.date;
    if (departureDate && departureDate !== '-') return departureDate;
    return getLocalTodayIsoDate();
  };

  if (sjRows.length === 0) {
    const rowsToWrite: string[][] = [SURAT_JALAN_HEADERS];
    targetStops.forEach((stop) => {
      const effectiveDepDate = departureDate || trip.originDepo.departureDate || '';
      const effectiveDepTime =
        departureTime && departureTime !== '-'
          ? departureTime
          : trip.originDepo.departureTime !== '-'
          ? trip.originDepo.departureTime
          : '';
      const statusText = mode === 'handover' ? 'Selesai' : 'Dalam Perjalanan';
      rowsToWrite.push([
        stop.suratJalanNo !== '-' ? stop.suratJalanNo : '',
        resolveStopSJDate(stop),
        stop.salesOrderNo !== '-' ? stop.salesOrderNo : '',
        stop.salesOrderDate !== '-' ? stop.salesOrderDate : '',
        stop.dealerCode,
        stop.dealerName,
        String(stop.qtyUnit),
        statusText,
        effectiveDepDate,
        effectiveDepTime,
        mode === 'handover' ? receiveDate || '' : '',
        mode === 'handover' ? receiveTime || '' : '',
        mode === 'handover' ? leadTime || stop.travelDurationFromDepo || '' : '',
      ]);
    });

    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            {
              range: `${quoteSheetName(sjSheetTitle)}!A1`,
              values: rowsToWrite,
            },
          ],
        }),
      }
    );
    return true;
  }

  const sjHeaderRow = [...sjRows[0]];
  const sjHeaders = sjHeaderRow.map(normalizeHeader);
  const sjUpdates: { range: string; values: string[][] }[] = [];

  const idxSJSJ = ensureSheetColumns(
    sjSheetTitle,
    sjHeaderRow,
    sjHeaders,
    ['no_surat_jalan', 'surat_jalan', 'no_sj', 'no_do', 'sj'],
    'No_Surat_Jalan',
    columnsAdded,
    sjUpdates
  );
  const idxSJDate = ensureSheetColumns(
    sjSheetTitle,
    sjHeaderRow,
    sjHeaders,
    ['tgl_surat_jalan', 'tanggal_surat_jalan', 'tgl_sj', 'tanggal_sj'],
    'Tgl Surat Jalan',
    columnsAdded,
    sjUpdates
  );
  const idxSJTglCO = ensureSheetColumns(
    sjSheetTitle,
    sjHeaderRow,
    sjHeaders,
    ['tgl_check_out', 'tgl_checkout', 'tanggal_check_out', 'tanggal_checkout', 'tgl_berangkat'],
    'Tgl Check Out',
    columnsAdded,
    sjUpdates
  );
  const idxSJWaktuCO = ensureSheetColumns(
    sjSheetTitle,
    sjHeaderRow,
    sjHeaders,
    [
      'waktu_check_out',
      'waktu_checkout',
      'jam_check_out',
      'jam_checkout',
      'waktu_berangkat',
    ],
    'Waktu Check Out',
    columnsAdded,
    sjUpdates
  );
  const idxSJTglTerima = ensureSheetColumns(
    sjSheetTitle,
    sjHeaderRow,
    sjHeaders,
    ['tgl_terima', 'tanggal_terima', 'tgl_serah_terima'],
    'Tgl Terima',
    columnsAdded,
    sjUpdates
  );
  const idxSJWaktuTerima = ensureSheetColumns(
    sjSheetTitle,
    sjHeaderRow,
    sjHeaders,
    ['waktu_terima', 'jam_terima', 'waktu_serah_terima', 'waktu_konfirmasi'],
    'Waktu Terima',
    columnsAdded,
    sjUpdates
  );
  const idxSJLeadTime = ensureSheetColumns(
    sjSheetTitle,
    sjHeaderRow,
    sjHeaders,
    ['lead_time', 'leadtime', 'waktu_tempuh', 'durasi'],
    'Lead Time',
    columnsAdded,
    sjUpdates
  );
  const idxSJStatus = findColIndex(sjHeaders, 'status', 'status_pengiriman');

  const stopBySJ = new Map<string, DealerStop>();
  targetStops.forEach((s) => {
    const key = (s.suratJalanNo || '').trim().toLowerCase();
    if (key && key !== '-') {
      stopBySJ.set(key, s);
    }
  });

  const matchedSJs = new Set<string>();
  const effectiveDepDate = departureDate || trip.originDepo.departureDate || '';
  const effectiveDepTime =
    departureTime && departureTime !== '-'
      ? departureTime
      : trip.originDepo.departureTime !== '-'
      ? trip.originDepo.departureTime
      : '';

  sjRows.forEach((r, i) => {
    if (i === 0) return;
    const rowSJ = (r[idxSJSJ] || '').trim().toLowerCase();
    const matchedStop = rowSJ ? stopBySJ.get(rowSJ) : undefined;
    if (!matchedStop) return;

    matchedSJs.add(rowSJ);
    const sheetRowNum = i + 1;

    if (!(r[idxSJDate] || '').trim()) {
      sjUpdates.push({
        range: `${quoteSheetName(sjSheetTitle)}!${columnIndexToLetter(idxSJDate)}${sheetRowNum}`,
        values: [[resolveStopSJDate(matchedStop)]],
      });
    }

    if (mode === 'checkout') {
      if (effectiveDepDate) {
        sjUpdates.push({
          range: `${quoteSheetName(sjSheetTitle)}!${columnIndexToLetter(
            idxSJTglCO
          )}${sheetRowNum}`,
          values: [[effectiveDepDate]],
        });
      }
      if (effectiveDepTime) {
        sjUpdates.push({
          range: `${quoteSheetName(sjSheetTitle)}!${columnIndexToLetter(
            idxSJWaktuCO
          )}${sheetRowNum}`,
          values: [[effectiveDepTime]],
        });
      }
      if (idxSJStatus !== -1) {
        const curStatus = (r[idxSJStatus] || '').trim().toLowerCase();
        if (!curStatus || curStatus.includes('menunggu') || curStatus === 'pending') {
          sjUpdates.push({
            range: `${quoteSheetName(sjSheetTitle)}!${columnIndexToLetter(
              idxSJStatus
            )}${sheetRowNum}`,
            values: [['Dalam Perjalanan']],
          });
        }
      }
    } else {
      if (!(r[idxSJTglCO] || '').trim() && effectiveDepDate) {
        sjUpdates.push({
          range: `${quoteSheetName(sjSheetTitle)}!${columnIndexToLetter(
            idxSJTglCO
          )}${sheetRowNum}`,
          values: [[effectiveDepDate]],
        });
      }
      if (!(r[idxSJWaktuCO] || '').trim() && effectiveDepTime) {
        sjUpdates.push({
          range: `${quoteSheetName(sjSheetTitle)}!${columnIndexToLetter(
            idxSJWaktuCO
          )}${sheetRowNum}`,
          values: [[effectiveDepTime]],
        });
      }
      sjUpdates.push(
        {
          range: `${quoteSheetName(sjSheetTitle)}!${columnIndexToLetter(
            idxSJTglTerima
          )}${sheetRowNum}`,
          values: [[receiveDate || '']],
        },
        {
          range: `${quoteSheetName(sjSheetTitle)}!${columnIndexToLetter(
            idxSJWaktuTerima
          )}${sheetRowNum}`,
          values: [[receiveTime || '']],
        },
        {
          range: `${quoteSheetName(sjSheetTitle)}!${columnIndexToLetter(
            idxSJLeadTime
          )}${sheetRowNum}`,
          values: [[leadTime || matchedStop.travelDurationFromDepo || '']],
        }
      );
      if (idxSJStatus !== -1) {
        sjUpdates.push({
          range: `${quoteSheetName(sjSheetTitle)}!${columnIndexToLetter(
            idxSJStatus
          )}${sheetRowNum}`,
          values: [['Selesai']],
        });
      }
    }
  });

  if (sjHeaderRow.length > sjRows[0].length) {
    const metaForSJ = cachedMeta || (await getSpreadsheetMetadata(accessToken, spreadsheetId));
    const sjTab = metaForSJ.sheets.find((s) => s.title === sjSheetTitle);
    const currentSJCols = sjTab?.columnCount ?? sjRows[0].length;
    if (sjTab && sjHeaderRow.length > currentSJCols) {
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          spreadsheetId
        )}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: [
              {
                appendDimension: {
                  sheetId: sjTab.sheetId,
                  dimension: 'COLUMNS',
                  length: sjHeaderRow.length - currentSJCols,
                },
              },
            ],
          }),
        }
      );
    }
  }

  if (sjUpdates.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: sjUpdates,
        }),
      }
    );
  }

  // Append any target stops whose No_Surat_Jalan was not yet present in Surat Jalan tab
  const missingStops = targetStops.filter((s) => {
    const key = (s.suratJalanNo || '').trim().toLowerCase();
    return key && key !== '-' && !matchedSJs.has(key);
  });

  if (missingStops.length > 0) {
    const rowsToAppend = missingStops.map((stop) => {
      const sjDateVal = resolveStopSJDate(stop);
      const statusText = mode === 'handover' ? 'Selesai' : 'Dalam Perjalanan';
      return sjHeaders.map((h) => {
        if (h === 'no_surat_jalan' || h === 'surat_jalan' || h === 'no_sj' || h === 'no_do' || h === 'sj') {
          return stop.suratJalanNo;
        }
        if (h === 'tgl_surat_jalan' || h === 'tanggal_surat_jalan' || h === 'tgl_sj' || h === 'tanggal_sj') {
          return sjDateVal;
        }
        if (h === 'no_sales_order' || h === 'sales_order' || h === 'no_so') {
          return stop.salesOrderNo !== '-' ? stop.salesOrderNo : '';
        }
        if (h === 'tgl_sales_order' || h === 'tgl_so') {
          return stop.salesOrderDate !== '-' ? stop.salesOrderDate : '';
        }
        if (h === 'kode_dealer' || h === 'dealer_code') return stop.dealerCode;
        if (h === 'nama_dealer' || h === 'dealer' || h === 'dealer_name') return stop.dealerName;
        if (h === 'qty_unit' || h === 'jumlah_unit' || h === 'qty') return String(stop.qtyUnit);
        if (h === 'status' || h === 'status_pengiriman') return statusText;
        if (h === 'tgl_check_out' || h === 'tgl_checkout' || h === 'tanggal_check_out' || h === 'tanggal_checkout' || h === 'tgl_berangkat') {
          return effectiveDepDate;
        }
        if (h === 'waktu_check_out' || h === 'waktu_checkout' || h === 'jam_check_out' || h === 'jam_checkout' || h === 'waktu_berangkat') {
          return effectiveDepTime;
        }
        if (h === 'tgl_terima' || h === 'tanggal_terima' || h === 'tgl_serah_terima') {
          return mode === 'handover' ? receiveDate || '' : '';
        }
        if (h === 'waktu_terima' || h === 'jam_terima' || h === 'waktu_serah_terima' || h === 'waktu_konfirmasi') {
          return mode === 'handover' ? receiveTime || '' : '';
        }
        if (h === 'lead_time' || h === 'leadtime' || h === 'waktu_tempuh' || h === 'durasi') {
          return mode === 'handover' ? leadTime || stop.travelDurationFromDepo || '' : '';
        }
        if (h === 'no_pol' || h === 'plat' || h === 'nopol') {
          return trip.vehiclePlate !== '-' ? trip.vehiclePlate : '';
        }
        if (h === 'gudang' || h === 'depo' || h === 'gudang_asal') {
          return formatCleanWarehouseName(trip.originDepo.name);
        }
        return '';
      });
    });

    const appendRange = encodeURIComponent(`${quoteSheetName(sjSheetTitle)}!A1`);
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ values: rowsToAppend }),
      }
    );
  }

  return matchedSJs.size > 0 || missingStops.length > 0 || sjUpdates.length > 0;
}

async function alignTripSheetColumns(params: {
  accessToken: string;
  spreadsheetId: string;
  sheetTitle: string;
  rows: string[][];
  cachedMeta?: SpreadsheetMetadata;
  ensureDepartureCols?: boolean;
}): Promise<{
  rows: string[][];
  meta?: SpreadsheetMetadata;
  columnsAdded: string[];
}> {
  const {
    accessToken,
    spreadsheetId,
    sheetTitle,
    ensureDepartureCols = true,
  } = params;
  let { rows, cachedMeta: meta } = params;
  const columnsAdded: string[] = [];

  if (rows.length < 1) {
    return { rows, meta, columnsAdded };
  }

  let simRaw = [...rows[0]];
  let simNorm = simRaw.map(normalizeHeader);

  // Phase 1: Pre-merge legacy split coordinate columns (CheckOut Lat/Lng and Dealer Lat/Lng) before structural shifts
  const preMergeUpdates: { range: string; values: string[][] }[] = [];
  const origKoorCO = findColIndex(
    simNorm,
    'koordinat_check_out',
    'koordinat_checkout',
    'lokasi_checkout',
    'gps_checkout',
    'koordinat_berangkat'
  );
  const origLatCO = findColIndex(simNorm, 'lat_checkout', 'latitude_checkout', 'lat_berangkat');
  const origLngCO = findColIndex(simNorm, 'lng_checkout', 'longitude_checkout', 'lng_berangkat');

  const origKoorDealer = simNorm.findIndex(
    (h) =>
      h === 'koordinat' ||
      h === 'koordinat_dealer' ||
      h === 'koordinat_tujuan' ||
      h === 'coordinate' ||
      h === 'coordinates' ||
      h === 'lokasi' ||
      h === 'gps'
  );
  const origLatDealer = simNorm.findIndex(
    (h) => h === 'lat' || h === 'latitude' || h === 'lat_dealer' || h === 'lat_tujuan'
  );
  const origLngDealer = simNorm.findIndex(
    (h) =>
      h === 'lng' ||
      h === 'lon' ||
      h === 'long' ||
      h === 'longitude' ||
      h === 'lng_dealer' ||
      h === 'lng_tujuan'
  );

  const colsToDeleteOrig: number[] = [];
  if (origKoorCO === -1 && origLatCO !== -1) {
    simRaw[origLatCO] = 'Koordinat_CheckOut';
    simNorm[origLatCO] = 'koordinat_check_out';
    columnsAdded.push('Koordinat_CheckOut');
    preMergeUpdates.push({
      range: `${quoteSheetName(sheetTitle)}!${columnIndexToLetter(origLatCO)}1`,
      values: [['Koordinat_CheckOut']],
    });
    if (origLngCO !== -1) {
      rows.forEach((r, i) => {
        if (i === 0) return;
        const latVal = (r[origLatCO] || '').trim();
        const lngVal = (r[origLngCO] || '').trim();
        if (latVal && lngVal && !latVal.includes(',')) {
          preMergeUpdates.push({
            range: `${quoteSheetName(sheetTitle)}!${columnIndexToLetter(origLatCO)}${i + 1}`,
            values: [[`${latVal}, ${lngVal}`]],
          });
        }
      });
      colsToDeleteOrig.push(origLngCO);
    }
  } else if (origKoorCO !== -1) {
    if (origLatCO !== -1 && origLatCO !== origKoorCO) colsToDeleteOrig.push(origLatCO);
    if (origLngCO !== -1 && origLngCO !== origKoorCO) colsToDeleteOrig.push(origLngCO);
  }

  // Remove legacy split Dealer Lat / Lng and legacy Koordinat column (replaced by Koordinat_Serah_Terima)
  if (origKoorDealer !== -1) colsToDeleteOrig.push(origKoorDealer);
  if (origLatDealer !== -1) colsToDeleteOrig.push(origLatDealer);
  if (origLngDealer !== -1) colsToDeleteOrig.push(origLngDealer);

  if (preMergeUpdates.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: preMergeUpdates,
        }),
      }
    );
  }

  // Phase 2: Structural changes (delete legacy split cols, move Waktu_Serah_Terima after Koordinat_CheckOut, insert/move Koordinat_Serah_Terima after Waktu_Serah_Terima)
  const ensureTabInfo = async (): Promise<SheetTabInfo | undefined> => {
    if (!meta) {
      meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
    }
    return meta.sheets.find((s) => s.title === sheetTitle);
  };

  const requests: any[] = [];
  const headerKeysToWrite = new Set<string>();
  let gridColsDelta = 0;

  if (colsToDeleteOrig.length > 0) {
    const tabInfo = await ensureTabInfo();
    if (tabInfo) {
      const sortedDesc = Array.from(new Set(colsToDeleteOrig)).sort((a, b) => b - a);
      for (const delIdx of sortedDesc) {
        requests.push({
          deleteDimension: {
            range: {
              sheetId: tabInfo.sheetId,
              dimension: 'COLUMNS',
              startIndex: delIdx,
              endIndex: delIdx + 1,
            },
          },
        });
        gridColsDelta -= 1;
        simRaw.splice(delIdx, 1);
        simNorm.splice(delIdx, 1);
      }
    }
  }

  const appendMissingCol = (
    candidates: string[],
    headerLabel: string,
    normKey: string
  ) => {
    const idx = findColIndex(simNorm, ...candidates);
    if (idx === -1) {
      simRaw.push(headerLabel);
      simNorm.push(normKey);
      columnsAdded.push(headerLabel);
      headerKeysToWrite.add(normKey);
    }
  };

  if (ensureDepartureCols) {
    appendMissingCol(
      [
        'tgl_berangkat',
        'tanggal_berangkat',
        'tgl_check_out',
        'tgl_checkout',
        'tanggal_check_out',
        'departure_date',
      ],
      'Tgl_Berangkat',
      'tgl_berangkat'
    );
    appendMissingCol(
      [
        'waktu_berangkat',
        'jam_berangkat',
        'waktu_check_out',
        'waktu_checkout',
        'jam_check_out',
        'departure',
      ],
      'Waktu_Berangkat',
      'waktu_berangkat'
    );
  }

  appendMissingCol(
    [
      'koordinat_check_out',
      'koordinat_checkout',
      'lokasi_checkout',
      'gps_checkout',
      'koordinat_berangkat',
    ],
    'Koordinat_CheckOut',
    'koordinat_check_out'
  );

  const ensureGridCapacity = async (requiredCols: number) => {
    const tabInfo = await ensureTabInfo();
    if (!tabInfo) return;
    const initialGridCols = tabInfo.columnCount ?? rows[0].length;
    const effectiveGridCols = initialGridCols + gridColsDelta;
    if (requiredCols > effectiveGridCols) {
      const addLen = requiredCols - effectiveGridCols;
      requests.push({
        appendDimension: {
          sheetId: tabInfo.sheetId,
          dimension: 'COLUMNS',
          length: addLen,
        },
      });
      gridColsDelta += addLen;
    }
  };

  if (headerKeysToWrite.size > 0) {
    await ensureGridCapacity(simRaw.length);
  }

  const alignColumnAfter = async (
    anchorCandidates: string[],
    targetCandidates: string[],
    headerLabel: string,
    normKey: string
  ) => {
    const anchorIdx = findColIndex(simNorm, ...anchorCandidates);
    if (anchorIdx === -1) return;
    const existingIdx = findColIndex(simNorm, ...targetCandidates);
    const targetPos = anchorIdx + 1;

    if (existingIdx === -1) {
      if (targetPos < simRaw.length) {
        const tabInfo = await ensureTabInfo();
        if (tabInfo) {
          await ensureGridCapacity(targetPos + 1);
          requests.push({
            insertDimension: {
              range: {
                sheetId: tabInfo.sheetId,
                dimension: 'COLUMNS',
                startIndex: targetPos,
                endIndex: targetPos + 1,
              },
              inheritFromBefore: targetPos > 0,
            },
          });
          gridColsDelta += 1;
        }
      }
      simRaw.splice(targetPos, 0, headerLabel);
      simNorm.splice(targetPos, 0, normKey);
      columnsAdded.push(headerLabel);
      headerKeysToWrite.add(normKey);
      await ensureGridCapacity(simRaw.length);
    } else if (existingIdx !== targetPos) {
      const adjustedDest = targetPos > existingIdx ? targetPos - 1 : targetPos;
      if (adjustedDest !== existingIdx) {
        const tabInfo = await ensureTabInfo();
        if (tabInfo) {
          await ensureGridCapacity(Math.max(simRaw.length, targetPos));
          requests.push({
            moveDimension: {
              source: {
                sheetId: tabInfo.sheetId,
                dimension: 'COLUMNS',
                startIndex: existingIdx,
                endIndex: existingIdx + 1,
              },
              destinationIndex: targetPos,
            },
          });
          const [rawH] = simRaw.splice(existingIdx, 1);
          const [normH] = simNorm.splice(existingIdx, 1);
          simRaw.splice(adjustedDest, 0, rawH);
          simNorm.splice(adjustedDest, 0, normH);
        }
      }
    }
  };

  // Chain columns cleanly after Koordinat_CheckOut:
  // Foto_CheckOut -> Tgl_Serah_Terima -> Waktu_Serah_Terima -> Koordinat_Serah_Terima -> Waktu_Tempuh -> Nama_Penerima -> Jabatan_Penerima -> Catatan -> Foto_Serah_Terima
  await alignColumnAfter(
    [
      'koordinat_check_out',
      'koordinat_checkout',
      'lokasi_checkout',
      'gps_checkout',
      'koordinat_berangkat',
    ],
    ['foto_check_out', 'foto_checkout', 'photo_checkout', 'bukti_check_out', 'bukti_checkout'],
    'Foto_CheckOut',
    'foto_check_out'
  );
  await alignColumnAfter(
    ['foto_check_out', 'foto_checkout', 'photo_checkout', 'bukti_check_out', 'bukti_checkout'],
    [
      'tgl_serah_terima',
      'tanggal_serah_terima',
      'tgl_konfirmasi',
      'tanggal_konfirmasi',
      'tgl_terima',
      'tanggal_terima',
    ],
    'Tgl_Serah_Terima',
    'tgl_serah_terima'
  );
  await alignColumnAfter(
    [
      'tgl_serah_terima',
      'tanggal_serah_terima',
      'tgl_konfirmasi',
      'tanggal_konfirmasi',
      'tgl_terima',
      'tanggal_terima',
    ],
    [
      'waktu_serah_terima',
      'waktu_terima',
      'waktu_konfirmasi',
      'jam_serah_terima',
      'jam_terima',
    ],
    'Waktu_Serah_Terima',
    'waktu_serah_terima'
  );
  await alignColumnAfter(
    [
      'waktu_serah_terima',
      'waktu_terima',
      'waktu_konfirmasi',
      'jam_serah_terima',
      'jam_terima',
    ],
    [
      'koordinat_serah_terima',
      'koordinat_terima',
      'gps_serah_terima',
      'lokasi_serah_terima',
    ],
    'Koordinat_Serah_Terima',
    'koordinat_serah_terima'
  );
  await alignColumnAfter(
    [
      'koordinat_serah_terima',
      'koordinat_terima',
      'gps_serah_terima',
      'lokasi_serah_terima',
    ],
    ['waktu_tempuh', 'lead_time', 'leadtime', 'durasi'],
    'Waktu_Tempuh',
    'waktu_tempuh'
  );
  await alignColumnAfter(
    ['waktu_tempuh', 'lead_time', 'leadtime', 'durasi'],
    ['nama_penerima', 'penerima', 'pic_penerima'],
    'Nama_Penerima',
    'nama_penerima'
  );
  await alignColumnAfter(
    ['nama_penerima', 'penerima', 'pic_penerima'],
    ['jabatan_penerima', 'jabatan'],
    'Jabatan_Penerima',
    'jabatan_penerima'
  );
  await alignColumnAfter(
    ['jabatan_penerima', 'jabatan'],
    ['catatan', 'notes', 'keterangan'],
    'Catatan',
    'catatan'
  );
  await alignColumnAfter(
    ['catatan', 'notes', 'keterangan'],
    [
      'foto_serah_terima',
      'foto_terima',
      'foto_konfirmasi',
      'photo_handover',
      'bukti_serah_terima',
    ],
    'Foto_Serah_Terima',
    'foto_serah_terima'
  );

  // Final safety check on grid columnCount
  if (headerKeysToWrite.size > 0 || requests.length > 0) {
    await ensureGridCapacity(simRaw.length);
  }

  let structuralChanged = false;
  if (requests.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      }
    );
    structuralChanged = true;
  }

  if (headerKeysToWrite.size > 0) {
    const headerUpdates: { range: string; values: string[][] }[] = [];
    headerKeysToWrite.forEach((normKey) => {
      const finalIdx = simNorm.findIndex((h) => h === normKey);
      if (finalIdx !== -1) {
        headerUpdates.push({
          range: `${quoteSheetName(sheetTitle)}!${columnIndexToLetter(finalIdx)}1`,
          values: [[simRaw[finalIdx]]],
        });
      }
    });
    if (headerUpdates.length > 0) {
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          spreadsheetId
        )}/values:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            valueInputOption: 'USER_ENTERED',
            data: headerUpdates,
          }),
        }
      );
      structuralChanged = true;
    }
  }

  if (structuralChanged) {
    rows = await readSheetValues(accessToken, spreadsheetId, sheetTitle);
  }

  // Backfill blank Waktu_Tempuh for rows that already have Waktu_Berangkat & Waktu_Serah_Terima
  if (rows.length > 1) {
    const liveNorm = rows[0].map(normalizeHeader);
    const liveCol = (...c: string[]) => findColIndex(liveNorm, ...c);
    const lDepDate = liveCol(
      'tgl_berangkat',
      'tanggal_berangkat',
      'tgl_check_out',
      'tgl_checkout',
      'departure_date'
    );
    const lDepTime = liveCol(
      'waktu_berangkat',
      'jam_berangkat',
      'waktu_check_out',
      'waktu_checkout',
      'departure'
    );
    const lRecDate = liveCol(
      'tgl_serah_terima',
      'tanggal_serah_terima',
      'tgl_konfirmasi',
      'tanggal_konfirmasi',
      'tgl_terima',
      'tanggal_terima'
    );
    const lRecTime = liveCol(
      'waktu_serah_terima',
      'waktu_terima',
      'waktu_konfirmasi',
      'jam_serah_terima',
      'jam_terima'
    );
    const lTempuh = liveCol('waktu_tempuh', 'lead_time', 'leadtime', 'durasi');

    if (lDepTime !== -1 && lRecTime !== -1 && lTempuh !== -1) {
      const tempuhBackfills: { range: string; values: string[][] }[] = [];
      rows.forEach((r, i) => {
        if (i === 0) return;
        const depT = (r[lDepTime] || '').trim();
        const recT = (r[lRecTime] || '').trim();
        const curTempuh = (r[lTempuh] || '').trim();
        if (depT && depT !== '-' && recT && recT !== '-' && !curTempuh) {
          const calc = computeLeadTimeFromCheckout(
            lDepDate !== -1 ? r[lDepDate] : '',
            depT,
            lRecDate !== -1 ? r[lRecDate] : '',
            recT,
            ''
          );
          if (calc) {
            tempuhBackfills.push({
              range: `${quoteSheetName(sheetTitle)}!${columnIndexToLetter(lTempuh)}${i + 1}`,
              values: [[calc]],
            });
          }
        }
      });
      if (tempuhBackfills.length > 0) {
        await googleFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
            spreadsheetId
          )}/values:batchUpdate`,
          accessToken,
          {
            method: 'POST',
            body: JSON.stringify({
              valueInputOption: 'USER_ENTERED',
              data: tempuhBackfills,
            }),
          }
        );
        rows = await readSheetValues(accessToken, spreadsheetId, sheetTitle);
      }
    }
  }

  return { rows, meta, columnsAdded };
}

export async function mergeLogSheetIntoTripSheet(
  accessToken: string,
  config: SheetConnectionConfig,
  legacyLogSheetTitle?: string
): Promise<{
  columnsAdded: string[];
  backfilledRows: number;
  backfilledCells: number;
}> {
  if (!config.spreadsheetId || !config.jadwalSheet) {
    return { columnsAdded: [], backfilledRows: 0, backfilledCells: 0 };
  }

  const rawRows = await readTripSheetValues(accessToken, config.spreadsheetId, config.jadwalSheet);
  if (rawRows.length === 0) {
    return { columnsAdded: [], backfilledRows: 0, backfilledCells: 0 };
  }

  const aligned = await alignTripSheetColumns({
    accessToken,
    spreadsheetId: config.spreadsheetId,
    sheetTitle: config.jadwalSheet,
    rows: rawRows,
    ensureDepartureCols: true,
  });

  const rows = aligned.rows;
  const columnsAdded = [...aligned.columnsAdded];
  const sourceLogTab = (legacyLogSheetTitle || config.logSheet || '').trim();

  if (!sourceLogTab || sourceLogTab === config.jadwalSheet || rows.length < 2) {
    return { columnsAdded, backfilledRows: 0, backfilledCells: 0 };
  }

  const logRows = await readSheetValues(accessToken, config.spreadsheetId, sourceLogTab).catch(
    () => [] as string[][]
  );
  if (logRows.length < 2) {
    return { columnsAdded, backfilledRows: 0, backfilledCells: 0 };
  }

  const lHeaders = logRows[0].map(normalizeHeader);
  const lCol = (...c: string[]) => findColIndex(lHeaders, ...c);
  const lSJ = lCol('no_surat_jalan', 'surat_jalan', 'no_sj', 'no_do', 'sj');
  const lTrip = lCol('trip_code', 'kode_trip');
  const lDealerCode = lCol('kode_dealer', 'dealer_code');
  const lDate = lCol(
    'tgl_konfirmasi',
    'tanggal_konfirmasi',
    'tgl_serah_terima',
    'tanggal_serah_terima',
    'tgl_terima',
    'tanggal_terima',
    'tanggal',
    'tgl',
    'date'
  );
  const lTime = lCol(
    'waktu_konfirmasi',
    'jam_konfirmasi',
    'waktu_serah_terima',
    'waktu_terima',
    'jam_terima',
    'waktu',
    'jam',
    'time'
  );
  const lRecipient = lCol('nama_penerima', 'penerima', 'pic_penerima');
  const lRole = lCol('jabatan_penerima', 'jabatan');
  const lCoord = lCol('koordinat_gps', 'koordinat_serah_terima', 'koordinat', 'gps', 'lokasi');
  const lNotes = lCol('catatan', 'notes', 'keterangan');

  interface LegacyLogEntry {
    date: string;
    time: string;
    recipient: string;
    role: string;
    coord: string;
    notes: string;
  }

  const bySJ = new Map<string, LegacyLogEntry>();
  const byTripDealer = new Map<string, LegacyLogEntry>();

  logRows.slice(1).forEach((r) => {
    const sjVal = lSJ !== -1 ? (r[lSJ] || '').trim().toLowerCase() : '';
    const tripVal = lTrip !== -1 ? (r[lTrip] || '').trim().toLowerCase() : '';
    const dVal = lDealerCode !== -1 ? (r[lDealerCode] || '').trim().toLowerCase() : '';

    const entry: LegacyLogEntry = {
      date: lDate !== -1 ? (r[lDate] || '').trim() : '',
      time: lTime !== -1 ? (r[lTime] || '').trim() : '',
      recipient: lRecipient !== -1 ? (r[lRecipient] || '').trim() : '',
      role: lRole !== -1 ? (r[lRole] || '').trim() : '',
      coord: lCoord !== -1 ? (r[lCoord] || '').trim() : '',
      notes: lNotes !== -1 ? (r[lNotes] || '').trim() : '',
    };

    if (sjVal && sjVal !== '-') {
      bySJ.set(sjVal, entry);
    }
    if (tripVal && dVal) {
      byTripDealer.set(`${tripVal}::${dVal}`, entry);
    }
  });

  const tHeaders = rows[0].map(normalizeHeader);
  const tCol = (...c: string[]) => findColIndex(tHeaders, ...c);
  const tSJ = tCol('no_surat_jalan', 'surat_jalan', 'no_sj', 'no_do', 'sj');
  const tTrip = tCol('trip_code', 'kode_trip');
  const tDealerCode = tCol('kode_dealer', 'dealer_code');
  const tDepDate = tCol(
    'tgl_berangkat',
    'tanggal_berangkat',
    'tgl_check_out',
    'tgl_checkout',
    'departure_date'
  );
  const tDepTime = tCol(
    'waktu_berangkat',
    'jam_berangkat',
    'waktu_check_out',
    'waktu_checkout',
    'departure'
  );
  const tRecDate = tCol(
    'tgl_serah_terima',
    'tanggal_serah_terima',
    'tgl_konfirmasi',
    'tanggal_konfirmasi',
    'tgl_terima',
    'tanggal_terima'
  );
  const tRecTime = tCol(
    'waktu_serah_terima',
    'waktu_terima',
    'waktu_konfirmasi',
    'jam_serah_terima',
    'jam_terima'
  );
  const tCoord = tCol(
    'koordinat_serah_terima',
    'koordinat_terima',
    'gps_serah_terima',
    'lokasi_serah_terima'
  );
  const tTempuh = tCol('waktu_tempuh', 'lead_time', 'leadtime', 'durasi');
  const tRecipient = tCol('nama_penerima', 'penerima', 'pic_penerima');
  const tRole = tCol('jabatan_penerima', 'jabatan');
  const tNotes = tCol('catatan', 'notes', 'keterangan');

  const updates: { range: string; values: string[][] }[] = [];
  let backfilledRows = 0;

  rows.forEach((r, i) => {
    if (i === 0) return;
    const rowSJ = tSJ !== -1 ? (r[tSJ] || '').trim().toLowerCase() : '';
    const rowTrip = tTrip !== -1 ? (r[tTrip] || '').trim().toLowerCase() : '';
    const rowDealer = tDealerCode !== -1 ? (r[tDealerCode] || '').trim().toLowerCase() : '';

    const match =
      (rowSJ && bySJ.get(rowSJ)) ||
      (rowTrip && rowDealer ? byTripDealer.get(`${rowTrip}::${rowDealer}`) : undefined);
    if (!match) return;

    const sheetRowNum = i + 1;
    let rowModified = false;

    const fillIfBlank = (colIdx: number, val: string) => {
      if (colIdx !== -1 && val && !(r[colIdx] || '').trim()) {
        updates.push({
          range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(colIdx)}${sheetRowNum}`,
          values: [[val]],
        });
        rowModified = true;
      }
    };

    fillIfBlank(tRecDate, match.date);
    fillIfBlank(tRecTime, match.time);
    fillIfBlank(tCoord, match.coord);
    fillIfBlank(tRecipient, match.recipient);
    fillIfBlank(tRole, match.role);
    fillIfBlank(tNotes, match.notes);

    const effDepDate = tDepDate !== -1 ? (r[tDepDate] || '').trim() : '';
    const effDepTime = tDepTime !== -1 ? (r[tDepTime] || '').trim() : '';
    const effRecDate = (tRecDate !== -1 ? (r[tRecDate] || '').trim() : '') || match.date;
    const effRecTime = (tRecTime !== -1 ? (r[tRecTime] || '').trim() : '') || match.time;
    if (tTempuh !== -1 && !(r[tTempuh] || '').trim() && effDepTime && effRecTime) {
      const calcLead = computeLeadTimeFromCheckout(effDepDate, effDepTime, effRecDate, effRecTime, '');
      if (calcLead) {
        fillIfBlank(tTempuh, calcLead);
      }
    }

    if (rowModified) {
      backfilledRows++;
    }
  });

  if (updates.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        config.spreadsheetId
      )}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: updates,
        }),
      }
    );
  }

  return {
    columnsAdded,
    backfilledRows,
    backfilledCells: updates.length,
  };
}

export async function updateStopStatusAndLogInSheet(
  accessToken: string,
  config: SheetConnectionConfig,
  trip: DeliveryTrip,
  dealerStop: DealerStop,
  confirmation: HandoverConfirmation
): Promise<{
  statusUpdated: boolean;
  logAppended: boolean;
  resolvedSuratJalanSheet?: string;
  uploadedPhotoUrl?: string;
  photoUploadWarning?: string;
}> {
  let statusUpdated = false;
  let sharedMeta: SpreadsheetMetadata | undefined;
  let uploadedPhoto: { fileId: string; viewUrl: string; imageUrl: string } | null = null;
  let photoUploadWarning: string | undefined;

  const receiveDate = extractReceiveDate(confirmation);
  const receiveTime = confirmation.confirmedTime;
  const handoverCoordVal = `${confirmation.gpsTag.latitude}, ${confirmation.gpsTag.longitude}`;
  let leadTime = computeLeadTimeFromCheckout(
    trip.originDepo.departureDate,
    trip.originDepo.departureTime,
    receiveDate,
    receiveTime,
    dealerStop.travelDurationFromDepo
  );

  // Upload handover photo to Google Drive first if provided
  if (confirmation.photoEvidenceUrl) {
    try {
      const safeTime = receiveTime.replace(/[:\s]+/g, '-');
      const safeSJ = (dealerStop.suratJalanNo || dealerStop.dealerCode || 'SJ').replace(
        /[^a-zA-Z0-9_-]+/g,
        '_'
      );
      uploadedPhoto = await uploadPhotoToGoogleDrive(
        accessToken,
        confirmation.photoEvidenceUrl,
        `SerahTerima_${safeSJ}_${receiveDate}_${safeTime}.jpg`,
        { webAppUrl: config.photoUploadWebAppUrl }
      );
    } catch (err) {
      if (err instanceof GoogleAuthExpiredError || err instanceof GoogleDrivePermissionError) {
        throw err;
      }
      photoUploadWarning =
        err instanceof Error ? err.message : 'Foto gagal diunggah ke Google Drive.';
    }
  }

  // 1. Align merged Trip columns & write all handover + photo fields into Trip sheet
  if (config.jadwalSheet) {
    const rawRows = await readSheetValues(accessToken, config.spreadsheetId, config.jadwalSheet);
    if (rawRows.length > 0) {
      const aligned = await alignTripSheetColumns({
        accessToken,
        spreadsheetId: config.spreadsheetId,
        sheetTitle: config.jadwalSheet,
        rows: rawRows,
        cachedMeta: sharedMeta,
        ensureDepartureCols: false,
      });
      const rows = aligned.rows;
      sharedMeta = aligned.meta;
      if (!sharedMeta) {
        sharedMeta = await getSpreadsheetMetadata(accessToken, config.spreadsheetId).catch(
          () => undefined
        );
      }

      const headers = rows[0].map(normalizeHeader);
      const col = (...candidates: string[]) => findColIndex(headers, ...candidates);
      const idxSJ = col('no_surat_jalan', 'surat_jalan', 'no_sj', 'no_do');
      const idxDepartureDate = col(
        'tgl_berangkat',
        'tanggal_berangkat',
        'tgl_check_out',
        'tgl_checkout',
        'departure_date'
      );
      const idxDeparture = col(
        'waktu_berangkat',
        'jam_berangkat',
        'waktu_check_out',
        'waktu_checkout',
        'departure'
      );
      const idxStatus = col('status', 'status_pengiriman');
      const idxReceiveDate = col(
        'tgl_serah_terima',
        'tanggal_serah_terima',
        'tgl_konfirmasi',
        'tanggal_konfirmasi',
        'tgl_terima',
        'tanggal_terima'
      );
      const idxTime = col(
        'waktu_serah_terima',
        'waktu_terima',
        'waktu_konfirmasi',
        'jam_serah_terima',
        'jam_terima'
      );
      const idxHandoverCoord = col(
        'koordinat_serah_terima',
        'koordinat_terima',
        'gps_serah_terima',
        'lokasi_serah_terima'
      );
      const idxLeadTime = col('waktu_tempuh', 'lead_time', 'leadtime', 'durasi');
      const idxRecipientName = col('nama_penerima', 'penerima', 'pic_penerima');
      const idxRecipientRole = col('jabatan_penerima', 'jabatan');
      const idxNotes = col('catatan', 'notes', 'keterangan');
      const idxHandoverPhoto = col(
        'foto_serah_terima',
        'foto_terima',
        'foto_konfirmasi',
        'photo_handover',
        'bukti_serah_terima'
      );

      if (idxSJ !== -1 && idxStatus !== -1) {
        const targetRowIdx = rows.findIndex(
          (r, i) =>
            i > 0 &&
            (r[idxSJ] || '').trim().toLowerCase() === dealerStop.suratJalanNo.trim().toLowerCase()
        );

        if (targetRowIdx !== -1) {
          const sheetRowNum = targetRowIdx + 1;
          const rowDepDate =
            trip.originDepo.departureDate ||
            (idxDepartureDate !== -1 ? rows[targetRowIdx][idxDepartureDate] : '');
          const rowDepTime =
            trip.originDepo.departureTime && trip.originDepo.departureTime !== '-'
              ? trip.originDepo.departureTime
              : idxDeparture !== -1
              ? rows[targetRowIdx][idxDeparture]
              : '';
          leadTime =
            computeLeadTimeFromCheckout(
              rowDepDate,
              rowDepTime,
              receiveDate,
              receiveTime,
              dealerStop.travelDurationFromDepo
            ) || leadTime;

          const updates: { range: string; values: string[][] }[] = [
            {
              range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
                idxStatus
              )}${sheetRowNum}`,
              values: [['Selesai']],
            },
          ];

          const pushField = (colIdx: number, val: string) => {
            if (colIdx !== -1) {
              updates.push({
                range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
                  colIdx
                )}${sheetRowNum}`,
                values: [[val]],
              });
            }
          };

          pushField(idxReceiveDate, receiveDate);
          pushField(idxTime, receiveTime);
          pushField(idxHandoverCoord, handoverCoordVal);
          if (leadTime) {
            pushField(idxLeadTime, leadTime);
          }
          pushField(idxRecipientName, confirmation.recipientName || '');
          pushField(idxRecipientRole, confirmation.recipientRole || '');
          pushField(idxNotes, confirmation.notes || '');

          const handoverPhotoCell = uploadedPhoto
            ? buildSheetPhotoCellValue(uploadedPhoto.viewUrl, uploadedPhoto.imageUrl, sharedMeta?.locale)
            : '';
          if (handoverPhotoCell && idxHandoverPhoto !== -1) {
            pushField(idxHandoverPhoto, handoverPhotoCell);
          }

          await googleFetch(
            `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
              config.spreadsheetId
            )}/values:batchUpdate`,
            accessToken,
            {
              method: 'POST',
              body: JSON.stringify({
                valueInputOption: 'USER_ENTERED',
                data: updates,
              }),
            }
          );

          statusUpdated = true;
        }
      }
    }
  }

  // 2. Resolve & update Surat Jalan tab (Tgl Surat Jalan, Tgl Check Out, Waktu Check Out, Tgl Terima, Waktu Terima, Lead Time, Status)
  const { title: resolvedSJTitle, meta: resolvedMeta } = await resolveSuratJalanSheetTitle(
    accessToken,
    config
  );
  if (resolvedMeta && !sharedMeta) sharedMeta = resolvedMeta;
  if (resolvedSJTitle) {
    const sjColsAdded: string[] = [];
    const sjDone = await syncStopsToSuratJalanTab({
      accessToken,
      spreadsheetId: config.spreadsheetId,
      sjSheetTitle: resolvedSJTitle,
      trip,
      targetStops: [dealerStop],
      mode: 'handover',
      departureDate: trip.originDepo.departureDate,
      departureTime: trip.originDepo.departureTime,
      receiveDate,
      receiveTime,
      leadTime,
      columnsAdded: sjColsAdded,
      cachedMeta: sharedMeta,
    });
    if (sjDone) statusUpdated = true;
  }

  return {
    statusUpdated,
    logAppended: false,
    resolvedSuratJalanSheet: resolvedSJTitle,
    uploadedPhotoUrl: uploadedPhoto?.imageUrl,
    photoUploadWarning,
  };
}

export async function updateWarehouseCheckoutInSheet(
  accessToken: string,
  config: SheetConnectionConfig,
  trip: DeliveryTrip,
  departureDate: string,
  departureTime: string,
  checkoutLocation: GeotagInfo,
  checkoutPhotoUrl?: string
): Promise<{
  updatedRows: number;
  columnsAdded: string[];
  resolvedSuratJalanSheet?: string;
  resolvedDealerSheet?: string;
  uploadedPhotoUrl?: string;
  photoUploadWarning?: string;
}> {
  if (!config.jadwalSheet || !config.spreadsheetId) {
    return { updatedRows: 0, columnsAdded: [] };
  }

  let uploadedPhoto: { fileId: string; viewUrl: string; imageUrl: string } | null = null;
  let photoUploadWarning: string | undefined;
  if (checkoutPhotoUrl) {
    try {
      const safePlate = (trip.vehiclePlate || trip.tripCode || 'Armada').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const safeTime = departureTime.replace(/[:\s]+/g, '-');
      uploadedPhoto = await uploadPhotoToGoogleDrive(
        accessToken,
        checkoutPhotoUrl,
        `CheckOut_${safePlate}_${departureDate}_${safeTime}.jpg`,
        { webAppUrl: config.photoUploadWebAppUrl }
      );
    } catch (err) {
      if (err instanceof GoogleAuthExpiredError || err instanceof GoogleDrivePermissionError) {
        throw err;
      }
      photoUploadWarning =
        err instanceof Error ? err.message : 'Foto gagal diunggah ke Google Drive.';
    }
  }

  const rawRows = await readSheetValues(accessToken, config.spreadsheetId, config.jadwalSheet);
  if (rawRows.length < 1) {
    return {
      updatedRows: 0,
      columnsAdded: [],
      uploadedPhotoUrl: uploadedPhoto?.imageUrl,
      photoUploadWarning,
    };
  }

  let rows = rawRows;
  let resolvedMeta: SpreadsheetMetadata | undefined;
  const columnsAdded: string[] = [];

  try {
    const aligned = await alignTripSheetColumns({
      accessToken,
      spreadsheetId: config.spreadsheetId,
      sheetTitle: config.jadwalSheet,
      rows: rawRows,
      ensureDepartureCols: true,
    });
    rows = aligned.rows;
    resolvedMeta = aligned.meta;
    columnsAdded.push(...aligned.columnsAdded);
  } catch {
    // Fallback without structural column moves if sheet has merged headers/protected ranges:
    // only append truly missing checkout columns at the end of header row.
    const fallbackHeaders = [...rawRows[0]];
    const fallbackNorm = fallbackHeaders.map(normalizeHeader);
    const missingAppend: { label: string; norm: string }[] = [];
    if (
      findColIndex(
        fallbackNorm,
        'tgl_berangkat',
        'tanggal_berangkat',
        'tgl_check_out',
        'tgl_checkout',
        'tanggal_check_out',
        'tanggal_checkout',
        'departure_date'
      ) === -1
    ) {
      missingAppend.push({ label: 'Tgl_Berangkat', norm: 'tgl_berangkat' });
    }
    if (
      findColIndex(
        fallbackNorm,
        'waktu_berangkat',
        'jam_berangkat',
        'waktu_check_out',
        'waktu_checkout',
        'jam_check_out',
        'jam_checkout',
        'departure'
      ) === -1
    ) {
      missingAppend.push({ label: 'Waktu_Berangkat', norm: 'waktu_berangkat' });
    }
    if (
      findColIndex(
        fallbackNorm,
        'koordinat_check_out',
        'koordinat_checkout',
        'lokasi_checkout',
        'gps_checkout',
        'koordinat_berangkat',
        'lokasi_berangkat',
        'koordinat_gudang'
      ) === -1
    ) {
      missingAppend.push({ label: 'Koordinat_CheckOut', norm: 'koordinat_check_out' });
    }
    if (
      findColIndex(
        fallbackNorm,
        'foto_check_out',
        'foto_checkout',
        'photo_checkout',
        'photo_check_out',
        'bukti_check_out',
        'bukti_checkout',
        'foto_berangkat'
      ) === -1
    ) {
      missingAppend.push({ label: 'Foto_CheckOut', norm: 'foto_check_out' });
    }

    if (missingAppend.length > 0) {
      resolvedMeta = await getSpreadsheetMetadata(accessToken, config.spreadsheetId).catch(
        () => undefined
      );
      const tabInfo = resolvedMeta?.sheets.find((s) => s.title === config.jadwalSheet);
      const startColIdx = fallbackHeaders.length;
      const neededTotalCols = startColIdx + missingAppend.length;
      if (tabInfo && neededTotalCols > (tabInfo.columnCount ?? startColIdx)) {
        await googleFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
            config.spreadsheetId
          )}:batchUpdate`,
          accessToken,
          {
            method: 'POST',
            body: JSON.stringify({
              requests: [
                {
                  appendDimension: {
                    sheetId: tabInfo.sheetId,
                    dimension: 'COLUMNS',
                    length: neededTotalCols - (tabInfo.columnCount ?? startColIdx),
                  },
                },
              ],
            }),
          }
        ).catch(() => {});
      }
      const headerWrites = missingAppend.map((item, offset) => {
        columnsAdded.push(item.label);
        fallbackHeaders.push(item.label);
        return {
          range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(startColIdx + offset)}1`,
          values: [[item.label]],
        };
      });
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          config.spreadsheetId
        )}/values:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            valueInputOption: 'USER_ENTERED',
            data: headerWrites,
          }),
        }
      );
      rows = [fallbackHeaders, ...rawRows.slice(1)];
    }
  }

  if (!resolvedMeta) {
    resolvedMeta = await getSpreadsheetMetadata(accessToken, config.spreadsheetId).catch(
      () => undefined
    );
  }

  const headers = rows[0].map(normalizeHeader);
  const col = (...candidates: string[]) => findColIndex(headers, ...candidates);

  const idxDepartureDate = col(
    'tgl_berangkat',
    'tanggal_berangkat',
    'tgl_check_out',
    'tgl_checkout',
    'tanggal_check_out',
    'tanggal_checkout',
    'departure_date'
  );
  const idxDeparture = col(
    'waktu_berangkat',
    'jam_berangkat',
    'waktu_check_out',
    'waktu_checkout',
    'jam_check_out',
    'jam_checkout',
    'departure'
  );
  const idxKoordinatCheckout = col(
    'koordinat_check_out',
    'koordinat_checkout',
    'lokasi_checkout',
    'gps_checkout',
    'koordinat_berangkat',
    'lokasi_berangkat',
    'koordinat_gudang'
  );
  const idxFotoCheckout = col(
    'foto_check_out',
    'foto_checkout',
    'photo_checkout',
    'photo_check_out',
    'bukti_check_out',
    'bukti_checkout',
    'foto_berangkat'
  );

  const idxSJ = col('no_surat_jalan', 'surat_jalan', 'no_sj', 'no_do', 'do');
  const idxPlate = col('no_pol', 'plat', 'plate', 'nopol');
  const idxDriver = col('nama_driver', 'driver');
  const idxStatus = col('status', 'status_pengiriman');
  const idxTripCode = col('trip_code', 'kode_trip', 'no_trip', 'id_trip', 'trip_id', 'trip');
  const idxKodeDealer = col('kode_dealer', 'dealer_code');
  const idxNamaDealer = col('nama_dealer', 'dealer_name', 'dealer');
  const idxEta = findEtaColIndex(headers);

  const resolvedDealerTitle =
    config.dealerSheet ||
    resolvedMeta?.sheets.find(
      (s) =>
        s.title !== config.jadwalSheet &&
        s.title !== config.suratJalanSheet &&
        ['master_dealer', 'master dealer', 'masterdealer', 'daftar_dealer', 'dealer_master'].some(
          (k) => s.title.toLowerCase().includes(k)
        )
    )?.title;

  let masterDealerKeyColLetter = '';
  let masterDealerTravelColLetter = '';
  let masterDealerUsesCode = true;
  let parsedMasterDealers: ReturnType<typeof parseMasterDealerRows> | null = null;
  if (resolvedDealerTitle && idxEta !== -1 && idxDeparture !== -1) {
    const dRows = await readSheetValues(
      accessToken,
      config.spreadsheetId,
      resolvedDealerTitle
    ).catch(() => [] as string[][]);
    if (dRows.length > 0) {
      parsedMasterDealers = parseMasterDealerRows(dRows);
      const dh = dRows[0].map(normalizeHeader);
      const dCode = findColIndex(dh, 'kode_dealer', 'dealer_code', 'kode');
      const dName = findColIndex(dh, 'nama_dealer', 'dealer_name', 'dealer', 'nama');
      const dTravel = findColIndex(
        dh,
        'waktu_tempuh_standar',
        'waktu_tempuh',
        'standar_waktu_tempuh',
        'durasi_standar',
        'lead_time_standar',
        'travel_time',
        'standar_waktu',
        'durasi',
        'lead_time',
        'estimasi_waktu'
      );
      if (dTravel !== -1 && (dCode !== -1 || dName !== -1)) {
        masterDealerTravelColLetter = columnIndexToLetter(dTravel);
        if (dCode !== -1 && idxKodeDealer !== -1) {
          masterDealerKeyColLetter = columnIndexToLetter(dCode);
          masterDealerUsesCode = true;
        } else if (dName !== -1 && idxNamaDealer !== -1) {
          masterDealerKeyColLetter = columnIndexToLetter(dName);
          masterDealerUsesCode = false;
        }
      }
    }
  }

  const tripSJSet = new Set(
    trip.stops
      .map((s) => s.suratJalanNo.trim().toLowerCase())
      .filter((sj) => sj && sj !== '-')
  );
  const stopDurationBySJ = new Map<string, string>();
  const stopDurationByCode = new Map<string, string>();
  const stopDurationByName = new Map<string, string>();
  trip.stops.forEach((s) => {
    if (!s.standardTravelDuration) return;
    if (s.suratJalanNo && s.suratJalanNo !== '-') {
      stopDurationBySJ.set(s.suratJalanNo.trim().toLowerCase(), s.standardTravelDuration);
    }
    if (s.dealerCode && s.dealerCode !== '-') {
      stopDurationByCode.set(s.dealerCode.trim().toLowerCase(), s.standardTravelDuration);
    }
    if (s.dealerName && s.dealerName !== '-') {
      stopDurationByName.set(s.dealerName.trim().toLowerCase(), s.standardTravelDuration);
    }
  });

  const tripPlate = trip.vehiclePlate.trim().toLowerCase();
  const tripDriver = trip.driverName.trim().toLowerCase();
  const tripCodeFilter =
    trip.tripCode && trip.tripCode !== '-' ? trip.tripCode.trim().toLowerCase() : '';

  const matchedIndices: number[] = [];
  rows.forEach((r, i) => {
    if (i === 0) return;
    const rowSJ = idxSJ !== -1 ? (r[idxSJ] || '').trim().toLowerCase() : '';
    const rowPlate = idxPlate !== -1 ? (r[idxPlate] || '').trim().toLowerCase() : '';
    const rowDriver = idxDriver !== -1 ? (r[idxDriver] || '').trim().toLowerCase() : '';
    const rowTripCode = idxTripCode !== -1 ? (r[idxTripCode] || '').trim().toLowerCase() : '';

    const matchesSJ = tripSJSet.size > 0 && !!rowSJ && tripSJSet.has(rowSJ);
    const matchesTripCode = !!tripCodeFilter && idxTripCode !== -1 && rowTripCode === tripCodeFilter;
    const matchesPlate = !!tripPlate && tripPlate !== '-' && rowPlate === tripPlate;
    const matchesDriver = !!tripDriver && tripDriver !== '-' && rowDriver === tripDriver;

    if (tripCodeFilter && idxTripCode !== -1 && rowTripCode) {
      if (matchesTripCode) {
        matchedIndices.push(i);
      }
      return;
    }

    if (matchesSJ || matchesTripCode) {
      matchedIndices.push(i);
      return;
    }

    if ((idxSJ === -1 || !rowSJ || tripSJSet.size === 0) && (matchesPlate || matchesDriver)) {
      matchedIndices.push(i);
    }
  });

  // Fallback pass if strict matching returned 0 rows (e.g. Trip sheet only matches by Plate/Driver)
  if (matchedIndices.length === 0) {
    rows.forEach((r, i) => {
      if (i === 0) return;
      const rowPlate = idxPlate !== -1 ? (r[idxPlate] || '').trim().toLowerCase() : '';
      const rowDriver = idxDriver !== -1 ? (r[idxDriver] || '').trim().toLowerCase() : '';
      const matchesPlate = !!tripPlate && tripPlate !== '-' && rowPlate === tripPlate;
      const matchesDriver = !!tripDriver && tripDriver !== '-' && rowDriver === tripDriver;
      if (matchesPlate || (!tripPlate || tripPlate === '-' ? matchesDriver : false)) {
        matchedIndices.push(i);
      }
    });
  }

  let matchedRowCount = 0;
  let firstPendingStatusUpdated = false;
  const singleCoordVal = `${checkoutLocation.latitude}, ${checkoutLocation.longitude}`;
  const checkoutPhotoCell = uploadedPhoto
    ? buildSheetPhotoCellValue(uploadedPhoto.viewUrl, uploadedPhoto.imageUrl, resolvedMeta?.locale)
    : '';
  const updates: { range: string; values: string[][] }[] = [];

  matchedIndices.forEach((i) => {
    const r = rows[i];
    matchedRowCount++;
    const sheetRowNum = i + 1;

    if (idxDepartureDate !== -1) {
      updates.push({
        range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
          idxDepartureDate
        )}${sheetRowNum}`,
        values: [[departureDate]],
      });
    }
    if (idxDeparture !== -1) {
      updates.push({
        range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
          idxDeparture
        )}${sheetRowNum}`,
        values: [[departureTime]],
      });
    }
    if (idxKoordinatCheckout !== -1) {
      updates.push({
        range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
          idxKoordinatCheckout
        )}${sheetRowNum}`,
        values: [[singleCoordVal]],
      });
    }
    if (idxFotoCheckout !== -1 && checkoutPhotoCell) {
      updates.push({
        range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
          idxFotoCheckout
        )}${sheetRowNum}`,
        values: [[checkoutPhotoCell]],
      });
    }

    if (idxEta !== -1 && idxDeparture !== -1) {
      const rowCode = idxKodeDealer !== -1 ? (r[idxKodeDealer] || '').trim() : '';
      const rowName = idxNamaDealer !== -1 ? (r[idxNamaDealer] || '').trim() : '';
      const rowSJ = idxSJ !== -1 ? (r[idxSJ] || '').trim().toLowerCase() : '';
      const masterRecord =
        (rowCode ? parsedMasterDealers?.byCode.get(rowCode.toLowerCase()) : undefined) ||
        (rowName ? parsedMasterDealers?.byName.get(rowName.toLowerCase()) : undefined);

      const tripKeyColIdx = masterDealerUsesCode ? idxKodeDealer : idxNamaDealer;
      const canWriteMasterFormula =
        Boolean(resolvedDealerTitle) &&
        Boolean(masterDealerKeyColLetter) &&
        Boolean(masterDealerTravelColLetter) &&
        tripKeyColIdx !== -1 &&
        Boolean(masterRecord?.standardTravelTime);

      if (canWriteMasterFormula && resolvedDealerTitle) {
        const formula = buildTripEtaFormula({
          rowNumber: sheetRowNum,
          departureTimeColLetter: columnIndexToLetter(idxDeparture),
          dealerKeyColLetter: columnIndexToLetter(tripKeyColIdx),
          dealerSheetTitle: resolvedDealerTitle,
          masterKeyColLetter: masterDealerKeyColLetter,
          masterTravelTimeColLetter: masterDealerTravelColLetter,
          locale: resolvedMeta?.locale,
        });
        updates.push({
          range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
            idxEta
          )}${sheetRowNum}`,
          values: [[formula]],
        });
      } else {
        const fallbackTravel =
          masterRecord?.standardTravelTime ||
          (rowSJ ? stopDurationBySJ.get(rowSJ) : undefined) ||
          (rowCode ? stopDurationByCode.get(rowCode.toLowerCase()) : undefined) ||
          (rowName ? stopDurationByName.get(rowName.toLowerCase()) : undefined);
        const computedEta = computeEtaTime(departureTime, fallbackTravel);
        if (computedEta) {
          updates.push({
            range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
              idxEta
            )}${sheetRowNum}`,
            values: [[computedEta]],
          });
        } else if (
          resolvedDealerTitle &&
          masterDealerKeyColLetter &&
          masterDealerTravelColLetter &&
          tripKeyColIdx !== -1
        ) {
          const formula = buildTripEtaFormula({
            rowNumber: sheetRowNum,
            departureTimeColLetter: columnIndexToLetter(idxDeparture),
            dealerKeyColLetter: columnIndexToLetter(tripKeyColIdx),
            dealerSheetTitle: resolvedDealerTitle,
            masterKeyColLetter: masterDealerKeyColLetter,
            masterTravelTimeColLetter: masterDealerTravelColLetter,
            locale: resolvedMeta?.locale,
          });
          updates.push({
            range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
              idxEta
            )}${sheetRowNum}`,
            values: [[formula]],
          });
        }
      }
    }

    if (idxStatus !== -1 && !firstPendingStatusUpdated) {
      const currentStatus = (r[idxStatus] || '').trim().toLowerCase();
      if (!currentStatus || currentStatus.includes('menunggu') || currentStatus === 'pending') {
        updates.push({
          range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
            idxStatus
          )}${sheetRowNum}`,
          values: [['Dalam Perjalanan']],
        });
        firstPendingStatusUpdated = true;
      }
    }
  });

  if (updates.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        config.spreadsheetId
      )}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: updates,
        }),
      }
    );
  }

  let resolvedSJTitle: string | undefined;
  try {
    const sjResolved = await resolveSuratJalanSheetTitle(accessToken, config);
    resolvedSJTitle = sjResolved.title;
    if (sjResolved.meta && !resolvedMeta) resolvedMeta = sjResolved.meta;

    // Ensure & populate Surat Jalan tab columns and rows on Check Out
    if (resolvedSJTitle && trip.stops.length > 0) {
      await syncStopsToSuratJalanTab({
        accessToken,
        spreadsheetId: config.spreadsheetId,
        sjSheetTitle: resolvedSJTitle,
        trip,
        targetStops: trip.stops,
        mode: 'checkout',
        departureDate,
        departureTime,
        columnsAdded,
        cachedMeta: resolvedMeta,
      });
    }
  } catch (err) {
    if (err instanceof GoogleAuthExpiredError) {
      throw err;
    }
  }

  return {
    updatedRows: matchedRowCount,
    columnsAdded,
    resolvedSuratJalanSheet: resolvedSJTitle,
    resolvedDealerSheet: resolvedDealerTitle,
    uploadedPhotoUrl: uploadedPhoto?.imageUrl,
    photoUploadWarning,
  };
}

export async function resetTripStatusesInSheet(
  accessToken: string,
  config: SheetConnectionConfig,
  vehiclePlateFilter?: string,
  driverNameFilter?: string,
  suratJalanNos?: string[],
  tripCodeFilter?: string
): Promise<{ resetRows: number }> {
  if (!config.jadwalSheet || !config.spreadsheetId) {
    return { resetRows: 0 };
  }

  const rows = await readSheetValues(accessToken, config.spreadsheetId, config.jadwalSheet);
  if (rows.length < 2) {
    return { resetRows: 0 };
  }

  const headers = rows[0].map(normalizeHeader);
  const col = (...candidates: string[]) => findColIndex(headers, ...candidates);

  const idxSJ = col('no_surat_jalan', 'surat_jalan', 'no_sj', 'no_do');
  const idxTripCode = col('trip_code', 'kode_trip');
  const idxPlate = col('no_pol', 'plat', 'plate', 'nopol');
  const idxDriver = col('nama_driver', 'driver');
  const idxDepartureDate = col(
    'tgl_berangkat',
    'tanggal_berangkat',
    'tgl_check_out',
    'tgl_checkout',
    'departure_date'
  );
  const idxDeparture = col(
    'waktu_berangkat',
    'jam_berangkat',
    'waktu_check_out',
    'waktu_checkout',
    'departure'
  );
  const idxKoordinatCheckout = col(
    'koordinat_check_out',
    'koordinat_checkout',
    'lokasi_checkout',
    'gps_checkout',
    'koordinat_berangkat'
  );
  const idxFotoCheckout = col(
    'foto_check_out',
    'foto_checkout',
    'photo_checkout',
    'bukti_check_out',
    'bukti_checkout'
  );
  const idxLatCheckout = col('lat_checkout', 'latitude_checkout', 'lat_berangkat');
  const idxLngCheckout = col('lng_checkout', 'longitude_checkout', 'lng_berangkat');
  const idxStatus = col('status', 'status_pengiriman');
  const idxReceiveDate = col(
    'tgl_serah_terima',
    'tanggal_serah_terima',
    'tgl_konfirmasi',
    'tanggal_konfirmasi',
    'tgl_terima',
    'tanggal_terima'
  );
  const idxActionTime = col(
    'waktu_serah_terima',
    'waktu_terima',
    'waktu_konfirmasi',
    'jam_serah_terima',
    'jam'
  );
  const idxHandoverCoord = col(
    'koordinat_serah_terima',
    'koordinat_terima',
    'gps_serah_terima',
    'lokasi_serah_terima'
  );
  const idxDuration = col('waktu_tempuh', 'lead_time', 'leadtime', 'durasi');
  const idxRecipientName = col('nama_penerima', 'penerima', 'pic_penerima');
  const idxRecipientRole = col('jabatan_penerima', 'jabatan');
  const idxNotes = col('catatan', 'notes', 'keterangan');
  const idxHandoverPhoto = col(
    'foto_serah_terima',
    'foto_terima',
    'foto_konfirmasi',
    'photo_handover',
    'bukti_serah_terima'
  );

  const plateFilterLower = vehiclePlateFilter?.trim().toLowerCase() || '';
  const driverFilterLower = driverNameFilter?.trim().toLowerCase() || '';
  const tripCodeFilterLower =
    tripCodeFilter && tripCodeFilter !== '-' ? tripCodeFilter.trim().toLowerCase() : '';
  const explicitSJFilterSet = new Set<string>(
    (suratJalanNos || []).map((s) => s.trim().toLowerCase()).filter((s) => s && s !== '-')
  );
  const hasExplicitTripScope = Boolean(tripCodeFilterLower || explicitSJFilterSet.size > 0);
  const matchedSJs = new Set<string>(explicitSJFilterSet);

  const updates: { range: string; values: string[][] }[] = [];
  let resetRows = 0;

  rows.forEach((r, i) => {
    if (i === 0) return;
    if (hasExplicitTripScope) {
      const rowSJ = idxSJ !== -1 ? (r[idxSJ] || '').trim().toLowerCase() : '';
      const rowTripCode = idxTripCode !== -1 ? (r[idxTripCode] || '').trim().toLowerCase() : '';
      const matchesTrip = Boolean(tripCodeFilterLower && rowTripCode === tripCodeFilterLower);
      const matchesSJ = Boolean(explicitSJFilterSet.size > 0 && rowSJ && explicitSJFilterSet.has(rowSJ));
      if (!matchesTrip && !matchesSJ) return;
    } else if (plateFilterLower && idxPlate !== -1) {
      const rowPlate = (r[idxPlate] || '').trim().toLowerCase();
      if (rowPlate !== plateFilterLower) return;
    } else if (driverFilterLower && idxDriver !== -1) {
      const rowDriver = (r[idxDriver] || '').trim().toLowerCase();
      if (rowDriver !== driverFilterLower) return;
    }

    resetRows++;
    if (idxSJ !== -1) {
      const rowSJ = (r[idxSJ] || '').trim().toLowerCase();
      if (rowSJ && rowSJ !== '-') matchedSJs.add(rowSJ);
    }

    const sheetRowNum = i + 1;
    const clearCol = (colIdx: number, val = '') => {
      if (colIdx !== -1) {
        updates.push({
          range: `${quoteSheetName(config.jadwalSheet)}!${columnIndexToLetter(
            colIdx
          )}${sheetRowNum}`,
          values: [[val]],
        });
      }
    };

    clearCol(idxDepartureDate, '');
    clearCol(idxDeparture, '');
    clearCol(idxKoordinatCheckout, '');
    clearCol(idxFotoCheckout, '');
    clearCol(idxLatCheckout, '');
    clearCol(idxLngCheckout, '');
    clearCol(idxStatus, 'Menunggu');
    clearCol(idxReceiveDate, '');
    clearCol(idxActionTime, '');
    clearCol(idxHandoverCoord, '');
    clearCol(idxDuration, '');
    clearCol(idxRecipientName, '');
    clearCol(idxRecipientRole, '');
    clearCol(idxNotes, '');
    clearCol(idxHandoverPhoto, '');
  });

  if (updates.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        config.spreadsheetId
      )}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: updates,
        }),
      }
    );
  }

  // Also reset check-out, receive, lead time & status in Surat Jalan tab (keep Tgl Surat Jalan intact)
  const { title: resolvedSJTitle } = await resolveSuratJalanSheetTitle(accessToken, config);
  if (resolvedSJTitle) {
    const sjRows = await readSheetValues(
      accessToken,
      config.spreadsheetId,
      resolvedSJTitle
    );
    if (sjRows.length >= 2) {
      const sjHeaders = sjRows[0].map(normalizeHeader);
      const sjCol = (...candidates: string[]) => findColIndex(sjHeaders, ...candidates);

      const sSJ = sjCol('no_surat_jalan', 'surat_jalan', 'no_sj', 'no_do', 'sj');
      const sPlate = sjCol('no_pol', 'plat', 'plate', 'nopol');
      const sDriver = sjCol('nama_driver', 'driver');
      const sTglCO = sjCol(
        'tgl_check_out',
        'tgl_checkout',
        'tanggal_check_out',
        'tanggal_checkout',
        'tgl_berangkat'
      );
      const sWaktuCO = sjCol(
        'waktu_check_out',
        'waktu_checkout',
        'jam_check_out',
        'jam_checkout',
        'waktu_berangkat'
      );
      const sTglTerima = sjCol('tgl_terima', 'tanggal_terima', 'tgl_serah_terima');
      const sWaktuTerima = sjCol(
        'waktu_terima',
        'jam_terima',
        'waktu_serah_terima',
        'waktu_konfirmasi'
      );
      const sLeadTime = sjCol('lead_time', 'leadtime', 'waktu_tempuh', 'durasi');
      const sStatus = sjCol('status', 'status_pengiriman');

      const sjUpdates: { range: string; values: string[][] }[] = [];
      const hasRowFilter = Boolean(plateFilterLower || driverFilterLower);

      sjRows.forEach((r, i) => {
        if (i === 0) return;
        const rowSJ = sSJ !== -1 ? (r[sSJ] || '').trim().toLowerCase() : '';
        if (hasRowFilter) {
          const matchBySJ = matchedSJs.size > 0 && rowSJ && matchedSJs.has(rowSJ);
          const matchByPlate =
            plateFilterLower && sPlate !== -1
              ? (r[sPlate] || '').trim().toLowerCase() === plateFilterLower
              : false;
          const matchByDriver =
            driverFilterLower && sDriver !== -1
              ? (r[sDriver] || '').trim().toLowerCase() === driverFilterLower
              : false;
          if (!matchBySJ && !matchByPlate && !matchByDriver) return;
        }

        const sheetRowNum = i + 1;
        const clearSJCol = (colIdx: number, val = '') => {
          if (colIdx !== -1) {
            sjUpdates.push({
              range: `${quoteSheetName(resolvedSJTitle)}!${columnIndexToLetter(
                colIdx
              )}${sheetRowNum}`,
              values: [[val]],
            });
          }
        };

        clearSJCol(sTglCO, '');
        clearSJCol(sWaktuCO, '');
        clearSJCol(sTglTerima, '');
        clearSJCol(sWaktuTerima, '');
        clearSJCol(sLeadTime, '');
        clearSJCol(sStatus, 'Menunggu');
      });

      if (sjUpdates.length > 0) {
        await googleFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
            config.spreadsheetId
          )}/values:batchUpdate`,
          accessToken,
          {
            method: 'POST',
            body: JSON.stringify({
              valueInputOption: 'USER_ENTERED',
              data: sjUpdates,
            }),
          }
        );
      }
    }
  }

  return { resetRows };
}
