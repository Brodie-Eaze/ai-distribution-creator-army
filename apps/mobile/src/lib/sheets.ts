/** Root screens that open as sheets. Keep in step with the `presentation` options in app/_layout.tsx. */
const SHEETS = ['notifications', 'send', 'celebrate', 'disclosure', 'payouts/[id]', 'earnings-entry', 'payout-request'];

/** A page opened over a sheet becomes a sheet too and gets no Back button, so it needs its own Close. */
export function needsClose(routes: { key?: string; name: string }[], key?: string) {
  const at = routes.findIndex((r) => r.key === key);
  return key !== undefined && at > 0 && !SHEETS.includes(routes[at].name) && routes.slice(0, at).some((r) => SHEETS.includes(r.name));
}
