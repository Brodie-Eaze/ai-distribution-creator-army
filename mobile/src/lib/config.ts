import Constants from 'expo-constants';
import { Platform } from 'react-native';

type Extra = {
  apiBaseUrl?: string;
  devApiPort?: number;
  supportEmail?: string;
  privacyUrl?: string;
  termsUrl?: string;
  appStoreId?: string;
};

const extra = (Constants.expoConfig?.extra ?? {}) as Extra;

// In dev the app talks to mock/server.js on the machine running Metro, so a phone on the same Wi-Fi reaches it too.
function devBaseUrl(): string {
  const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  return `http://${host}:${extra.devApiPort ?? 4010}/api/m/v1`;
}

const apiOverride = process.env.EXPO_PUBLIC_API_BASE_URL;
export const config = {
  mockMode: Platform.OS !== 'web' && __DEV__ && (!apiOverride || apiOverride === devBaseUrl() || /^http:\/\/(localhost|127\.0\.0\.1):4010\/api\/m\/v1$/.test(apiOverride) || process.env.EXPO_PUBLIC_MOCK_MODE === '1'),
  applyUrl: process.env.EXPO_PUBLIC_CREATOR_APPLY_URL || 'https://creator-army-production.up.railway.app/apply#apply',
  agreementUrl: process.env.EXPO_PUBLIC_CREATOR_AGREEMENT_URL,
  apiBaseUrl: Platform.OS === 'web' ? '/api/m/v1' : apiOverride || (__DEV__ ? devBaseUrl() : extra.apiBaseUrl ?? ''),
  appVersion: `${Constants.expoConfig?.version ?? '0.0.0'} (${Constants.expoConfig?.ios?.buildNumber ?? '0'})`,
  supportEmail: extra.supportEmail ?? '',
  privacyUrl: extra.privacyUrl ?? '',
  termsUrl: extra.termsUrl ?? '',
  /** Numeric App Store id, set in app.json extra once App Store Connect creates the app. Empty hides the update button. */
  appStoreId: /^\d+$/.test(extra.appStoreId ?? '') ? extra.appStoreId! : '',
};
