import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { clearDrivePhotoFolderCache } from './googleSheetsApi';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.file',
];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
const firestoreDbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db = firestoreDbId ? getFirestore(app, firestoreDbId) : getFirestore(app);

function buildGoogleProvider(forceConsent = false): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  SCOPES.forEach((scope) => provider.addScope(scope));
  provider.setCustomParameters({
    prompt: forceConsent ? 'consent select_account' : 'select_account',
    include_granted_scopes: 'true',
  });
  return provider;
}

// Flag to indicate if we are in the middle of a sign-in flow.
let isSigningIn = false;
// Deduplicate concurrent signInWithPopup requests so overlapping calls never cancel an active popup.
let inFlightSignIn: Promise<{ user: User; accessToken: string } | null> | null = null;
// Cache the access token ONLY in memory (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;

interface InternalPopupConsumer {
  pendingPromise?: { resolve: (val: unknown) => void; reject: (err: unknown) => void } | null;
  pollId?: number | null;
  resolve?: (cred: unknown) => void;
  reject?: (err: unknown) => void;
  cleanUp?: () => void;
  onAuthEvent?: (event: { error?: unknown } | null | undefined) => Promise<void>;
  __damtrackGuarded?: boolean;
}

interface InternalAuthEventManager {
  registerConsumer?: (consumer: InternalPopupConsumer) => void;
  __damtrackPatched?: boolean;
}

interface InternalAuthWithResolver {
  _popupRedirectResolver?: {
    _initialize?: (authInstance: unknown) => Promise<InternalAuthEventManager>;
  };
}

function patchAuthEventManager(manager: InternalAuthEventManager | null | undefined) {
  if (!manager || manager.__damtrackPatched || typeof manager.registerConsumer !== 'function') {
    return;
  }
  manager.__damtrackPatched = true;
  const origRegister = manager.registerConsumer.bind(manager);

  manager.registerConsumer = (consumer: InternalPopupConsumer) => {
    if (consumer && !consumer.__damtrackGuarded) {
      consumer.__damtrackGuarded = true;

      const origResolve = consumer.resolve?.bind(consumer);
      if (origResolve) {
        consumer.resolve = (cred: unknown) => {
          if (!consumer.pendingPromise) {
            try {
              consumer.cleanUp?.();
            } catch {}
            return;
          }
          origResolve(cred);
        };
      }

      const origReject = consumer.reject?.bind(consumer);
      if (origReject) {
        consumer.reject = (err: unknown) => {
          if (!consumer.pendingPromise) {
            try {
              consumer.cleanUp?.();
            } catch {}
            return;
          }
          origReject(err);
        };
      }

      const origOnAuthEvent = consumer.onAuthEvent?.bind(consumer);
      if (origOnAuthEvent) {
        consumer.onAuthEvent = async (event: { error?: unknown } | null | undefined) => {
          if (!consumer.pendingPromise) return;
          // Once a non-error OAuth callback reaches the app, cancel the close-poll timeout so
          // a slow accounts:signInWithIdp response never races with popup-closed-by-user.
          if (!event?.error && typeof consumer.pollId === 'number') {
            window.clearTimeout(consumer.pollId);
            consumer.pollId = null;
          }
          try {
            await origOnAuthEvent(event);
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err || '');
            if (msg.includes('Pending promise was never set')) {
              return;
            }
            throw err;
          }
        };
      }
    }

    origRegister(consumer);
  };
}

function prewarmPopupResolver() {
  if (typeof window === 'undefined') return;
  try {
    const internalAuth = auth as unknown as InternalAuthWithResolver;
    const initPromise = internalAuth._popupRedirectResolver?._initialize?.(auth);
    if (initPromise && typeof initPromise.then === 'function') {
      initPromise.then(patchAuthEventManager).catch(() => {
        // Ignore pre-warm errors (e.g. offline at boot); signInWithPopup will retry on click.
      });
    }
  } catch {
    // Ignore non-critical pre-warm failures.
  }
}

function formatFirebaseAuthError(error: unknown): Error {
  const code = (error as { code?: string } | null)?.code || '';
  const rawMessage = error instanceof Error ? error.message : String(error || '');

  if (code === 'auth/popup-closed-by-user') {
    return new Error(
      'Jendela login Google ditutup sebelum proses masuk selesai. Silakan coba lagi.'
    );
  }
  if (code === 'auth/popup-blocked') {
    return new Error(
      'Popup login Google diblokir oleh browser. Izinkan pop-up untuk situs ini lalu coba lagi.'
    );
  }
  if (code === 'auth/cancelled-popup-request') {
    return new Error(
      'Permintaan login Google sebelumnya dibatalkan. Silakan klik Sign in with Google sekali lagi.'
    );
  }
  if (code === 'auth/unauthorized-domain') {
    return new Error(
      'Domain aplikasi ini belum terdaftar pada Authorized Domains di Firebase Authentication.'
    );
  }
  if (code === 'auth/web-storage-unsupported') {
    return new Error(
      'Browser memblokir cookies/penyimpanan pihak ketiga untuk login Google. Aktifkan cookies atau buka aplikasi di tab baru.'
    );
  }
  if (code === 'auth/network-request-failed') {
    return new Error('Koneksi internet bermasalah saat menghubungi Google Auth. Coba lagi.');
  }
  if (rawMessage.includes('Pending promise was never set')) {
    return new Error('Sesi popup login Google terputus sebelum selesai. Silakan coba masuk lagi.');
  }
  return error instanceof Error ? error : new Error(rawMessage || 'Gagal login dengan Google.');
}

prewarmPopupResolver();

export const initGoogleAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) => {
  prewarmPopupResolver();
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure(user);
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure(null);
    }
  });
};

export const googleSignIn = async (options?: {
  forceConsent?: boolean;
}): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  if (inFlightSignIn) {
    return inFlightSignIn;
  }

  prewarmPopupResolver();

  inFlightSignIn = (async () => {
    try {
      isSigningIn = true;
      clearDrivePhotoFolderCache();
      const authProvider = buildGoogleProvider(Boolean(options?.forceConsent));
      const result = await signInWithPopup(auth, authProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Gagal mendapatkan token akses Google Workspace.');
      }

      cachedAccessToken = credential.accessToken;
      return { user: result.user, accessToken: cachedAccessToken };
    } catch (error) {
      throw formatFirebaseAuthError(error);
    } finally {
      isSigningIn = false;
      inFlightSignIn = null;
    }
  })();

  return inFlightSignIn;
};

export const hasDriveFileScope = async (accessToken: string): Promise<boolean> => {
  if (!accessToken) return false;
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
      { cache: 'no-store' }
    );
    if (!res.ok) {
      return res.status !== 400 && res.status !== 401;
    }
    const data = await res.json().catch(() => ({}));
    const scopeStr = String(data?.scope || '');
    return (
      scopeStr.includes('https://www.googleapis.com/auth/drive.file') ||
      scopeStr.includes('https://www.googleapis.com/auth/drive')
    );
  } catch {
    return true;
  }
};

export const getGoogleAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const clearCachedGoogleToken = () => {
  cachedAccessToken = null;
  clearDrivePhotoFolderCache();
};

export const googleLogout = async () => {
  await auth.signOut();
  cachedAccessToken = null;
  clearDrivePhotoFolderCache();
};
