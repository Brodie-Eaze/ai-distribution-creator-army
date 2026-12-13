jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import * as SecureStore from 'expo-secure-store';
import { _resetMemo, clearToken, getToken, setToken } from '../src/lib/auth';

const store = SecureStore as jest.Mocked<typeof SecureStore>;
const TOKEN = 'a'.repeat(43);
const OPTS = { keychainAccessible: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY' };

beforeEach(() => {
  jest.clearAllMocks();
  _resetMemo();
});

describe('auth storage', () => {
  it('stores the token in SecureStore, this device only, after unlock', async () => {
    await setToken(TOKEN);
    expect(store.setItemAsync).toHaveBeenCalledWith('session_token', TOKEN, OPTS);
  });

  it('reads once from SecureStore and then from memory', async () => {
    store.getItemAsync.mockResolvedValueOnce(TOKEN);
    await expect(getToken()).resolves.toBe(TOKEN);
    await expect(getToken()).resolves.toBe(TOKEN);
    expect(store.getItemAsync).toHaveBeenCalledTimes(1);
    expect(store.getItemAsync).toHaveBeenCalledWith('session_token', OPTS);
  });

  it('treats a keychain read failure as signed out', async () => {
    store.getItemAsync.mockRejectedValueOnce(new Error('keychain'));
    await expect(getToken()).resolves.toBeNull();
  });

  it('refuses empty or malformed tokens and stores nothing', async () => {
    await expect(setToken('')).rejects.toThrow();
    await expect(setToken('short')).rejects.toThrow();
    await expect(setToken('has spaces in it and is long enough')).rejects.toThrow();
    expect(store.setItemAsync).not.toHaveBeenCalled();
  });

  it('clears the token from memory and SecureStore', async () => {
    await setToken(TOKEN);
    await clearToken();
    expect(store.deleteItemAsync).toHaveBeenCalledWith('session_token', OPTS);
    await expect(getToken()).resolves.toBeNull();
    expect(store.getItemAsync).not.toHaveBeenCalled();
  });

  it('never writes anything but the session token', async () => {
    await setToken(TOKEN);
    const keys = store.setItemAsync.mock.calls.map((c) => c[0]);
    expect(keys).toEqual(['session_token']);
  });
});
