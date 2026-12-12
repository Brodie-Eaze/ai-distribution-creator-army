import * as SecureStore from 'expo-secure-store';

// The session token is the only thing on the device that identifies the creator. It lives in the keychain only.
const KEY = 'session_token';
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

let memo: string | null | undefined;

export async function getToken(): Promise<string | null> {
  if (memo !== undefined) return memo;
  try {
    memo = await SecureStore.getItemAsync(KEY, OPTIONS);
  } catch {
    // A keychain read can fail after a device restore. Treat it as signed out.
    memo = null;
  }
  return memo;
}

export async function setToken(token: string): Promise<void> {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,512}$/.test(token)) {
    throw new Error('Invalid session token');
  }
  await SecureStore.setItemAsync(KEY, token, OPTIONS);
  memo = token;
}

export async function clearToken(): Promise<void> {
  memo = null;
  await SecureStore.deleteItemAsync(KEY, OPTIONS);
}

/** Test hook: forget the in-memory copy so the next read goes to SecureStore. */
export function _resetMemo() {
  memo = undefined;
}
