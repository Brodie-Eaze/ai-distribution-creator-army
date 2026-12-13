import { routeFromUrl } from '../lib/deeplinks';

// Every incoming link (scheme, universal link, push) goes through the same allow list.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    return routeFromUrl(path, { allowAuth: true }) ?? path;
  } catch {
    return '/home';
  }
}
