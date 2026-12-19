import { getSettings, updateSettings } from '../db/repository';

const SESSION_STORAGE_KEY = 'daily_vasool_google_session_v1';

export interface GoogleAuthSession {
  token: string;
  email: string;
  name: string;
  picture?: string;
  signedInAt: string;
}

type GoogleSigninLib = typeof import('@react-native-google-signin/google-signin');
type SecureStoreLib = typeof import('expo-secure-store');

function getGoogleSigninLib(): GoogleSigninLib {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@react-native-google-signin/google-signin') as GoogleSigninLib;
  } catch {
    throw new Error(
      'Google Sign-In native module is not available in this runtime. Please use the installed Daily Vasool Book APK.'
    );
  }
}

function getSecureStore(): SecureStoreLib | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-secure-store') as SecureStoreLib;
  } catch {
    return null;
  }
}

export function getGoogleWebClientId(): string {
  return (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '').trim();
}

function configureGoogleSignin(): GoogleSigninLib {
  const lib = getGoogleSigninLib();
  const webClientId = getGoogleWebClientId();
  if (webClientId) {
    lib.GoogleSignin.configure({ webClientId });
  }
  return lib;
}

export class DailyAccessBlockedError extends Error {
  code = 'EMAIL_NOT_ALLOWED';
  constructor(message: string) {
    super(message);
    this.name = 'DailyAccessBlockedError';
  }
}

export async function getStoredAuthSession(): Promise<GoogleAuthSession | null> {
  try {
    const SecureStore = getSecureStore();
    if (!SecureStore) return null;
    const raw = await SecureStore.getItemAsync(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GoogleAuthSession>;
    if (!parsed.token || !parsed.email) return null;
    return {
      token: String(parsed.token),
      email: String(parsed.email).trim().toLowerCase(),
      name: String(parsed.name || ''),
      picture: String(parsed.picture || ''),
      signedInAt: String(parsed.signedInAt || ''),
    };
  } catch {
    return null;
  }
}

export async function saveStoredAuthSession(session: GoogleAuthSession): Promise<void> {
  const SecureStore = getSecureStore();
  if (!SecureStore) {
    throw new Error('SecureStore is unavailable on this device.');
  }
  await SecureStore.setItemAsync(SESSION_STORAGE_KEY, JSON.stringify(session));
}

export async function clearStoredAuthSession(): Promise<void> {
  try {
    const SecureStore = getSecureStore();
    if (SecureStore) {
      await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage deletion failure
  }
  try {
    const { GoogleSignin } = configureGoogleSignin();
    await GoogleSignin.signOut();
  } catch {
    // Ignore Google Sign-Out failure when unconfigured/offline
  }
}

function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function postJsonWithTimeout(
  url: string,
  body: Record<string, unknown>,
  timeoutMs = 25000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export type GoogleSignInOutcome =
  | { cancelled: true }
  | {
      cancelled: false;
      session: GoogleAuthSession;
    };

export async function signInWithGoogleAndVerifyServer(
  serverUrl: string
): Promise<GoogleSignInOutcome> {
  const webClientId = getGoogleWebClientId();
  if (!webClientId) {
    throw new Error(
      'Google Web Client ID is not configured. Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in mobile/.env and rebuild.'
    );
  }

  const base = normalizeServerUrl(serverUrl);
  if (!base) {
    throw new Error('Backup server URL is required before signing in.');
  }

  const {
    GoogleSignin,
    isCancelledResponse,
    isErrorWithCode,
    isSuccessResponse,
    statusCodes,
  } = configureGoogleSignin();

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Clear any Play Services cached account so Android always opens the account chooser
    try {
      await GoogleSignin.signOut();
    } catch {
      // Ignore if no previous Play Services account was active
    }
    const response = await GoogleSignin.signIn();

    if (isCancelledResponse(response) || !isSuccessResponse(response)) {
      return { cancelled: true };
    }

    const idToken = response.data.idToken;
    if (!idToken) {
      throw new Error(
        'Google Sign-In did not return an ID token. Verify your Web Client ID and Android SHA-1 in Google Cloud Console.'
      );
    }

    const res = await postJsonWithTimeout(`${base}/api/auth/google`, {
      idToken,
      appType: 'daily',
    });
    const json = await res.json();
    if (res.status === 403 && json?.code === 'EMAIL_NOT_ALLOWED') {
      try {
        await GoogleSignin.signOut();
      } catch {
        // Ignore Google Play Services sign-out error
      }
      throw new DailyAccessBlockedError(
        json.error ||
          'Access denied: this Google email is not authorized for Daily Vasool Book.'
      );
    }
    if (!res.ok || !json.token || !json.user?.email) {
      throw new Error(json.error || `Google authentication failed (${res.status})`);
    }

    const session: GoogleAuthSession = {
      token: String(json.token),
      email: String(json.user.email).trim().toLowerCase(),
      name: String(
        json.user.name ||
          response.data.user.name ||
          response.data.user.givenName ||
          ''
      ).trim(),
      picture: String(
        json.user.picture ||
          response.data.user.photo ||
          ''
      ).trim(),
      signedInAt: new Date().toISOString(),
    };

    await saveStoredAuthSession(session);
    const current = await getSettings();
    const shouldResetLastBackup =
      current.backupEmail && current.backupEmail !== session.email;
    await updateSettings({
      backupServerUrl: base,
      backupEmail: session.email,
      ...(shouldResetLastBackup ? { lastBackupAt: null } : {}),
    });

    return { cancelled: false, session };
  } catch (err) {
    if (isErrorWithCode(err)) {
      if (
        err.code === statusCodes.SIGN_IN_CANCELLED ||
        err.code === statusCodes.IN_PROGRESS
      ) {
        return { cancelled: true };
      }
      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        throw new Error('Google Play Services is unavailable or outdated on this phone.');
      }
    }
    throw err;
  }
}

/**
 * Verify stored Daily Vasool Book session against the server when online.
 * Keeps local access working while offline, revoking session only when
 * the server explicitly returns HTTP 401 or 403.
 */
export async function verifyDailySessionAccessOnline(serverUrl: string): Promise<{
  status: 'ALLOWED' | 'REVOKED' | 'OFFLINE';
  session: GoogleAuthSession | null;
}> {
  const existing = await getStoredAuthSession();
  if (!existing?.token || !existing.email) {
    return { status: 'REVOKED', session: null };
  }

  const base = normalizeServerUrl(serverUrl);
  if (!base) {
    return { status: 'OFFLINE', session: existing };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${base}/api/auth/me?appType=daily`, {
      headers: {
        Authorization: `Bearer ${existing.token}`,
      },
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      await clearStoredAuthSession();
      return { status: 'REVOKED', session: null };
    }
    if (!res.ok) {
      return { status: 'OFFLINE', session: existing };
    }
    const json = await res.json();
    const fetchedName = String(json?.user?.name || '').trim();
    const fetchedPicture = String(json?.user?.picture || '').trim();
    if (
      (fetchedName && fetchedName !== existing.name) ||
      (fetchedPicture && fetchedPicture !== (existing.picture || ''))
    ) {
      const updated: GoogleAuthSession = {
        ...existing,
        name: fetchedName || existing.name,
        picture: fetchedPicture || existing.picture || '',
      };
      await saveStoredAuthSession(updated);
      return { status: 'ALLOWED', session: updated };
    }
    return { status: 'ALLOWED', session: existing };
  } catch {
    return { status: 'OFFLINE', session: existing };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Backwards-compatible wrapper used to hydrate display name when missing.
 */
export async function refreshAuthSessionProfileIfNeeded(
  serverUrl: string
): Promise<GoogleAuthSession | null> {
  const res = await verifyDailySessionAccessOnline(serverUrl);
  return res.session;
}
