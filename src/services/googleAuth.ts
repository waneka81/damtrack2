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

const OAUTH_CLIENT_ID =
  (firebaseConfig as { oAuthClientId?: string }).oAuthClientId || '';
const TOKEN_REFRESH_THRESHOLD_MS = 50 * 60 * 1000; // Refresh proactively before 60m expiry

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

interface WindowWithGoogleGis extends Window {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          hint?: string;
          prompt?: string;
          callback: (response: GisTokenResponse) => void;
          error_callback?: (error: { type?: string; message?: string }) => void;
        }) => GisTokenClient;
      };
    };
  };
}

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
const firestoreDbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db = firestoreDbId ? getFirestore(app, firestoreDbId) : getFirestore(app);

function buildGoogleProvider(options?: {
  forceConsent?: boolean;
  loginHint?: string | null;
}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  SCOPES.forEach((scope) => provider.addScope(scope));
  const params: Record<string, string> = {
    include_granted_scopes: 'true',
  };
  if (options?.forceConsent) {
    params.prompt = options.loginHint ? 'consent' : 'consent select_account';
  } else if (!options?.loginHint) {
    params.prompt = 'select_account';
  }
  if (options?.loginHint) {
    params.login_hint = options.loginHint;
  }
  provider.setCustomParameters(params);
  return provider;
}

// Flag to indicate if we are in the middle of a sign-in flow.
let isSigningIn = false;
// Deduplicate concurrent signInWithPopup requests so overlapping calls never cancel an active popup.
let inFlightSignIn: Promise<{ user: User; accessToken: string } | null> | null = null;
// Deduplicate concurrent silent GIS token refresh calls.
let inFlightSilentRefresh: Promise<string | null> | null = null;
let gisScriptLoadPromise: Promise<boolean> | null = null;
// Cache the access token ONLY in memory (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let cachedTokenObtainedAt = 0;

function isTokenNearExpiry(): boolean {
  if (!cachedAccessToken || !cachedTokenObtainedAt) return true;
  return Date.now() - cachedTokenObtainedAt >= TOKEN_REFRESH_THRESHOLD_MS;
}

function loadGisScript(): Promise<boolean> {
  if (typeof window === 'undefined' || !OAUTH_CLIENT_ID) {
    return Promise.resolve(false);
  }
  const win = window as WindowWithGoogleGis;
  if (win.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve(true);
  }
  if (gisScriptLoadPromise) {
    return gisScriptLoadPromise;
  }

  gisScriptLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (!ok) gisScriptLoadPromise = null;
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), 3500);

    if (existing) {
      existing.addEventListener('load', () => {
        window.clearTimeout(timer);
        finish(Boolean((window as WindowWithGoogleGis).google?.accounts?.oauth2?.initTokenClient));
      });
      existing.addEventListener('error', () => {
        window.clearTimeout(timer);
        finish(false);
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      window.clearTimeout(timer);
      finish(Boolean((window as WindowWithGoogleGis).google?.accounts?.oauth2?.initTokenClient));
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      finish(false);
    };
    document.head.appendChild(script);
  });

  return gisScriptLoadPromise;
}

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

export const trySilentGoogleTokenRefresh = async (
  loginHint?: string | null
): Promise<string | null> => {
  if (typeof window === 'undefined' || !OAUTH_CLIENT_ID) return null;
  if (inFlightSilentRefresh) return inFlightSilentRefresh;

  const effectiveHint = loginHint || auth.currentUser?.email || undefined;
  if (!effectiveHint) return null;

  inFlightSilentRefresh = (async () => {
    try {
      const gisReady = await loadGisScript();
      const initTokenClient = (window as WindowWithGoogleGis).google?.accounts?.oauth2
        ?.initTokenClient;
      if (!gisReady || !initTokenClient) return null;

      return await new Promise<string | null>((resolve) => {
        let settled = false;
        const finish = (token: string | null) => {
          if (settled) return;
          settled = true;
          resolve(token);
        };

        const timer = window.setTimeout(() => finish(null), 4000);

        try {
          const client = initTokenClient({
            client_id: OAUTH_CLIENT_ID,
            scope: SCOPES.join(' '),
            hint: effectiveHint,
            prompt: '',
            callback: (resp: GisTokenResponse) => {
              window.clearTimeout(timer);
              if (resp?.access_token && !resp.error) {
                cachedAccessToken = resp.access_token;
                cachedTokenObtainedAt = Date.now();
                finish(resp.access_token);
              } else {
                finish(null);
              }
            },
            error_callback: () => {
              window.clearTimeout(timer);
              finish(null);
            },
          });
          client.requestAccessToken({ prompt: '', hint: effectiveHint });
        } catch {
          window.clearTimeout(timer);
          finish(null);
        }
      });
    } catch {
      return null;
    } finally {
      inFlightSilentRefresh = null;
    }
  })();

  return inFlightSilentRefresh;
};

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
        cachedTokenObtainedAt = 0;
        if (onAuthFailure) onAuthFailure(user);
        if (user.email) {
          trySilentGoogleTokenRefresh(user.email).then((silentToken) => {
            if (silentToken && auth.currentUser && onAuthSuccess) {
              onAuthSuccess(auth.currentUser, silentToken);
            }
          });
        }
      }
    } else {
      cachedAccessToken = null;
      cachedTokenObtainedAt = 0;
      if (onAuthFailure) onAuthFailure(null);
    }
  });
};

export const googleSignIn = async (options?: {
  forceConsent?: boolean;
  loginHint?: string | null;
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
      const authProvider = buildGoogleProvider({
        forceConsent: Boolean(options?.forceConsent),
        loginHint: options?.loginHint,
      });
      const result = await signInWithPopup(auth, authProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Gagal mendapatkan token akses Google Workspace.');
      }

      cachedAccessToken = credential.accessToken;
      cachedTokenObtainedAt = Date.now();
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

export const ensureGoogleAccessToken = async (options?: {
  allowPopup?: boolean;
  forceRefresh?: boolean;
  forceConsent?: boolean;
  loginHint?: string | null;
}): Promise<{ user: User | null; accessToken: string | null }> => {
  const hint = options?.loginHint || auth.currentUser?.email || null;

  if (!options?.forceRefresh && !options?.forceConsent && cachedAccessToken && !isTokenNearExpiry()) {
    return { user: auth.currentUser, accessToken: cachedAccessToken };
  }

  if (!options?.forceConsent && hint) {
    const silentToken = await trySilentGoogleTokenRefresh(hint);
    if (silentToken) {
      return { user: auth.currentUser, accessToken: silentToken };
    }
  }

  if (!options?.forceRefresh && !options?.forceConsent && cachedAccessToken) {
    return { user: auth.currentUser, accessToken: cachedAccessToken };
  }

  if (options?.allowPopup) {
    const res = await googleSignIn({
      forceConsent: options.forceConsent,
      loginHint: hint,
    });
    if (res) {
      return { user: res.user, accessToken: res.accessToken };
    }
  }

  return { user: auth.currentUser, accessToken: null };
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
  cachedTokenObtainedAt = 0;
  clearDrivePhotoFolderCache();
};

export const googleLogout = async () => {
  await auth.signOut();
  cachedAccessToken = null;
  cachedTokenObtainedAt = 0;
  clearDrivePhotoFolderCache();
};
