import type { Api } from './api';
export type PushStatus = 'granted' | 'denied' | 'undetermined';
export const pushStatus = async (): Promise<PushStatus> => 'undetermined';
export const registerDevice = async (_api: Api, _ask: boolean): Promise<'unavailable'> => 'unavailable';
export function useNotificationRouting(_enabled: boolean) {}
export function setBadge(_n: number) {}
export const useUnread = () => 0;
