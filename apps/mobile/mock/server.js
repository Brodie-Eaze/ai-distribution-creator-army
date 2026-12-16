#!/usr/bin/env node
// Mock of the Creator Army mobile API (API.md) so the app runs end to end with no real server.
// Plain Node, no dependencies, everything in memory. All people, handles and amounts below are fake test data.
//
//   node mock/server.js            listens on :4010 (PORT to change)
//   Sign in with any email. The code is 246810. Use new@example.com for a brand new creator (onboarding path).
//   Step-up code (payout details, delete, sign out everywhere) is 135790.
//   MOCK_PUSH=1 also sends real pushes through the Expo push service to registered devices.

'use strict';
const http = require('http');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 4010);
const LOGIN_CODE = '246810';
const STEP_UP_CODE = '135790';
const BASE = '/api/m/v1';

// ---------- helpers ----------

const money = (cents) => ({
  cents,
  currency: 'aud',
  display: `AUD ${(cents / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
});
const iso = (msAgo = 0) => new Date(Date.now() - msAgo).toISOString().replace(/\.\d{3}Z$/, 'Z');
const H = 3600_000;
const D = 24 * H;
const token = () => crypto.randomBytes(32).toString('base64url'); // 43 chars
let seq = 1000;
const id = () => String(++seq);

class Fail extends Error {
  constructor(status, code, message, field) {
    super(message);
    Object.assign(this, { status, code, field });
  }
}
const fail = (status, code, message, field) => {
  throw new Fail(status, code, message, field);
};

const PLATFORM_HOSTS = {
  tiktok: /(^|\.)tiktok\.com$/,
  instagram: /(^|\.)instagram\.com$/,
  youtube: /(^|\.)(youtube\.com|youtu\.be)$/,
  x: /(^|\.)(x\.com|twitter\.com)$/,
  facebook: /(^|\.)(facebook\.com|fb\.watch)$/,
  linkedin: /(^|\.)linkedin\.com$/,
};
function parsePost(url) {
  let u;
  try {
    u = new URL(String(url || '').trim());
  } catch {
    fail(400, 'invalid_request', 'Paste the full https link to your post.', 'url');
  }
  if (u.protocol !== 'https:') fail(400, 'invalid_request', 'Paste the full https link to your post.', 'url');
  const platform = Object.keys(PLATFORM_HOSTS).find((p) => PLATFORM_HOSTS[p].test(u.hostname)) || null;
  return { url: u.toString(), platform };
}

// ---------- seed data ----------

const RULES = [
  { title: 'Disclose every post', why: 'Put #ad or "Paid partnership" where people see it before they read on.' },
  { title: 'Use your own voice', why: 'Say it the way you talk. Keep every claim as written in the kit.' },
  { title: 'No income claims', why: 'Never say what anyone will earn, or what you have earned.' },
  { title: 'Free workshop only', why: 'Your link goes to a free live workshop. Do not quote prices.' },
  { title: 'No fake urgency', why: 'No countdowns or "last chance" unless the team has said so.' },
  { title: 'No spam', why: 'No mass DMs, no comment flooding, no bought followers.' },
  { title: 'Real accounts only', why: 'Post from accounts you declared. One person, one account each.' },
  { title: 'Ask when unsure', why: 'If you are not sure a post is allowed, ask the team first.' },
];
const QUIZ = [
  ['You put #ad in the first line of your caption.', 'yes', 'Clear disclosure at the start is exactly right.'],
  ['You tell followers they could make $10k a month.', 'no', 'That is an income claim. Never say what anyone will earn.'],
  ['You explain the workshop in your own words and keep every claim as written.', 'yes', 'Own voice, same claims. Allowed.'],
  ['You DM 200 strangers your link in one afternoon.', 'no', 'Mass DMs are spam.'],
  ['You say "only 3 spots left" without the team saying so.', 'no', 'Fake urgency is not allowed.'],
  ['You post from the TikTok account you declared in the app.', 'yes', 'Declared accounts are the ones that count.'],
  ['You hide #ad at the end of 30 hashtags.', 'no', 'Disclosure must be easy to see.'],
  ['You ask the team before posting a reply you are unsure about.', 'yes', 'Asking first is always allowed.'],
  ['You quote a price in a story.', 'no', 'Your link goes to a free workshop. No prices.'],
  ['You share your link in your bio with "Paid partnership" shown.', 'yes', 'Disclosed link in bio. Allowed.'],
];
const WORKSHOP_IMAGE = 'data:image/png;base64,' + require('fs').readFileSync(require.resolve('./workshop.png')).toString('base64');
const KIT = [
  { id: '21', platform: 'instagram', type: 'caption', title: 'Most people use AI like a search bar', body: '#ad Most people use AI like a search bar. One question, one answer, close the tab.\n\nThe people getting ahead use it like a team that never clocks off. It writes, it follows up, it books the calls.\n\nFree live workshop this week. Link below.' },
  { id: '22', platform: 'tiktok', type: 'script', title: 'Three things I learned', body: '#ad Three things I learned at a free AI workshop this week. One. Most local businesses still answer every lead by hand. Two. The tools are simpler than they look. Three. You do not need to be technical to explain them. Link in bio if you want the next free session.' },
  { id: '23', platform: 'linkedin', type: 'post', title: 'For business owners', body: 'Paid partnership. If you own a local business and keep hearing about AI but do not know where to start, there is a free live workshop that walks through it step by step. No sales pitch on the call. I found it useful.' },
  { id: '24', platform: 'any', type: 'story', title: 'Quick story frame', body: '#ad Free live workshop on AI for local businesses. Tap the link to save your spot.' },
  { id: '25', platform: 'x', type: 'post', title: 'Short one', body: '#ad Went to a free workshop on how local businesses use AI to answer leads. Worth an hour.' },
];
// Sample pieces for the Post tab. Photos are the comp's sample creators, served from mock/kit. Order is the server's order.
const MEDIA = process.env.MOCK_ORIGIN || `http://localhost:${PORT}`;
// Creator links resolve to the mock's own /c/ page so the in-app browser can open them.
const PUBLIC = process.env.PUBLIC_URL || MEDIA;
const piece = (id, platform, type, title, body, media_kind, banner = false) => ({ id, platform, type, title, body, media_kind, banner });
KIT.push(
  piece('26', 'youtube', 'reel', 'Free workshop this Sunday', '#ad Sunday, 6:30 pm Brisbane time. Free. Bring your questions.', 'video', true),
  piece('27', 'instagram', 'reel', 'Why I stopped renting', '#ad I stopped renting and this is what I did instead. Link below.', 'video'),
  piece('28', 'tiktok', 'reel', '3 money myths', '#ad Three things I believed about money until last year. Number 2 cost me the most.', 'video'),
  piece('29', 'instagram', 'story', 'Workshop invite story', '#ad Free live workshop this Sunday. Tap the link to save your spot.', 'image'),
  piece('30', 'instagram', 'post', 'What becoming a partner means', '#ad People keep asking what I joined. Here is the short version.', 'image'),
  piece('31', 'tiktok', 'post', 'Side income, honestly', '#ad What side income actually looked like for me, month by month.', 'image'),
  piece('32', 'youtube', 'reel', 'Questions I get asked', '#ad Answering the five questions I get every week.', 'video'),
  piece('33', 'instagram', 'reel', 'My first workshop, honestly', '#ad I went in sceptical. Here is what the hour was actually like.', 'video'),
  piece('34', 'instagram', 'story', 'Save this for Sunday', '#ad Sunday, 6:30 pm Brisbane time. Free. Link in my bio.', 'image', true),
  piece('35', 'tiktok', 'reel', 'What nobody tells you', '#ad The part of side income nobody posts about.', 'video'),
  piece('36', 'facebook', 'story', 'Sunday reminder', '#ad Tonight. Free. Bring a notebook.', 'image'),
);
// The console's order: the workshop banner on top, Save this for Sunday as a banner halfway down.
KIT.unshift(...KIT.splice(KIT.findIndex((k) => k.id === '26'), 1));
KIT.splice(8, 0, ...KIT.splice(KIT.findIndex((k) => k.id === '34'), 1));
KIT.forEach((k, i) => {
  k.banner = !!k.banner;
  k.media_url = `${MEDIA}/mock-media/${String(i % 20).padStart(2, '0')}.jpg`;
  k.image_url = k.media_url;
  k.media_kind = k.media_kind || (k.type === 'script' ? 'video' : 'image');
});
const CHAR_LIMIT = { instagram: 2200, tiktok: 2200, linkedin: 3000, x: 280, youtube: 5000, facebook: 63206, any: 2200 };

function newCreator(email, fresh) {
  const code = fresh ? 'new-creator' : 'maya-6a9';
  const c = {
    id: id(),
    email,
    display_name: fresh ? 'New creator' : 'Maya Reid',
    photo_url: fresh ? null : `${MEDIA}/mock-media/08.jpg`,
    code,
    status: 'active',
    leaderboard_visible: true,
    payout: fresh ? null : { label: 'Bank account ending 678' },
    agreement_accepted_at: fresh ? null : iso(40 * D), agreement_version: fresh ? null : 'a1b2c3',
    quiz_passed_at: fresh ? null : iso(40 * D),
    device: null,
    demoNotificationsSetUp: !fresh,
    sessions: new Set(),
    show_amounts: false,
    topics: Object.fromEntries(
      ['registration', 'attended', 'sale', 'payout_sent', 'post_decision', 'application_decided', 'new_campaign', 'workshop_reminder', 'drop', 'announcement', 'security'].map((k) => [k, true]),
    ),
    links: [],
    accounts: [],
    terms_version: null,
    memberships: {},
    campaignPosts: [],
    reviewPosts: [],
    lessonsDone: new Set(fresh ? [] : ['1', '2', '3']),
    posted: {},
    postDays: [],
    notifications: [],
    payouts: [],
    seatSales: [],
    idem: new Map(),
    deleted: false,
  };
  if (!fresh) {
    c.postDays.push(day(Date.now() - D), day(Date.now() - 2 * D), day(Date.now() - 3 * D));
    c.links.push(link(c, 'Instagram', 'instagram', 352, 34), link(c, 'TikTok', 'tiktok', 60, 4));
    c.accounts.push({ id: id(), platform: 'tiktok', handle: 'maya.demo', verified: true, created_at: iso(30 * D) });
    c.accounts.push({ id: id(), platform: 'instagram', handle: 'maya.demo', verified: true, created_at: iso(30 * D) });
    c.terms_version = 'f00d';
    c.memberships['3'] = 'joined';
    c.campaignPosts.push(
      { id: id(), campaign_id: '3', account_id: c.accounts[1].id, platform: 'instagram', url: 'https://www.instagram.com/reel/MOCK1/', submitted_at: iso(D), status: 'approved', on_hold: false, views: 3140, earned: 628, available_on: iso(-13 * D), timeline: [] },
      { id: id(), campaign_id: '3', account_id: c.accounts[0].id, platform: 'tiktok', url: 'https://www.tiktok.com/@maya.demo/video/7300000000000000002', submitted_at: iso(2 * H), status: 'pending', on_hold: false, views: 2100, earned: 0, available_on: null, timeline: [] },
    );
    c.campaignPosts.push({ id: id(), campaign_id: '6', account_id: c.accounts[0].id, platform: 'tiktok', url: 'https://www.tiktok.com/@maya.demo/video/7300000000000000003', submitted_at: iso(18 * D), status: 'approved', on_hold: false, views: 12000, earned: 2400, available_on: iso(4 * D), timeline: [] });
    c.reviewPosts.push(
      { id: id(), platform: 'instagram', url: 'https://www.instagram.com/p/MOCK1/', status: 'approved', reason: null, note: null, submitted_at: iso(30 * D) },
      { id: id(), platform: 'instagram', url: 'https://www.instagram.com/p/MOCK2/', status: 'approved', reason: null, note: null, submitted_at: iso(28 * D) },
      { id: id(), platform: 'tiktok', url: 'https://www.tiktok.com/@maya.demo/video/7299', status: 'approved', reason: null, note: 'Nice clear #ad.', submitted_at: iso(27 * D) },
    );
    c.payouts.push({ id: id(), requested_at: iso(10 * D), cents: 1800, status: 'paid', reference: 'MOCK-0001' });
    const soldAt = iso();
    c.seatSales.push(
      { id: id(), partner_ref: 'Partner #1042', date: iso(40 * D), available_on: iso(26 * D), cents: 1800, payout_id: c.payouts[0].id },
      { id: id(), partner_ref: 'Partner #1086', date: soldAt, available_on: new Date(Date.parse(soldAt) + 14 * D).toISOString(), cents: 6480 },
      { id: id(), partner_ref: 'Partner #1091', date: iso(1 * D), available_on: new Date(Date.parse(iso(1 * D)) + 14 * D).toISOString(), cents: 6480 },
    );
    for (const p of c.campaignPosts) {
      p.timeline.push({ at: p.submitted_at, kind: 'submitted', text: 'Submitted' });
      p.timeline.push({ at: iso(1 * D), kind: 'snapshot', text: `${p.views.toLocaleString()} views reported`, source: 'You reported', status: 'pending' });
      if (p.status === 'approved') p.timeline.push({ at: iso(7 * D), kind: 'approved', text: 'Approved' }, { at: iso(7 * D), kind: 'earning', text: `Earned ${money(p.earned).display}` });
    }
    note(c, 'sale_made', 'You made a sale', 'Commission lands in 14 days.', 'creatorarmy://earnings', 12 * 60000, true).sale_id = c.seatSales[1].id;
    note(c, 'registration', 'New sign-up', 'From Instagram', 'creatorarmy://earnings/results?range=30', 2 * H);
    note(c, 'payout_sent', 'Payout sent', 'Your transfer was sent.', 'creatorarmy://earnings', 10 * D, true);
    note(c, 'new_campaign', 'New paid campaign', 'Summer workshop clips', 'creatorarmy://campaigns/3', 12 * D, true);
  }
  return c;
}

function link(c, label, source, clicks = 0, registrations = 0) {
  return {
    id: id(),
    label,
    source,
    campaign: source,
    url: `${PUBLIC}/c/${c.code}?utm_source=${source}&utm_campaign=${encodeURIComponent(label.toLowerCase().replace(/\s+/g, '-'))}`,
    archived_at: null,
    clicks,
    registrations,
    attended: Math.floor(registrations / 2),
    partners: registrations > 5 ? 1 : 0,
    earned: [],
    conversion: clicks ? Math.round((registrations / clicks) * 1000) / 10 : 0,
  };
}

function note(c, key, title, body, deep_link, ago = 0, read = false) {
  const n = { id: id(), key, title, body, deep_link, created_at: iso(ago), read_at: read ? iso(ago) : null };
  c.notifications.unshift(n);
  c.notifications.sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (process.env.MOCK_PUSH === '1' && c.device) {
    // Expo push service. No PII in the payload: title, body and deep link only.
    fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: c.device.push_token, title, body, data: { deep_link: key === 'sale_made' || key === 'sale' ? 'creatorarmy://celebrate' : deep_link }, badge: c.notifications.filter((x) => !x.read_at).length }),
    }).catch((e) => console.log('push failed', e.message));
  }
  return n;
}

const CAMPAIGNS = [
  { id: '3', title: 'Summer workshop clips', payout_type: 'cpm', payout_label: 'Per 1,000 views', rate_cents: 200, rate_line: '$2.00 per 1,000 views, up to $50.00 per post', requirements: ['Say #ad in the first line', 'Show the workshop link in your bio', 'At least 20 seconds long', 'Use your own voice', 'No income claims'], platforms: ['tiktok', 'instagram', 'youtube'], created: 0, opens: null, closed: false, apply: false, terms: [['You earn', '$2.00 per 1,000 views'], ['Minimum and maximum per post', '$1.00 to $50.00'], ['Minimum views', '1,000'], ['Tracking window', '30 days after you submit'], ['Submit window', 'Ends 11 Jan'], ['Review time', 'Up to 3 business days'], ['Post limit', '5 posts'], ['Platforms', 'TikTok, Instagram, YouTube'], ['Budget left', 'Some budget left']] },
  { id: '4', title: 'Founders story series', payout_type: 'flat', payout_label: 'Per post', rate_cents: 2500, rate_line: '$25.00 per approved post', requirements: ['Talk about why you joined', 'Say #ad in the first line', 'LinkedIn only'], platforms: ['linkedin'], created: 2, opens: null, closed: false, apply: true, terms: [['You earn', '$25.00 per approved post'], ['Post limit', '2 posts'], ['Platforms', 'LinkedIn'], ['Review time', 'Up to 5 business days']] },
  { id: '5', title: 'New year kickoff', payout_type: 'cpm', payout_label: 'Per 1,000 views', rate_cents: 150, rate_line: '$1.50 per 1,000 views, up to $40.00 per post', requirements: ['Say #ad in the first line', 'Mention the January workshop'], platforms: ['tiktok', 'instagram', 'youtube'], created: 1, opens: iso(-10 * D), closed: false, apply: false, terms: [['You earn', '$1.50 per 1,000 views'], ['Dates', 'Opens 1 Jan 2027']] },
  { id: '6', title: 'Launch week clips', payout_type: 'cpm', payout_label: 'Per 1,000 views', rate_cents: 200, rate_line: '$2.00 per 1,000 views', requirements: [], platforms: ['tiktok'], created: 40, opens: null, closed: true, apply: false, terms: [['You earn', '$2.00 per 1,000 views']] },
];
const TERMS_DOC = { version: 'f00d', markdown: '# Campaign terms\n\nThese terms cover every paid campaign.\n\n- You are paid only for posts the team approves.\n- Views are counted for the tracking window shown on each campaign.\n- Every post must carry clear disclosure.\n- The team can hold or reverse earnings for posts that break the rules.' };

function campaignState(c, k) {
  const m = c.memberships[k.id];
  if (k.closed) return { label: 'Closed', enabled: false };
  if (k.opens && new Date(k.opens) > new Date()) return { label: `Opens ${new Date(k.opens).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}`, enabled: false };
  if (m === 'joined') return { label: 'Joined', enabled: true };
  if (m === 'pending') return { label: 'Pending', enabled: false };
  return { label: k.apply ? 'Apply' : 'Join', enabled: true };
}

function cta(c, k) {
  const m = c.memberships[k.id];
  const posts = c.campaignPosts.filter((p) => p.campaign_id === k.id);
  if (k.closed) return { kind: 'closed', label: 'This campaign is closed', enabled: false, reason: null };
  if (k.opens && new Date(k.opens) > new Date()) return { kind: 'opens', label: 'Opens soon', enabled: false, reason: `Opens ${new Date(k.opens).toLocaleDateString('en-AU')}` };
  if (c.terms_version !== TERMS_DOC.version) return { kind: 'accept_terms', label: 'Read and accept the terms', enabled: true, reason: null };
  if (m === 'pending') return { kind: 'pending_review', label: 'Application sent', enabled: false, reason: 'The team is reviewing your application.' };
  if (!m) return k.apply ? { kind: 'apply', label: 'Apply', enabled: true, reason: null } : { kind: 'join', label: 'Join campaign', enabled: true, reason: null };
  const accounts = c.accounts.filter((a) => k.platforms.includes(a.platform));
  if (!accounts.length) return { kind: 'add_account', label: `Add your ${k.platforms[0] === 'tiktok' ? 'TikTok' : k.platforms[0]} account`, enabled: true, reason: null };
  if (posts.length >= 5) return { kind: 'post_cap', label: 'Post limit reached', enabled: false, reason: 'You have used every post for this campaign.' };
  return { kind: 'submit', label: 'Submit a post', enabled: true, reason: null };
}

function campaignDetail(c, k) {
  return {
    id: k.id,
    title: k.title,
    brief_markdown: `## The brief\n\nTell people about the free live workshop in your own words.\n\n${k.requirements.map((r) => `- ${r}`).join('\n')}`,
    terms: k.terms.map(([label, value]) => ({ label, value })),
    cta: cta(c, k),
    can_leave: c.memberships[k.id] === 'joined' && !c.campaignPosts.some((p) => p.campaign_id === k.id),
    declined_reason: c.memberships[k.id] === 'declined' ? 'Your application was not approved this time.' : null,
    accounts: c.accounts.filter((a) => k.platforms.includes(a.platform)).map(({ id, platform, handle, verified }) => ({ id, platform, handle, verified })),
    terms_doc: TERMS_DOC,
    posts: c.campaignPosts.filter((p) => p.campaign_id === k.id).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at)).map(postRowBrief),
  };
}
const postRowBrief = (p) => ({ id: p.id, platform: p.platform, submitted_at: p.submitted_at, status: p.status, on_hold: p.on_hold, views: p.views, earned: money(p.earned) });

function campaignPostRow(p) {
  const k = CAMPAIGNS.find((x) => x.id === p.campaign_id);
  return { kind: 'campaign', id: p.id, campaign_title: k ? k.title : 'Campaign', platform: p.platform, url: p.url, status: p.status, on_hold: p.on_hold, views: p.views, earned: money(p.earned), available_on: p.available_on, submitted_at: p.submitted_at };
}
function reviewPostRow(p) {
  return { kind: 'review', id: p.id, campaign_title: null, platform: p.platform, url: p.url, status: p.status === 'changes' ? 'rejected' : p.status, reason: p.reason, note: p.note, submitted_at: p.submitted_at };
}

function postDetail(p) {
  const k = CAMPAIGNS.find((x) => x.id === p.campaign_id);
  const closes = new Date(new Date(p.submitted_at).getTime() + 30 * D);
  return { id: p.id, campaign: { id: k.id, title: k.title }, platform: p.platform, url: p.url, status: p.status, on_hold: p.on_hold, views: p.views, earned: money(p.earned), window_open: closes > new Date(), window_closes_at: closes.toISOString(), timeline: p.timeline, series: [{ views: p.views }] };
}

function commissionState(c, line) {
  if (line.payout_id) return c.payouts.find(p => p.id === line.payout_id)?.status === 'paid' ? 'Paid' : 'Payout requested';
  if (!line.available_on) return 'Pending';
  const ready = new Date(line.available_on);
  return ready <= new Date() ? 'Available' : 'Pending until ' + ready.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
}

function earnings(c) {
  const availableSeat = c.seatSales.filter((s) => new Date(s.available_on) <= new Date()).reduce((a, s) => a + s.cents, 0);
  const availableCampaign = c.campaignPosts.filter((p) => p.status === 'approved' && p.available_on && new Date(p.available_on) <= new Date()).reduce((a, p) => a + p.earned, 0);
  const open = c.payouts.find((p) => p.status === 'requested');
  const paid = c.payouts.filter((p) => p.status === 'paid').reduce((a, p) => a + p.cents, 0);
  const pending = c.seatSales.filter((s) => new Date(s.available_on) > new Date()).reduce((a, s) => a + s.cents, 0) + c.campaignPosts.filter((p) => p.status === 'approved' && (!p.available_on || new Date(p.available_on) > new Date())).reduce((a, p) => a + p.earned, 0);
  const available = Math.max(0, availableSeat + availableCampaign - paid - (open ? open.cents : 0));
  let why = null;
  if (!c.payout) why = 'Add your payout details in Me to request a payout.';
  else if (open) why = `You asked for ${money(open.cents).display} on ${new Date(open.requested_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}. It shows as paid here once the transfer is sent.`;
  else if (available <= 0) why = 'Nothing is available to pay out yet.';
  return { available: money(available), pending: money(pending), paid: money(paid), owed: money(0), can_request: !why, why_not: why, open, availableCents: available };
}
const payoutRow = (p) => ({ id: p.id, requested_at: p.requested_at, amount: money(p.cents), status: p.status, reference: p.reference });

function pathFor(c) {
  const steps = [
    { key: 'agreement', title: 'Sign the creator agreement', why: 'Read it and accept it once.', done: !!c.agreement_accepted_at },
    { key: 'rules', title: 'Pass the rules check', why: 'Ten quick scenarios. Nine right to pass. Unlocks your links.', done: !!c.quiz_passed_at },
    { key: 'notifications', title: 'Turn on notifications', why: 'Hear about sign-ups, new posts and payouts.', done: !!c.device || c.demoNotificationsSetUp, optional: true },
    { key: 'links', title: 'Make a link for each platform', why: 'One tracking link per platform shows you where people come from.', done: c.links.some((l) => !l.archived_at) },
  ];
  return { done: steps.filter((s) => s.done).length, of: steps.length, steps };
}

function meBody(c) {
  return { id: c.id, display_name: c.display_name, photo_url: c.photo_url ?? null, code: c.code, status: c.status, main_link: c.agreement_accepted_at && c.quiz_passed_at ? `${PUBLIC}/c/${c.code}` : null, leaderboard_visible: c.leaderboard_visible, payout_details: c.payout ? { on_file: true, label: c.payout.label } : { on_file: false, label: null }, path: pathFor(c) };
}

function kitItem(c, k) {
  const l = c.links.find((x) => !x.archived_at && x.source === k.platform);
  const url = l ? l.url : `${PUBLIC}/c/${c.code}`;
  const copy_text = c.quiz_passed_at ? `${k.body}\n\n${url}` : k.body;
  const limit = CHAR_LIMIT[k.platform] || 2200;
  return { ...k, copy_text, char_count: copy_text.length, char_limit: limit, over_limit: copy_text.length > limit, posted_count: c.posted[k.id] || 0 };
}

function results(c, range) {
  const days = range === 'all' ? 60 : Number(range);
  const active = c.links.filter((l) => !l.archived_at);
  const scale = c.links.length ? Math.min(1, days / 30) : 0;
  const sum = (f) => Math.round(active.reduce((a, l) => a + l[f], 0) * scale);
  const current = { clicks: sum('clicks'), registrations: sum('registrations'), attended: sum('attended'), partners: sum('partners') };
  const previous = range === 'all' ? null : { clicks: Math.round(current.clicks * 0.8), registrations: Math.max(0, current.registrations - 2), attended: current.attended, partners: 0 };
  const label = range === 'all' ? 'all time' : `the last ${range} days`;
  const sentence = current.clicks === 0 ? `No clicks in ${label} yet.` : `In ${label} your links got ${current.clicks} clicks, ${current.registrations} sign-ups, ${current.attended} attended and ${current.partners} sales.`;
  const daily = Array.from({ length: Math.min(days, 90) }, (_, i) => {
    const d = new Date(Date.now() - (Math.min(days, 90) - 1 - i) * D);
    const clicks = current.clicks ? Math.max(0, Math.round(5 + 3 * Math.sin(i / 4) + (i % 3) - 1)) : 0;
    return { day: d.toISOString().slice(0, 10), clicks, registrations: current.clicks && i % 5 === 2 ? 1 : 0 };
  });
  const by = (l) => ({ label: l.label, clicks: Math.round(l.clicks * scale), registrations: Math.round(l.registrations * scale), attended: Math.round(l.attended * scale), partners: l.partners, earned: [], conversion: l.conversion });
  const events = current.clicks
    ? [
        { ts: iso(2 * H), kind: 'registration', text: `Workshop registration from ${active[0].label}`, amount: null },
        { ts: iso(3 * H), kind: 'click', text: `Click from Instagram on "${active[0].label}"`, amount: null },
        { ts: iso(26 * H), kind: 'attended', text: 'Attended the workshop', amount: null },
        { ts: iso(), kind: 'partner', text: 'Partner', amount: null },
        { ts: iso(), kind: 'commission', text: 'Commission', amount: money(6480) },
        { ts: iso(10 * D), kind: 'paid', text: 'Paid', amount: money(1800) },
      ]
    : [];
  const ms = [['First click', 1, 'clicks'], ['First sign-up', 1, 'registrations'], ['10 clicks', 10, 'clicks'], ['First attendee', 1, 'attended'], ['10 sign-ups', 10, 'registrations'], ['First sale', 1, 'partners'], ['100 clicks', 100, 'clicks'], ['50 sign-ups', 50, 'registrations']];
  const all = { clicks: active.reduce((a, l) => a + l.clicks, 0), registrations: active.reduce((a, l) => a + l.registrations, 0), attended: active.reduce((a, l) => a + l.attended, 0), partners: active.reduce((a, l) => a + l.partners, 0) };
  let nextSet = false;
  const milestones = ms.map(([label, target, f]) => {
    const have = all[f];
    const done = have >= target;
    const next = !done && !nextSet;
    if (next) nextSet = true;
    return { label, target, have, done, next };
  });
  return { range: String(range), current, previous, sentence, daily, by_link: [{ label: 'Main link', ...current, earned: [], conversion: 0 }, ...active.map(by)], by_platform: active.map((l) => ({ ...by(l), label: l.source[0].toUpperCase() + l.source.slice(1) })), events, milestones };
}

// ---------- state ----------

const creators = new Map(); // email -> creator
const sessions = new Map(); // token -> creator
const linkTokens = new Map(); // magic link token -> email

function creatorFor(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!creators.has(e)) creators.set(e, newCreator(e, e === 'new@example.com'));
  return creators.get(e);
}

// ---------- routing ----------

const routes = [];
const on = (method, pattern, fn, opts = {}) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), fn, ...opts });

function idem(c, req, fn) {
  const key = req.headers['idempotency-key'];
  if (!key) fail(400, 'invalid_request', 'Idempotency-Key header is required.');
  if (c.idem.has(key)) return c.idem.get(key);
  const r = fn();
  c.idem.set(key, r);
  return r;
}
function stepUp(body) {
  if (String(body.step_up_code || '') !== STEP_UP_CODE) fail(400, 'invalid_request', 'That code did not work. Check it or send a new one.', 'step_up_code');
}
const findOr404 = (x) => x || fail(404, 'not_found', 'Not found.');

// Auth
on('POST', '/auth/magic-link', ({ body }) => {
  const email = String(body.email || '').trim().toLowerCase();
  if (/^\S+@\S+\.\S+$/.test(email)) {
    const t = token();
    linkTokens.set(t, email);
    console.log(`\n  Magic link for ${email}: creatorarmy://auth?t=${t}\n  Or type code ${LOGIN_CODE}\n`);
  }
  return [202, { message: 'If that email belongs to a creator, a sign-in link is on its way. It works for 15 minutes.' }];
}, { open: true });

on('POST', '/auth/exchange', ({ body }) => {
  let email;
  if (body.token) {
    email = linkTokens.get(body.token);
    linkTokens.delete(body.token);
  } else if (String(body.code) === LOGIN_CODE && body.email) email = String(body.email).trim().toLowerCase();
  if (!email) fail(400, 'invalid_request', 'That code did not work. Check it or send a new link.', 'code');
  const c = creatorFor(email);
  if (c.deleted) fail(400, 'invalid_request', 'That code did not work. Check it or send a new link.', 'code');
  return issueSession(c);
}, { open: true });

for (const [provider, field] of [['apple', 'identity_token'], ['google', 'id_token']]) {
  on('POST', '/auth/' + provider, ({ body }) => {
    if (typeof body[field] !== 'string' || !body[field].trim()) fail(400, 'invalid_request', 'A sign-in token is required.', field);
    if (body[field] === 'unknown') fail(404, 'not_a_creator', 'No creator account is linked to this sign-in.');
    return issueSession(creatorFor('sam@example.com'));
  }, { open: true });
}

function issueSession(c) {
  const t = token();
  sessions.set(t, c);
  c.sessions.add(t);
  if (c.sessions.size > 1) note(c, 'new_device', 'New sign-in', 'Your account was signed in on a new device. If this was not you, sign out everywhere.', 'creatorarmy://me');
  return [200, { session_token: t, expires_at: iso(-60 * D), creator: { id: c.id, display_name: c.display_name, code: c.code } }];
}

on('POST', '/auth/step-up', () => {
  console.log(`\n  Step-up code: ${STEP_UP_CODE}\n`);
  return [202, { message: 'We sent a code to your email to confirm this change.', expires_at: iso(-10 * 60_000) }];
});
on('POST', '/auth/sign-out', ({ c, tok }) => {
  sessions.delete(tok);
  c.sessions.delete(tok);
  return [204];
});
on('POST', '/auth/sign-out-everywhere', ({ c, body }) => {
  stepUp(body);
  for (const t of c.sessions) sessions.delete(t);
  c.sessions.clear();
  c.device = null;
  return [204];
});

// Devices and notifications
on('POST', '/devices', ({ c, body }) => {
  if (!body.push_token) fail(400, 'invalid_request', 'push_token is required.', 'push_token');
  c.device = { id: id(), push_token: String(body.push_token), created_at: iso() };
  console.log(`  Device registered for ${c.display_name} (${body.platform})`);
  return [201, { id: c.device.id, created_at: c.device.created_at }];
});
on('DELETE', '/devices/:id', ({ c, p }) => {
  if (c.device && c.device.id === p.id) c.device = null;
  return [204];
});
on('GET', '/notifications', ({ c, q }) => {
  const limit = Math.min(100, Number(q.get('limit')) || 30);
  const start = Number(q.get('cursor') ? Buffer.from(q.get('cursor'), 'base64url').toString() : 0) || 0;
  const items = c.notifications.slice(start, start + limit);
  const next = start + limit < c.notifications.length ? Buffer.from(String(start + limit)).toString('base64url') : null;
  return [200, { unread: c.notifications.filter((n) => !n.read_at).length, items, next_cursor: next }];
});
on('POST', '/notifications/read', ({ c, body }) => {
  for (const n of c.notifications) if (body.all || (body.ids || []).includes(n.id)) n.read_at = n.read_at || iso();
  return [200, { unread: c.notifications.filter((n) => !n.read_at).length }];
});
const TOPIC_LABELS = { registration: 'Sign-ups on my link', attended: 'Workshop attendance', sale: 'Sales and commission', payout_sent: 'Payouts', post_decision: 'Post decisions', application_decided: 'Campaign applications', new_campaign: 'New campaigns', workshop_reminder: 'Workshop reminders', drop: 'Weekly drop', announcement: 'From the team', security: 'Security alerts' };
const prefs = (c) => ({ show_amounts: c.show_amounts, topics: Object.keys(TOPIC_LABELS).map((k) => ({ key: k, label: TOPIC_LABELS[k], enabled: k === 'security' ? true : c.topics[k], locked: k === 'security' })) });
on('GET', '/notification-preferences', ({ c }) => [200, prefs(c)]);
on('PUT', '/notification-preferences', ({ c, body }) => {
  if (typeof body.show_amounts === 'boolean') c.show_amounts = body.show_amounts;
  for (const [k, v] of Object.entries(body.topics || {})) if (k in c.topics && k !== 'security') c.topics[k] = !!v;
  return [200, prefs(c)];
});

// Me and home
on('GET', '/me', ({ c }) => [200, meBody(c)]);
on('PATCH', '/me', ({ c, body }) => {
  if (body.display_name !== undefined) {
    const n = String(body.display_name).trim();
    if (!n || n.length > 60) fail(400, 'invalid_request', 'Use 1 to 60 characters for your name.', 'display_name');
    c.display_name = n;
  }
  if (typeof body.leaderboard_visible === 'boolean') c.leaderboard_visible = body.leaderboard_visible;
  return [200, meBody(c)];
});
// Brisbane-day streak, the same shape as the real server. Marking a piece as posted today extends it.
const day = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' });
function posting(c) {
  const days = [...new Set(c.postDays)].sort().reverse();
  let streak = 0;
  if (days[0] === day(Date.now()) || days[0] === day(Date.now() - D)) {
    streak = 1;
    while (days[streak] === day(Date.parse(days[streak - 1] + 'T12:00:00Z') - D)) streak++;
  }
  return { streak, week: days.filter((d) => d >= day(Date.now() - 6 * D)).length, last_posted_on: days[0] ?? null, posted_today: days[0] === day(Date.now()) };
}
// Next Thursday-ish evening: 7:30 pm Brisbane (UTC+10, no daylight saving), at least two days out.
function nextWorkshop() {
  const t = new Date(Date.now() + 2 * D);
  t.setUTCHours(9, 30, 0, 0);
  while (t.getTime() < Date.now() + 2 * D) t.setUTCDate(t.getUTCDate() + 1);
  while (new Date(t.getTime() + 10 * H).getUTCDay() !== 4) t.setUTCDate(t.getUTCDate() + 1);
  return { starts_at: t.toISOString().replace(/\.\d{3}Z$/, 'Z'), label: 'Free live workshop', display: `${new Date(t.getTime() + 10 * H).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}, 7:30 pm Brisbane time` };
}
on('GET', '/home', ({ c }) => {
  const e = earnings(c);
  const r = results(c, '30');
  const path = pathFor(c);
  const step = path.steps.find((s) => !s.done);
  // While the path is unfinished the path card is the next move, so the server sends none.
  const next_move = step ? null : { title: 'Make your next post', why: "Today's pick is ready to copy below. Mark it as posted when it is live.", action: 'creatorarmy://content/kit' };
  return [200, {
    greeting_name: c.display_name,
    next_move,
    earnings: { available: e.available, pending: e.pending, paid: e.paid, owed: e.owed, can_request: e.can_request, why_not: e.why_not },
    post_of_day: c.quiz_passed_at ? kitItem(c, KIT[new Date().getDate() % KIT.length]) : null,
    open_tasks: c.quiz_passed_at ? [{ kind: 'drop', id: '12', title: 'Three things I learned' }, { kind: 'kit', id: '23', title: 'For business owners' }] : [],
    month: { ...r.current, sentence: r.sentence },
    rank: c.links.length ? { rank: 1, of: 42 } : { rank: null, of: null },
    announcements: [{ id: '3', title: 'Summer workshop clips is live', body_markdown: 'A new paid campaign is open on the board. Read the brief before you post.', pinned: true, created_at: iso(2 * D) }],
    next_workshop: nextWorkshop(),
    unread_notifications: c.notifications.filter((n) => !n.read_at).length,
    posting: posting(c),
  }];
});

// Onboarding
const AGREEMENT = { version: 'a1b2c3', text: '# Creator agreement\n\nThis is how you work with AI Distribution as a creator.\n\n- You promote a free live workshop with your own tracking link.\n- You are paid commission under this agreement when someone you referred joins as a partner.\n- You disclose every paid post.\n- You must be 18 or older.', disclosure: '## Disclosure rules\n\nPut **#ad** or **Paid partnership** where people see it before they read on.\n\n- First line of a caption, or said out loud in the first seconds of a video.\n- Never hidden in a pile of hashtags.' };
// The real API shape (backend/lib/mobile-data.js agreement and backend/lib/agreement.js accept), so the app is tested against it.
const CONSENTS = [['read', 'I have read the whole agreement, including the summary at the top.'], ['age', 'I am 18 or over.'], ['disclosure', "I will start every post that carries my link or code with #ad or the platform's paid partnership label."], ['claims', 'I will not make income claims, show earnings, or promise results for anyone.']];
const agreementBody = (c) => ({ published: true, version: AGREEMENT.version, text_markdown: AGREEMENT.text, summary_markdown: '', accepted: c.agreement_version === AGREEMENT.version, accepted_at: c.agreement_accepted_at || null, accepted_version: c.agreement_version || null, consents: CONSENTS.map(([key, label]) => ({ key, label })), disclosure_markdown: AGREEMENT.disclosure });
on('GET', '/auth/agreement', () => [200, { text_markdown: AGREEMENT.text }], { open: true });

on('GET', '/onboarding/agreement', ({ c }) => [200, agreementBody(c)]);
on('POST', '/onboarding/agreement', ({ c, body }) => {
  const name = String(body.typed_name || '').trim().replace(/\s+/g, ' ');
  if (!/^[\p{L}][\p{L}\p{M}'.\- ]{1,98}$/u.test(name) || name.split(' ').length < 2) fail(400, 'invalid_request', 'Type your full name, first and last.');
  if (!CONSENTS.every(([k]) => body.consents?.[k] === true)) fail(400, 'invalid_request', 'Tick every box to accept.');
  if ((body.version ?? body.agreement_version) !== AGREEMENT.version) fail(409, 'conflict', 'The agreement was updated. Reload to read the new version.');
  c.agreement_accepted_at = iso(); c.agreement_version = AGREEMENT.version;
  return [200, agreementBody(c)];
});
on('GET', '/onboarding/rules', ({ c }) => {
  const quiz = QUIZ.map(([q], i) => ({ i, q })).sort(() => Math.random() - 0.5);
  return [200, { passed_at: c.quiz_passed_at, rules: RULES, quiz, pass_mark: 9, total: 10 }];
});
on('POST', '/onboarding/rules', ({ c, body }) => {
  if (!c.agreement_accepted_at) fail(422, 'locked', 'Sign the creator agreement first.');
  const answers = body.answers || {};
  const res = QUIZ.map(([q, right, why], i) => ({ q, answer: answers[`q${i}`] || null, right: answers[`q${i}`] === right, why }));
  const score = res.filter((r) => r.right).length;
  if (score >= 9) c.quiz_passed_at = c.quiz_passed_at || iso();
  return [200, { passed: score >= 9, score, total: 10, results: res }];
});

// Links
function linksGate(c) {
  if (!c.quiz_passed_at) fail(422, 'locked', 'Your links unlock as soon as you pass. It takes about three minutes.');
}
on('GET', '/links', ({ c }) => {
  linksGate(c);
  const main = { url: `${PUBLIC}/c/${c.code}`, label: 'Main link', clicks: c.links.length ? 31 : 0, registrations: c.links.length ? 2 : 0 };
  return [200, { main, items: c.links, active: c.links.filter((l) => !l.archived_at).length, limit: 50 }];
});
on('POST', '/links', ({ c, body }) => {
  linksGate(c);
  const label = String(body.label || '').trim();
  if (!label || label.length > 60) fail(400, 'invalid_request', 'Use 1 to 60 characters for the label.', 'label');
  if (!['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x', 'email', 'other'].includes(body.source)) fail(400, 'invalid_request', 'Pick a platform.', 'source');
  if (c.links.filter((l) => !l.archived_at).length >= 50) fail(409, 'conflict', 'You can have 50 active links. Archive a link before adding or restoring another.');
  const l = link(c, label, body.source);
  c.links.push(l);
  return [201, l];
});
on('POST', '/links/:id/archive', ({ c, p }) => {
  const l = findOr404(c.links.find((x) => x.id === p.id));
  l.archived_at = iso();
  return [200, l];
});
on('POST', '/links/:id/restore', ({ c, p }) => {
  const l = findOr404(c.links.find((x) => x.id === p.id));
  if (c.links.filter((x) => !x.archived_at).length >= 50) fail(409, 'conflict', 'You can have 50 active links. Archive a link before adding or restoring another.');
  l.archived_at = null;
  return [200, l];
});

// Content
on('GET', '/content/kit', ({ c, q }) => {
  const pf = q.get('platform');
  const ty = q.get('type');
  const items = KIT.filter((k) => (!pf || k.platform === pf || k.platform === 'any') && (!ty || k.type === ty)).map((k) => kitItem(c, k));
  return [200, { items, platforms: ['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x'], types: ['caption', 'script', 'post', 'story'] }];
});
on('POST', '/content/kit/:id/posted', ({ c, p, body }) => {
  const k = findOr404(KIT.find((x) => x.id === p.id));
  if (k.platform === 'any' && !body.platform) fail(400, 'invalid_request', 'Pick the platform you posted on.', 'platform');
  c.posted[k.id] = (c.posted[k.id] || 0) + 1;
  c.postDays.push(day(Date.now()));
  return [200, { posted_count: c.posted[k.id] }];
});
const kitNote = (id, title, body, format = '', platform = null) => ({ id: String(id), title, body, format, platform });
on('GET', '/content/mine', () => [200, {
  kit: { persona: 'Fitness at home', intro: 'This is yours. It is built around home fitness and busy parents.', pieces: [],
    ideas: [kitNote(1, 'What an AI distribution partner does', 'Open: "Someone asked me what an AI distribution partner does."\n\nClose: "There is a free live workshop. My link is in my bio."', 'Talking to camera', 'tiktok'), kitNote(2, 'Find, close, deliver', 'Cut 1, the word Find.\n\nCut 2, the word Close.\n\nCut 3, the word Deliver.', 'Three quick cuts', 'instagram')],
    messages: [kitNote(3, 'The workshop', 'It is a free live workshop on Zoom.')], guidelines: [kitNote(4, 'Show it is paid', 'Put #ad where people see it first.')] },
  plan: PLAN.map(planRow)
}]);
const PLAN = [{ id: '1', title: 'First reel', brief: 'Say hello to camera.', platform: 'tiktok', due: '2026-12-23', state: 'make', label: 'To make', files: [], caption: '' }], held = new Map();
const planRow = ({ id, title, brief, platform, due, state, label, files }) => ({ id, title, brief, platform, due, state, label, file: files[0] || null, count: files.length });
on('GET', '/plan', () => [200, { ready: true, emails: false, most: 10, next: PLAN.find((i) => i.state === 'make')?.id ?? null, platforms: [['tiktok', 'TikTok'], ['instagram', 'Instagram'], ['youtube', 'YouTube'], ['x', 'X'], ['facebook', 'Facebook']].map(([id, name]) => ({ id, name })), items: PLAN.map(planRow) }]);
on('GET', '/plan/:id', ({ p }) => { const i = findOr404(PLAN.find((x) => x.id === p.id)); return [200, { ...planRow(i), ready: true, files: i.files, version: i.files.length ? 1 : 0, caption: i.caption, submitted: i.caption, link: null, copy_text: null, changes: [], reason: null, post_url: null, kit: null, earlier: [] }]; });
on('POST', '/plan/media', ({ raw }) => {
  const type = /filename=[\s\S]*?Content-Type: (image\/(?:png|jpeg|webp)|video\/(?:mp4|quicktime))/i.exec(raw.toString('latin1'))?.[1]?.toLowerCase();
  if (!type) fail(400, 'invalid_request', 'Upload an MP4 or MOV video, or a PNG, JPEG or WebP image.');
  const name = require('crypto').createHash('sha256').update(raw.subarray(raw.indexOf('\r\n\r\n') + 4, raw.lastIndexOf('\r\n--'))).digest('hex').slice(0, 40) + { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/quicktime': '.mov' }[type];
  held.set(name, type.split('/')[0]);
  return [200, { name, kind: held.get(name) }];
}, { multipart: true });
on('POST', '/plan/media/remove', ({ body }) => { held.delete(body.name); return [204]; });
on('POST', '/plan/send', ({ body }) => {
  const gone = (body.media || []).filter((f) => !held.has(f)), files = (body.media || []).map((name) => ({ name, kind: held.get(name) }));
  if (gone.length || !files.length) fail(400, 'invalid_request', 'Choose a video or an image.');
  const i = body.item ? findOr404(PLAN.find((x) => x.id === body.item)) : { id: String(PLAN.length + 1), title: body.caption.slice(0, 70), brief: 'Own idea', platform: body.platform, due: null };
  if (i.state === 'review' && i.caption !== body.caption) fail(409, 'conflict', 'Your draft is already in review.');
  Object.assign(i, { state: 'review', label: 'In review', files, caption: body.caption });
  if (!PLAN.includes(i)) PLAN.push(i);
  return [200, { id: i.id }];
});
on('GET', '/content/drop', () => [200, { items: [{ id: '12', section: 'Anyone', title: 'Three things I learned', script: '#ad Three things I learned at a free AI workshop this week. One. Most local businesses still answer every lead by hand. Two. The tools are simpler than they look. Three. You do not need to be technical to explain them. Link in my bio for the next free session.', steps: ['Copy the script', 'Say it in your own words. Keep every claim as written.', 'Post it with #ad and your tracking link'] }] }]);
on('GET', '/content/hooks', () => [200, { groups: [
  { section: 'Anyone', items: [{ id: '4', text: 'I went to a free workshop so you do not have to guess.' }, { id: '5', text: 'Nobody told me local businesses still do this by hand.' }] },
  { section: 'Business owners', items: [{ id: '6', text: 'If you miss calls after 5 pm, watch this.' }, { id: '7', text: 'The AI tool I wish I had in my first year.' }] },
] }]);
on('GET', '/content/offer', () => [200, {
  one_line: 'A free live workshop that shows people how to bring AI tools to local businesses.',
  model: ['Your link sends people to the free workshop.', 'The team runs the workshop live.', 'You are paid commission under your agreement when someone you referred joins as a partner.'],
  agents: ['Local business owners', 'People who want to help local businesses use AI'],
  workshop: ['Free to join', 'Live, about an hour', 'Questions answered on the call'],
  faq: [{ q: 'Is it really free?', a: 'Yes. The workshop is free to join.' }, { q: 'How much will I make?', a: 'We never say what anyone will earn. The workshop explains the program.' }],
}]);
on('GET', '/content/disclosure', () => [200, { markdown: AGREEMENT.disclosure }]);
const LESSONS = [['1', 'Start here', 'How the program works'], ['2', 'Start here', 'Your link and how it tracks'], ['3', 'Start here', 'Disclosure in practice'], ['4', 'Posting', 'Hooks that work'], ['5', 'Posting', 'Replying to comments']];
const lessons = (c) => ({ done: LESSONS.filter(([i]) => c.lessonsDone.has(i)).length, of: LESSONS.length, items: LESSONS.map(([i, section, title]) => ({ id: i, section, title, body_markdown: `A short lesson on **${title.toLowerCase()}**.\n\n- Watch the video.\n- Mark it as done when you finish.`, video: i === '1' ? { provider: 'youtube', embed_url: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ' } : null, done: c.lessonsDone.has(i) })) });
on('GET', '/lessons', ({ c }) => [200, lessons(c)]);
on('POST', '/lessons/:id/complete', ({ c, p }) => (findOr404(LESSONS.find(([i]) => i === p.id)), c.lessonsDone.add(p.id), [200, { done: true }]));
on('POST', '/lessons/:id/undo', ({ c, p }) => (findOr404(LESSONS.find(([i]) => i === p.id)), c.lessonsDone.delete(p.id), [200, { done: false }]));

// Campaigns
on('GET', '/campaigns', ({ c, q }) => {
  const list = [...CAMPAIGNS].sort((a, b) => (q.get('sort') === 'rate' ? b.rate_cents - a.rate_cents : a.created - b.created));
  return [200, { items: list.map((k) => ({ id: k.id, title: k.title, payout_type: k.payout_type, payout_label: k.payout_label, rate_line: k.rate_line, requirements: k.requirements.slice(0, 3), more_requirements: Math.max(0, k.requirements.length - 3), platforms: k.platforms, state: campaignState(c, k) })) }];
});
const camp = (p) => findOr404(CAMPAIGNS.find((k) => k.id === p.id));
on('GET', '/campaigns/:id', ({ c, p }) => [200, campaignDetail(c, camp(p))]);
on('POST', '/campaigns/terms', ({ c, body }) => {
  if (body.version !== TERMS_DOC.version || body.confirm !== true) fail(409, 'conflict', 'The record or agreement changed. Reload and try again.');
  c.terms_version = body.version;
  return [204];
});
on('POST', '/campaigns/detect', ({ c, body }) => {
  const { platform } = parsePost(body.url);
  const submittable = CAMPAIGNS.filter((k) => c.memberships[k.id] === 'joined' && (!platform || k.platforms.includes(platform)) && cta(c, k).kind !== 'post_cap').map((k) => ({ campaign_id: k.id, title: k.title, accounts: c.accounts.filter((a) => a.platform === platform).map(({ id, handle, verified }) => ({ id, handle, verified })) }));
  return [200, { platform, submittable }];
});
on('POST', '/campaigns/:id/join', ({ c, p }) => {
  const k = camp(p);
  if (k.apply) fail(409, 'conflict', 'This campaign needs an application.');
  if (c.terms_version !== TERMS_DOC.version) fail(409, 'conflict', 'Accept the campaign terms first.');
  c.memberships[k.id] = 'joined';
  return [200, campaignDetail(c, k)];
});
on('POST', '/campaigns/:id/apply', ({ c, p, body }) => {
  const k = camp(p);
  const pitch = String(body.pitch || '').trim();
  if (!pitch || pitch.length > 1000) fail(400, 'invalid_request', 'Write 1 to 1,000 characters.', 'pitch');
  c.memberships[k.id] = 'pending';
  setTimeout(() => {
    c.memberships[k.id] = 'joined';
    note(c, 'application_decided', 'Campaign application approved', k.title, `creatorarmy://campaigns/${k.id}`);
  }, 8000);
  return [200, campaignDetail(c, k)];
});
on('POST', '/campaigns/:id/leave', ({ c, p }) => {
  const k = camp(p);
  if (c.campaignPosts.some((x) => x.campaign_id === k.id)) fail(409, 'conflict', 'You cannot leave a campaign you have posted in.');
  delete c.memberships[k.id];
  return [200, campaignDetail(c, k)];
});
on('POST', '/campaigns/:id/submit', ({ c, p, body, req }) => idem(c, req, () => {
  const k = camp(p);
  if (cta(c, k).kind !== 'submit') fail(409, 'conflict', cta(c, k).reason || 'You cannot submit to this campaign right now.');
  const acct = c.accounts.find((a) => a.id === body.account_id && k.platforms.includes(a.platform));
  if (!acct) fail(400, 'invalid_request', 'Pick one of your accounts for this campaign.', 'account_id');
  const { url, platform } = parsePost(body.url);
  if (platform !== acct.platform) fail(400, 'invalid_request', `That link is not a ${acct.platform} post.`, 'url');
  if ([...creators.values()].some((x) => x.campaignPosts.some((y) => y.url === url))) fail(409, 'conflict', 'This post has already been submitted.', 'url');
  if (body.confirm !== true) fail(400, 'invalid_request', 'Confirm your post follows the requirements.', 'confirm');
  const at = body.posted_at ? new Date(body.posted_at) : new Date();
  if (isNaN(at) || at > new Date(Date.now() + 60_000)) fail(400, 'invalid_request', 'The posted time cannot be in the future.', 'posted_at');
  const post = { id: id(), campaign_id: k.id, account_id: acct.id, platform, url, submitted_at: iso(), status: 'approved', on_hold: false, views: 0, earned: 0, available_on: null, timeline: [{ at: iso(), kind: 'submitted', text: 'Submitted' }] };
  c.campaignPosts.unshift(post);
  return [201, { post_id: post.id, deep_link: `creatorarmy://posts/campaign/${post.id}` }];
}));

// Posts
on('GET', '/posts', ({ c, q }) => {
  const all = [...c.campaignPosts.map(campaignPostRow), ...c.reviewPosts.map(reviewPostRow)].sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
  const counts = { pending: 0, approved: 0, rejected: 0 };
  for (const r of all) counts[r.status]++;
  const status = q.get('status');
  return [200, { counts, items: status ? all.filter((r) => r.status === status) : all, next_cursor: null }];
});
on('GET', '/posts/campaign/:id', ({ c, p }) => [200, postDetail(findOr404(c.campaignPosts.find((x) => x.id === p.id)))]);
on('GET', '/posts/review/:id', ({ c, p }) => [200, reviewPostRow(findOr404(c.reviewPosts.find((x) => x.id === p.id)))]);
on('POST', '/posts/campaign/:id/views', ({ c, p, raw }) => {
  const post = findOr404(c.campaignPosts.find((x) => x.id === p.id));
  if (!postDetail(post).window_open) fail(409, 'conflict', 'The tracking window for this post has closed.');
  const m = raw.toString('latin1').match(/name="views"\r\n\r\n(\d+)/);
  if (!m) fail(400, 'invalid_request', 'Enter the view count as a whole number.', 'views');
  const hasShot = /name="screenshot"/.test(raw.toString('latin1'));
  post.views = Number(m[1]);
  post.timeline.push({ at: iso(), kind: 'snapshot', text: `${post.views.toLocaleString()} views reported${hasShot ? ' with a screenshot' : ''}`, source: 'You reported', status: 'pending' });
  return [200, postDetail(post)];
}, { multipart: true });

// Accounts
on('GET', '/accounts', ({ c }) => [200, { items: c.accounts.map((a) => ({ ...a, used: c.campaignPosts.some((p) => p.account_id === a.id) })), platforms: ['tiktok', 'instagram', 'youtube', 'x', 'facebook'] }]);
on('POST', '/accounts', ({ c, body }) => {
  const handle = String(body.handle || '').trim().replace(/^@/, '');
  if (!['tiktok', 'instagram', 'youtube', 'x', 'facebook'].includes(body.platform)) fail(400, 'invalid_request', 'Pick a platform.', 'platform');
  if (!/^[A-Za-z0-9._]{2,30}$/.test(handle)) fail(400, 'invalid_request', 'Use the handle as it shows on your profile.', 'handle');
  if (c.accounts.some((a) => a.platform === body.platform && a.handle.toLowerCase() === handle.toLowerCase())) fail(409, 'conflict', 'You already added that account.');
  const a = { id: id(), platform: body.platform, handle, verified: false, created_at: iso() };
  c.accounts.push(a);
  return [201, a];
});
on('DELETE', '/accounts/:id', ({ c, p }) => {
  const a = findOr404(c.accounts.find((x) => x.id === p.id));
  if (c.campaignPosts.some((x) => x.account_id === a.id)) fail(409, 'conflict', 'A post uses this account, so it cannot be removed.');
  c.accounts = c.accounts.filter((x) => x !== a);
  return [204];
});

// Results
on('GET', '/results', ({ c, q }) => {
  const range = ['7', '30', '90', 'all'].includes(q.get('range')) ? q.get('range') : '30';
  return [200, results(c, range)];
});
on('GET', '/leaderboard', ({ c }) => {
  const items = Array.from({ length: 10 }, (_, i) => ({ rank: i + 1, name: i % 3 === 1 ? 'Hidden creator' : `Creator ${String.fromCharCode(65 + i)}`, me: false, partners: Math.max(0, 4 - Math.floor(i / 2)), registrations: 40 - i * 3, clicks: 400 - i * 30 }));
  if (c.links.length) items.splice(0, 1, { rank: 1, name: c.leaderboard_visible ? c.display_name : 'Hidden creator', me: true, ...results(c, '30').current });
  return [200, { me: c.links.length ? { rank: 1, of: 42 } : { rank: null, of: null }, items }];
});

// Earnings and payouts
// Dev helper for screenshots: moves every pending commission to ready now. Not part of the real API.
on('POST', '/_mock/ready', ({ c }) => {
  for (const s of c.seatSales) if (new Date(s.available_on) > new Date()) s.available_on = iso(D);
  return [200, { ok: true }];
});
on('GET', '/earnings', ({ c, q }) => {
  const days = Math.min(365, Number(q.get('range')) || 30);
  const e = earnings(c);
  const series = Array.from({ length: days }, (_, i) => {
    const day = new Date(Date.now() - (days - 1 - i) * D).toISOString().slice(0, 10);
    const sales = c.seatSales.filter(s => s.date.startsWith(day)).reduce((sum, s) => sum + s.cents, 0);
    const posts = c.campaignPosts.filter(p => p.submitted_at.startsWith(day)).reduce((sum, p) => sum + p.earned, 0);
    return { day, earned: sales + posts };
  });
  return [200, {
    available: e.available, pending: e.pending, paid: e.paid, owed: e.owed,
    summary: `Pending ${e.pending.display}. Paid ${e.paid.display}.`,
    can_request: e.can_request, why_not: e.why_not,
    open_request: e.open ? payoutRow(e.open) : null,
    destination_label: c.payout ? c.payout.label.replace(/^Bank/, 'the bank') : null,
    series,
    seat_sales: c.seatSales.map(s => ({ id: s.id, partner_ref: s.partner_ref, available_on: s.available_on, date: s.date, amount: money(s.cents), state: commissionState(c,s), journey: { clicked_at: new Date(Date.parse(s.date) - 11 * D).toISOString(), workshop_at: new Date(Date.parse(s.date) - 7 * D).toISOString() } })),
    campaign_earnings: c.campaignPosts.filter(p => p.earned > 0).map(p => ({ date: p.submitted_at, campaign: CAMPAIGNS.find(k => k.id === p.campaign_id).title, post_id: p.id, amount: money(p.earned), state: commissionState(c,p), reversal: false })),
    history: c.payouts.map(payoutRow),
  }];
});
on('POST', '/payouts/request', ({ c, req }) => idem(c, req, () => {
  const e = earnings(c);
  if (!e.can_request) fail(409, 'conflict', e.why_not);
  const p = { id: id(), requested_at: iso(), cents: e.availableCents, status: 'requested', reference: null };
  c.payouts.unshift(p);
  for (const line of [...c.seatSales, ...c.campaignPosts.filter(post => post.status === 'approved' && post.earned > 0)]) {
    if (commissionState(c, line) === 'Available') line.payout_id = p.id;
  }
  setTimeout(() => {
    p.status = 'paid';
    p.reference = `MOCK-${p.id}`;
    note(c, 'payout_sent', 'Payout sent', c.show_amounts ? `${money(p.cents).display} was marked paid. Reference ${p.reference}.` : `Your payout was marked paid. Reference ${p.reference}.`, `creatorarmy://earnings/payouts/${p.id}`);
  }, 15000);
  return [201, { id: p.id, amount: money(p.cents), status: p.status, requested_at: p.requested_at }];
}));
on('GET', '/payouts/:id', ({ c, p }) => [200, payoutRow(findOr404(c.payouts.find((x) => x.id === p.id)))]);
on('GET', '/ledger.csv', ({ c }) => {
  const rows = [['date', 'type', 'amount', 'state'], ...c.seatSales.map((s) => [s.date, 'seat sale', (s.cents / 100).toFixed(2), commissionState(c,s)]), ...c.payouts.map((p) => [p.requested_at, 'payout', (-p.cents / 100).toFixed(2), p.status])];
  return [200, rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n', 'text/csv; charset=utf-8'];
});
on('PUT', '/payout-details', ({ c, body }) => {
  stepUp(body);
  if (c.payouts.some((p) => p.status === 'requested')) fail(409, 'conflict', 'You already have a payout request open. Change your details once it is paid.');
  if (body.other) c.payout = { label: 'Other method' };
  else {
    if (!String(body.account_name || '').trim()) fail(400, 'invalid_request', 'Enter the account name.', 'account_name');
    if (!/^\d{3}-?\d{3}$/.test(String(body.bsb || ''))) fail(400, 'invalid_request', 'Enter a 6 digit BSB.', 'bsb');
    if (!/^\d{5,10}$/.test(String(body.account_number || ''))) fail(400, 'invalid_request', 'Enter the account number.', 'account_number');
    c.payout = { label: `Bank account ending ${String(body.account_number).slice(-3)}` };
  }
  note(c, 'payout_details_changed', 'Payout details changed', 'If this was not you, contact the team now.', 'creatorarmy://me/payout');
  return [200, { on_file: true, label: c.payout.label }];
});

// Account deletion
on('GET', '/account/delete', ({ c }) => {
  const e = earnings(c);
  return [200, { available: e.available, open_request: e.open ? payoutRow(e.open) : null, blocked_reason: e.open ? 'You have a payout request open. Deletion can start once it is paid or cancelled.' : null, explain: ['Your links stop working and your hub closes.', 'Request anything available to pay out first.', 'Financial records are kept for the period the law and your agreement require, with your name and contact details removed.'] }];
});
on('POST', '/account/delete', ({ c, body, req }) => idem(c, req, () => {
  if (body.confirm !== 'DELETE') fail(400, 'invalid_request', 'Type DELETE to confirm.', 'confirm');
  stepUp(body);
  if (c.payouts.some((p) => p.status === 'requested')) fail(409, 'conflict', 'You have a payout request open. Deletion can start once it is paid or cancelled.');
  c.deleted = true;
  c.status = 'inactive';
  for (const t of c.sessions) sessions.delete(t);
  creators.delete(c.email);
  return [202, { status: 'deletion_requested', message: 'Your account is being deleted. We will email you when it is done.' }];
}));

// ---------- server ----------

function send(res, status, body, type) {
  const headers = { 'Cache-Control': 'no-store' };
  if (body === undefined) return res.writeHead(status, headers).end();
  if (type) return res.writeHead(status, { ...headers, 'Content-Type': type }).end(body);
  res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const chunks = [];
  let size = 0;
  req.on('data', (d) => {
    size += d.length;
    if (size > 6_000_000) req.destroy();
    chunks.push(d);
  });
  req.on('end', () => {
    const u = new URL(req.url, 'http://mock');
    const started = Date.now();
    try {
      const media = u.pathname.match(/^\/mock-media\/(\d\d)\.jpg$/);
      if (media) return send(res, 200, require('fs').readFileSync(require('path').join(__dirname, 'kit', media[1] + '.jpg')), 'image/jpeg');
      if (u.pathname.startsWith('/c/')) return send(res, 200, '<!doctype html><meta name=viewport content="width=device-width"><title>Creator link</title><body style="font:20px -apple-system;padding:40px">Creator link (mock)', 'text/html; charset=utf-8');
      if (!u.pathname.startsWith(BASE)) fail(404, 'not_found', 'Not found.');
      const path = u.pathname.slice(BASE.length) || '/';
      const route = routes.find((r) => r.method === req.method && r.re.test(path));
      if (!route) fail(404, 'not_found', 'Not found.');
      const raw = Buffer.concat(chunks);
      if (!route.multipart && raw.length > 20000) fail(413, 'too_large', 'That is too large.');
      let body = {};
      if (!route.multipart && raw.length) {
        try {
          body = JSON.parse(raw.toString('utf8'));
        } catch {
          fail(400, 'invalid_request', 'Send JSON.');
        }
      }
      let c = null;
      let tok = null;
      if (!route.open) {
        tok = (req.headers.authorization || '').replace(/^Bearer /, '');
        c = sessions.get(tok);
        if (!c) return send(res, 401, { error: { code: 'unauthorized', message: 'Please sign in again.' } });
      }
      const [status, out, type] = route.fn({ c, tok, body, raw, req, q: u.searchParams, p: path.match(route.re).groups || {} });
      send(res, status, out, type);
    } catch (e) {
      if (e instanceof Fail) send(res, e.status, { error: { code: e.code, message: e.message, ...(e.field ? { field: e.field } : {}) } });
      else {
        console.error(e);
        send(res, 500, { error: { code: 'server_error', message: 'Something went wrong on our side.' } });
      }
    }
    console.log(`${req.method} ${u.pathname}${u.search} ${res.statusCode} ${Date.now() - started}ms`);
  });
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Mock Creator Army API on http://localhost:${PORT}${BASE}`);
    console.log(`Sign in with any email and code ${LOGIN_CODE}. new@example.com starts a brand new creator.`);
  });
}

module.exports = { server, BASE, LOGIN_CODE, STEP_UP_CODE };
