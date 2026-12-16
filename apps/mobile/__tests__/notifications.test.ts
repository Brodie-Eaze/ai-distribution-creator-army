import { routeFromNotificationData, routeFromUrl } from '../src/lib/deeplinks';

// Every deep link in DESIGN.md section 3, and what it must open.
const CATALOGUE: [string, string][] = [
  ['creatorarmy://earnings/results?range=30', '/results?range=30'],
  ['creatorarmy://earnings/results?type=attended', '/results?type=attended'],
  ['creatorarmy://content/for-you', '/for-you'],
  ['creatorarmy://plan/42', '/plan/42'],
  ['creatorarmy://plan', '/upload'],
  ['creatorarmy://plan/..%2Fme', '/upload'],
  ['creatorarmy://earnings', '/earnings'],
  ['creatorarmy://earnings/payouts/44', '/payouts/44'],
  ['creatorarmy://posts/campaign/55', '/posts/campaign/55'],
  ['creatorarmy://posts/review/17', '/posts/review/17'],
  ['creatorarmy://campaigns/3', '/post'],
  ['creatorarmy://submit?kit=21', '/post'],
  ['creatorarmy://kit/21', '/kit/21'],
  ['creatorarmy://submit?campaign=3', '/post'],
  ['creatorarmy://celebrate', '/celebrate'],
  ['creatorarmy://celebrate?sale=abc123', '/celebrate?sale=abc123'],
  ['creatorarmy://home', '/home'],
  ['creatorarmy://home#announcement-9', '/home'],
  ['creatorarmy://content/drop/12', '/script/12'],
  ['creatorarmy://content/kit', '/post'],
  ['creatorarmy://content/kit/7', '/kit/7'],
  ['creatorarmy://content/learn/3', '/lessons/3'],
  ['creatorarmy://content/learn/../x', '/training'],
  ['creatorarmy://me/payout', '/me/payout'],
  ['creatorarmy://me', '/me'],
];

describe('notification routing', () => {
  it('opens the specific sale when a push carries its reference', () => {
    expect(routeFromNotificationData({deep_link:'creatorarmy://onboarding'})).toBe('/home');
    expect(routeFromUrl('creatorarmy://onboarding/agreement')).toBe('/onboarding/agreement');
    expect(routeFromNotificationData({key:'sale_made',sale_id:'sale-42'})).toBe('/celebrate?sale=sale-42');
    expect(routeFromNotificationData({key:'sale_made',sale_id:'bad/path'})).toBe('/celebrate');
  });
  it.each(CATALOGUE)('%s opens %s', (link, route) => {
    expect(routeFromUrl(link)).toBe(route);
  });

  it('maps universal links under /m/ the same way', () => {
    expect(routeFromUrl('https://creators.example.com/m/posts/campaign/55')).toBe('/posts/campaign/55');
    expect(routeFromUrl('https://creators.example.com/m/earnings/results?range=7')).toBe('/results?range=7');
  });

  it('routes a tapped push from its data payload', () => {
    expect(routeFromNotificationData({ deep_link: 'creatorarmy://me/payout' })).toBe('/me/payout');
    expect(routeFromNotificationData({ key: 'sale_made', deep_link: 'creatorarmy://earnings' })).toBe('/celebrate');
    expect(routeFromNotificationData({ url: 'creatorarmy://me' })).toBe('/me');
  });

  it('ignores payloads without a usable link', () => {
    expect(routeFromNotificationData(null)).toBeNull();
    expect(routeFromNotificationData('creatorarmy://me')).toBeNull();
    expect(routeFromNotificationData({ deep_link: 42 })).toBeNull();
    expect(routeFromNotificationData({})).toBeNull();
  });

  it('refuses unknown schemes, hosts outside /m/ and unknown screens', () => {
    expect(routeFromUrl('javascript:alert(1)')).toBeNull();
    expect(routeFromUrl('https://evil.example.com/phish')).toBeNull();
    expect(routeFromUrl('creatorarmy://settings/delete-everything')).toBeNull();
    expect(routeFromUrl('')).toBeNull();
    expect(routeFromUrl(undefined)).toBeNull();
  });

  it('drops ids and query values it does not recognise', () => {
    expect(routeFromUrl('creatorarmy://campaigns/../../me')).toBe('/post');
    expect(routeFromUrl('creatorarmy://posts/other/5')).toBe('/post');
    expect(routeFromUrl('creatorarmy://earnings/results?range=9999&type=<script>')).toBe('/results');
    expect(routeFromUrl('creatorarmy://content/admin')).toBe('/post');
  });

  it('only honours sign-in links when asked, never from a push', () => {
    const t = 'A'.repeat(43);
    expect(routeFromUrl(`creatorarmy://auth?t=${t}`)).toBeNull();
    expect(routeFromNotificationData({ deep_link: `creatorarmy://auth?t=${t}` })).toBeNull();
    expect(routeFromUrl(`https://creators.example.com/m/auth?t=${t}`, { allowAuth: true })).toBe(`/m/auth?t=${t}`);
    expect(routeFromUrl('creatorarmy://auth?t=bad token', { allowAuth: true })).toBeNull();
  });
});

describe('device registration', () => {
  const post = jest.fn(async () => ({ id: '77' }));
  const api = { post } as never;

  beforeEach(() => {
    jest.resetModules();
    post.mockClear();
  });

  function load(perm: { granted: boolean; canAskAgain: boolean }, after = perm, isDevice = true) {
    const request = jest.fn(async () => after);
    jest.doMock('expo-device', () => ({ isDevice }));
    jest.doMock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0', extra: { eas: { projectId: 'p' } } }, easConfig: null } }));
    jest.doMock('expo-router', () => ({ router: { push: jest.fn() } }));
    jest.doMock('expo-notifications', () => ({
      setNotificationHandler: jest.fn(),
      getPermissionsAsync: jest.fn(async () => perm),
      requestPermissionsAsync: request,
      getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[abc]' })),
      useLastNotificationResponse: jest.fn(),
      setBadgeCountAsync: jest.fn(async () => true),
    }));
    return { mod: require('../src/lib/notifications') as typeof import('../src/lib/notifications'), request };
  }

  it('never shows the iOS prompt unless asked', async () => {
    const { mod, request } = load({ granted: false, canAskAgain: true });
    await expect(mod.registerDevice(api, false)).resolves.toBe('denied');
    expect(request).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('asks, then registers the Expo token with the server', async () => {
    const { mod, request } = load({ granted: false, canAskAgain: true }, { granted: true, canAskAgain: true });
    await expect(mod.registerDevice(api, true)).resolves.toBe('registered');
    expect(request).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/devices', expect.objectContaining({ push_token: 'ExponentPushToken[abc]', provider: 'expo' }));
  });

  it('silently refreshes the token when permission was already given', async () => {
    const { mod, request } = load({ granted: true, canAskAgain: true });
    await expect(mod.registerDevice(api, false)).resolves.toBe('registered');
    expect(request).not.toHaveBeenCalled();
  });

  it('does nothing on a simulator', async () => {
    const { mod } = load({ granted: true, canAskAgain: true }, undefined, false);
    await expect(mod.registerDevice(api, true)).resolves.toBe('unavailable');
    expect(post).not.toHaveBeenCalled();
  });
});
