import { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db } from './googleAuth';
import { SheetConnectionConfig } from './googleSheetsApi';

export const PRIMARY_SHEET_DOC_PATH = 'appSettings/primarySheet';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'damtracking@gmail.com';
export const BOOTSTRAPPED_ADMIN_EMAILS = ['damtracking@gmail.com', 'waneka81@gmail.com'];

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}



const SPREADSHEET_ID_PATTERN = /^[a-zA-Z0-9_-]{10,128}$/;

function sanitizeConfigForBlueprint(config: SheetConnectionConfig, uid: string) {
  const spreadsheetId = config.spreadsheetId.trim();
  if (!SPREADSHEET_ID_PATTERN.test(spreadsheetId)) {
    throw new Error('Spreadsheet ID tidak valid untuk disimpan ke pengaturan pusat.');
  }
  const spreadsheetTitle = (config.spreadsheetTitle || 'Spreadsheet Logistik')
    .trim()
    .slice(0, 200);
  if (!spreadsheetTitle) {
    throw new Error('Judul Spreadsheet wajib diisi.');
  }
  const jadwalSheet = (config.jadwalSheet || '').trim().slice(0, 120);
  if (!jadwalSheet) {
    throw new Error('Tab Jadwal Pengiriman wajib dipilih.');
  }

  const rawWebAppUrl = (config.photoUploadWebAppUrl || '').trim().slice(0, 500);
  if (rawWebAppUrl && !/^https:\/\/script\.google\.com\/.+$/i.test(rawWebAppUrl)) {
    throw new Error(
      'URL Google Apps Script tidak valid. Harus diawali https://script.google.com/...'
    );
  }

  return {
    spreadsheetId,
    spreadsheetTitle,
    webViewLink: (config.webViewLink || '').trim().slice(0, 500),
    jadwalSheet,
    unitSheet: (config.unitSheet || '').trim().slice(0, 120),
    logSheet: (config.logSheet || '').trim().slice(0, 120),
    driverSheet: (config.driverSheet || '').trim().slice(0, 120),
    photoUploadWebAppUrl: rawWebAppUrl,
    updatedByUid: uid,
  };
}

function mapDocToSheetConfig(data: Record<string, any>): SheetConnectionConfig {
  return {
    spreadsheetId: String(data.spreadsheetId || ''),
    spreadsheetTitle: String(data.spreadsheetTitle || 'Spreadsheet Logistik'),
    webViewLink: data.webViewLink ? String(data.webViewLink) : undefined,
    jadwalSheet: String(data.jadwalSheet || ''),
    unitSheet: String(data.unitSheet || ''),
    logSheet: String(data.logSheet || ''),
    driverSheet: data.driverSheet ? String(data.driverSheet) : undefined,
    photoUploadWebAppUrl: data.photoUploadWebAppUrl
      ? String(data.photoUploadWebAppUrl)
      : undefined,
  };
}

export async function checkIsFirestoreAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email && BOOTSTRAPPED_ADMIN_EMAILS.includes(user.email.toLowerCase())) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists() && snap.data()?.active === true;
  } catch (error) {
    console.warn('Admin check offline fallback:', error);
    return false;
  }
}

export async function fetchPrimarySheetConfig(): Promise<SheetConnectionConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'appSettings', 'primarySheet'));
    if (!snap.exists()) {
      return null;
    }
    return mapDocToSheetConfig(snap.data());
  } catch (error) {
    console.warn('Primary sheet config offline fallback:', error);
    return null;
  }
}

export function subscribePrimarySheetConfig(
  onConfig: (config: SheetConnectionConfig | null) => void
): () => void {
  return onSnapshot(
    doc(db, 'appSettings', 'primarySheet'),
    (snap) => {
      if (!snap.exists()) {
        onConfig(null);
      } else {
        onConfig(mapDocToSheetConfig(snap.data()));
      }
    },
    (error) => {
      console.warn('Primary sheet subscription fallback:', error?.message || error);
    }
  );
}

export async function savePrimarySheetConfig(
  config: SheetConnectionConfig,
  user: User
): Promise<SheetConnectionConfig> {
  const payload = sanitizeConfigForBlueprint(config, user.uid);
  const docRef = doc(db, 'appSettings', 'primarySheet');

  let existsAlready = false;
  try {
    const existingSnap = await getDoc(docRef);
    existsAlready = existingSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, PRIMARY_SHEET_DOC_PATH);
  }

  try {
    if (existsAlready) {
      await updateDoc(docRef, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return mapDocToSheetConfig(payload);
  } catch (error) {
    handleFirestoreError(
      error,
      existsAlready ? OperationType.UPDATE : OperationType.CREATE,
      PRIMARY_SHEET_DOC_PATH
    );
  }
}

export async function clearPrimarySheetConfig(): Promise<void> {
  try {
    await deleteDoc(doc(db, 'appSettings', 'primarySheet'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, PRIMARY_SHEET_DOC_PATH);
  }
}
