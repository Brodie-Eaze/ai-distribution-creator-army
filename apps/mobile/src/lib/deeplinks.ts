// Maps every deep link the server sends (push, inbox, email, universal link) to an app route.
// Only known shapes are accepted. Anything else returns null so a crafted link cannot open an arbitrary screen.

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const RANGES = ['7', '30', '90', 'all'];
const EVENT_TYPES = ['click', 'registration', 'attended', 'partner', 'commission', 'reversal', 'paid'];

function query(q: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of q.split('&')) {
    if (!pair) continue;
    const [k, v = ''] = pair.split('=');
    try {
      out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
    } catch {
      // Malformed escape. Skip the pair.
    }
  }
  return out;
}

export function routeFromUrl(url: unknown, opts: { allowAuth?: boolean } = {}): string | null {
  if (typeof url !== 'string' || !url) return null;
  let rest: string;
  const scheme = url.match(/^creatorarmy:\/\/(.*)$/i);
  const web = url.match(/^https:\/\/[^/?#]+\/m\/(.*)$/i);
  if (scheme) rest = scheme[1];
  else if (web) rest = web[1];
  else if (url.startsWith('/')) rest = url.slice(1).replace(/^m\//, '');
  else return null;

  const [pathAndQuery] = rest.split('#');
  const [path, q = ''] = pathAndQuery.split('?');
  const seg = path.split('/').filter(Boolean);
  const params = query(q);

  switch (seg[0]) {
    case undefined:
    case 'home':
      return '/home';
    case 'earnings': {
      if (seg[1] === 'results') {
        const parts: string[] = [];
        if (RANGES.includes(params.range)) parts.push(`range=${params.range}`);
        if (EVENT_TYPES.includes(params.type)) parts.push(`type=${params.type}`);
        return parts.length ? `/results?${parts.join('&')}` : '/results';
      }
      if (seg[1] === 'request') return '/payout-request';
      if (seg[1] === 'payouts' && ID.test(seg[2] ?? '')) return `/payouts/${seg[2]}`;
      return '/earnings';
    }
    case 'posts':
      if ((seg[1] === 'campaign' || seg[1] === 'review') && ID.test(seg[2] ?? '')) return `/posts/${seg[1]}/${seg[2]}`;
      return '/post';
    case 'kit':
      return ID.test(seg[1] ?? '') ? `/kit/${seg[1]}` : '/post';
    case 'content':
      if (seg[1] === 'kit' && ID.test(seg[2] ?? '')) return `/kit/${seg[2]}`;
      if (seg[1] === 'learn' && ID.test(seg[2] ?? '')) return `/lessons/${seg[2]}`;
      if (seg[1] === 'learn') return '/training';
      if (seg[1] === 'for-you') return '/for-you';
      if (seg[1] === 'drop' && ID.test(seg[2] ?? '')) return `/script/${seg[2]}`;
      // shortcut: kit and hooks links all open the Post feed, which carries both.
      return '/post';
    // One piece of the plan. The list lives on Upload.
    case 'plan':
      return ID.test(seg[1] ?? '') ? `/plan/${seg[1]}` : '/upload';
    case 'me':
      if (seg[1] === 'payout') return '/me/payout';
      if (seg[1] === 'notifications') return '/me/notifications';
      return '/me';
    // Paid campaigns are gone: old campaign and submit links open the Post feed.
    case 'campaigns':
    case 'submit':
      return '/post';
    case 'post':
      return '/post';
    case 'celebrate':
      return ID.test(params.sale ?? '') ? '/celebrate?sale=' + params.sale : '/celebrate';
    case 'workshop':
      return '/workshop';
    // The setup reminder push: one step if named, else Home, which lists the setup steps.
    case 'onboarding':
      return ['agreement', 'rules', 'notifications'].includes(seg[1] ?? '') ? `/onboarding/${seg[1]}` : '/home';
    case 'notifications':
      return '/notifications';
    case 'auth':
      if (opts.allowAuth && /^[A-Za-z0-9_-]{20,128}$/.test(params.t ?? '')) return `/m/auth?t=${params.t}`;
      return null;
    default:
      return null;
  }
}

const STACKED: Record<string, string> = { '/post': '/kit', '/upload': '/plan', '/earnings': '/balance', '/me': '/profile' };
/** The same page opened on top of where they are, for a link pressed inside the app. Home has nothing deeper to show. */
export const stacked = (route: string | null) => (route === '/home' ? null : route && (STACKED[route] ?? route));

/** The route a tapped push should open, from the payload's data. */
export function routeFromNotificationData(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if ([d.key, d.event, d.type].some(k => k === 'sale_made' || k === 'sale')) {
    return typeof d.sale_id === 'string' && ID.test(d.sale_id) ? '/celebrate?sale=' + d.sale_id : '/celebrate';
  }
  return routeFromUrl(d.deep_link ?? d.url);
}
