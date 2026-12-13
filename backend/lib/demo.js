// The demo instance (DEMO_MODE=1) shows sample data to prospects. It is never set on the live service.
const on = (env = process.env) => env.DEMO_MODE === '1';
// Every variable that could make this process call GoHighLevel, Stripe, Expo push, Google or the email hook, or send people to a real workshop page.
const isOutbound = key => /^(GHL_|STRIPE_SECRET_KEY$|STRIPE_WEBHOOK_SECRET$|EXPO_ACCESS_TOKEN$|MOBILE_AUTH_EMAIL_HOOK$|GOOGLE_CLIENT_|WORKSHOP_URL$|ZOOM_)/.test(key);
function lock(env = process.env) {
  for (const key of Object.keys(env)) if (isOutbound(key)) delete env[key];
}
// Small print for the admin top bar and the creator portal footer. Empty on the live service.
const tag = (env = process.env) => on(env) ? '<span class="demo-tag">Sample data</span>' : '';
const foot = (env = process.env) => on(env) ? '<footer class="demo-foot"><span class="demo-tag">Sample data</span></footer>' : '';
module.exports = { on, lock, tag, foot, isOutbound };
