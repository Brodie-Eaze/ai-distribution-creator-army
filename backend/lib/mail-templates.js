// Every system email in affiliate spec section 4: creator emails (4.1), registrant emails (4.2) and owner alerts (4.3).
// Each template is a pure function of its variables, so the same code renders the live email, the admin preview and the tests.
// Voice: plain short sentences, no dashes, no hype, no income claims, one button. Creator emails never state the price or say "seat".
// locked: an account email the creator cannot switch off, so it has no unsubscribe line and ignores an unsubscribe.
const { layout } = require('./mail-layout');

// A value a person typed must never contain a merge tag, or the outbox would try to fill it.
const clean = v => String(v ?? '').replace(/\{\{/g, '{ {').replace(/\}\}/g, '} }');
const aud = cents => `A$${(Number(cents) / 100).toFixed(2)}`;
const hi = v => ({ t: 'p', text: `Hi ${clean(v.first_name || 'there')},` });
const p = text => ({ t: 'p', text });
const steps = v => ({ t: 'list', items: (v.open_steps || []).map(clean) });
// Date and time come from the computed custom values (next_session_*). When there is no upcoming session the sentence is left out.
const nextWorkshop = (v, lead) => v.cv?.next_session_date ? [p(`${lead} ${clean(v.cv.next_session_date)}${v.cv.next_session_time ? ' at ' + clean(v.cv.next_session_time) : ''}${v.cv.next_session_timezone ? ' (' + clean(v.cv.next_session_timezone) + ')' : ''}.`)] : [];
const btn = (label, url) => ({ label, url });

const C = (key, name, locked, audience, source, subject, build) => ({ key, name, locked, audience, source, subject, build });
const T = [
  // ---- 4.1 Creator emails ----
  C('creator.applied', 'Application received', true, 'applicant', 'notification', () => 'We got your application', v => ({
    pre: 'We read every application.', blocks: [hi(v), p('Thanks for applying to Creator Army. We read every application.'),
      p(v.review_days ? `You will hear from us within ${clean(v.review_days)} days.` : 'You will hear from us as soon as we have read yours.'), p('You do not need to do anything now.')] })),
  C('creator.interview', 'Interview invite', true, 'applicant', 'notification', () => 'Book your Creator Army interview', v => ({
    pre: 'Pick a time that suits you.', blocks: [hi(v), ...INTERVIEW_MESSAGE.split('\n\n').map(p)],
    button: btn('Pick a time', v.interview_url) })),
  C('creator.approved', 'Approved, welcome', true, 'creator', 'notification', () => "You're in. Here's how to start", v => ({
    pre: 'Three steps get your link working.', blocks: [hi(v), p('Welcome to Creator Army. We would like you to start posting.'), p('Three steps get your link working:'),
      { t: 'list', items: ['Read and accept the creator agreement.', 'Take the rules check.', 'Grab your link.'] },
      p(`Prefer your phone? Get the app at ${clean(v.app_url)}.`), p('Questions? Reply to this email and we will answer.')],
    button: btn('Start setup', v.onboarding_url) })),
  C('creator.signin', 'Sign-in link', true, 'creator', 'notification', () => 'Your sign-in link', v => ({
    pre: 'Use the button to sign in.', blocks: [hi(v), p('You asked for a link to sign in to Creator Army.'), p('Any earlier sign-in link has stopped working. If you did not ask for this, you can ignore it.')],
    button: btn('Sign in', v.signin_url) })),
  C('creator.declined', 'Application declined', true, 'applicant', 'notification', () => 'About your Creator Army application', v => ({
    pre: 'Thank you for applying.', blocks: [hi(v), p('Thanks for applying. We are not able to take you on this time.'), ...(v.decline_reason ? [p(`From the team: ${clean(v.decline_reason)}`)] : []),
      p('You are welcome to apply again after 30 days.')] })),
  C('creator.onboarding_1', 'Setup reminder 1', false, 'creator', 'notification', () => 'Two steps left before your link works', v => ({
    pre: 'Your link switches on when these are done.', blocks: [hi(v), p('Your link switches on once the open steps below are done.'), steps(v)], button: btn('Finish setup', v.start_url) })),
  C('creator.onboarding_2', 'Setup reminder 2', false, 'creator', 'notification', () => 'Your link is ready when you are', v => ({
    pre: 'A few steps are still open.', blocks: [hi(v), p('Your link is ready as soon as these steps are done.'), steps(v),
      p('The workshop is a free live session where we show the AI agents working and explain how partners get paid.'), ...nextWorkshop(v, 'The next one runs on')], button: btn('Finish setup', v.start_url) })),
  C('creator.onboarding_3', 'Setup reminder 3', false, 'creator', 'notification', () => 'Still want to post for us?', v => ({
    pre: 'This is the last reminder.', blocks: [hi(v), p('This is the last reminder we will send. These steps are still open:'), steps(v), p('Reply if something is stopping you.')], button: btn('Finish setup', v.start_url) })),
  C('creator.onboarded', 'Setup complete', true, 'creator', 'notification', () => "You're all set", v => ({
    pre: 'Your link is live.', blocks: [hi(v), p('Setup is done. This is your link:'), { t: 'link', text: clean(v.link), url: v.link }, ...nextWorkshop(v, 'The next workshop is on'),
      p('You will find posts ready to share in the content kit.'), p('One rule on every post: start with #ad or use the platform\'s paid partnership label.')],
    button: btn('Open the content kit', v.content_url) })),
  C('creator.first_signup', 'First sign-up through your link', false, 'creator', 'notification', () => 'Someone signed up through your link', v => ({
    pre: 'Your first sign-up.', blocks: [hi(v), p(`${clean(v.who || 'Someone')} signed up for the workshop through your link.`), ...nextWorkshop(v, 'The workshop is on'),
      p('You will get a note if they join as a partner.')], button: btn('See your results', v.results_url) })),
  C('creator.commission_created', 'Commission created', true, 'creator', 'notification', () => 'You earned a commission', v => ({
    pre: `${aud(v.amount_cents)} commission.`, blocks: [hi(v), { t: 'facts', rows: [['Commission', aud(v.amount_cents)], ['Payable on', clean(v.payable_date)]] },
      p(`It becomes payable on ${clean(v.payable_date)} once the ${clean(v.hold_days || 14)} day hold ends.`)], button: btn('See your earnings', v.earnings_url) })),
  C('creator.commission_payable', 'Commission ready to be paid', true, 'creator', 'notification', () => 'Your commission is ready to be paid', v => ({
    pre: `${aud(v.amount_cents)} is payable now.`, blocks: [hi(v), { t: 'facts', rows: [['Payable now', aud(v.amount_cents)]] },
      p(v.has_payout_details ? 'It will be in your next payout.' : 'We need your payout and tax details before we can pay you. It takes a minute.')],
    button: v.has_payout_details ? btn('See your earnings', v.earnings_url) : btn('Add payout details', v.payout_url) })),
  C('creator.commission_held', 'Commission held for a check', true, 'creator', 'notification', () => "We're checking a commission", v => ({
    pre: 'A quick check before it can be paid.', blocks: [hi(v), { t: 'facts', rows: [['Commission', aud(v.amount_cents)]] }, p('This commission needs a quick check before it can be paid.'),
      p(v.check_days ? `It usually takes ${clean(v.check_days)} days.` : 'We will tell you as soon as it is done.')], button: btn('See your earnings', v.earnings_url) })),
  C('creator.commission_reversed', 'Commission changed', true, 'creator', 'notification', () => 'A commission has changed', v => ({
    pre: 'A commission amount changed.', blocks: [hi(v), { t: 'facts', rows: [['Was', aud(v.old_cents)], ['Now', aud(v.new_cents)]] },
      p('This happens when a payment is refunded or reversed.'), ...(v.owed_cents ? [p(`This commission was already paid, so ${aud(v.owed_cents)} is owed back. It comes off your next payout.`)] : [])],
    button: btn('See your earnings', v.earnings_url) })),
  C('creator.kit_ready', 'Kit ready', true, 'creator', 'notification', () => 'Your kit is ready', v => ({
    pre: 'Ideas, scripts and content picked for you.', blocks: [hi(v), p('We have put together a kit for you. It has content ideas with talk tracks, pieces you can recreate, lines you can use as written and the rules to post by.'),
      p('It is in your portal and in the app.')], button: btn('Open your kit', v.kit_url) })),
  C('creator.plan_ready', 'Plan ready', true, 'creator', 'notification', () => 'Your content plan is ready', v => ({
    pre: 'See what to make next.', blocks: [hi(v), p(Number(v.plan_count) === 1 ? 'There is a new piece on your content plan.' : `There are ${clean(v.plan_count)} new pieces on your content plan.`),
      p('Make each one, send us the draft, and we will tell you when it is approved to post.')], button: btn('See your plan', v.plan_url) })),
  C('creator.draft_approved', 'Draft approved', true, 'creator', 'notification', () => 'Your draft is approved', v => ({
    pre: 'You can post it now.', blocks: [hi(v), p(`Your draft for "${clean(v.plan_title)}" is approved. You can post it now.`), p('Copy the caption and your link from your plan, then paste the live post link there once it is up.')],
    button: btn('Get the caption and link', v.plan_url) })),
  C('creator.draft_declined', 'Draft declined', true, 'creator', 'notification', () => 'Your draft needs a change', v => ({
    pre: 'Please send a new version.', blocks: [hi(v), p(`Your draft for "${clean(v.plan_title)}" needs a change before you post it.`), p(`From the team: ${clean(v.draft_reason)}`)],
    button: btn('Send a new version', v.plan_url) })),
  C('creator.draft_closed', 'Draft declined for good', true, 'creator', 'notification', () => 'We are not going ahead with a draft', v => ({
    pre: 'Please do not post it.', blocks: [hi(v), p(`We are not going ahead with "${clean(v.plan_title)}". Please do not post it.`), p(`From the team: ${clean(v.draft_reason)}`)],
    button: btn('See your plan', v.plan_url) })),
  C('creator.paid', 'Payout sent', true, 'creator', 'notification', () => "We've paid you", v => ({
    pre: `${aud(v.amount_cents)} is on its way.`, blocks: [hi(v), { t: 'facts', rows: [['Amount', aud(v.amount_cents)], ['Date', clean(v.paid_date)], ['Reference', clean(v.reference || 'None')], ['Account ending', clean(v.last3 || 'On file')]] },
      p('Thanks for posting for us.')], button: btn('See your earnings', v.earnings_url) })),
  C('creator.agreement_updated', 'Agreement updated', true, 'creator', 'notification', () => "We've updated the creator agreement", v => ({
    pre: 'Read what changed.', blocks: [hi(v), p("We've updated the creator agreement. Here is what changed:"), { t: 'quote', text: clean(v.change_summary) },
      p(v.material ? `Your links keep working until ${clean(v.effective_date)}. Accept the new version before then.` : 'You do not need to do anything.')], button: btn('Read and accept', v.agreement_url) })),
  C('creator.agreement_ready', 'Agreement ready to accept', true, 'creator', 'notification', () => 'The creator agreement is ready', v => ({
    pre: 'Step 1 of your setup is open.', blocks: [hi(v), p('The creator agreement is ready to read and accept. It is step 1 of your setup.'), p('Once it is accepted, carry on with the rest of your setup.')],
    button: btn('Read and accept', v.agreement_url) })),
  C('creator.workshop_changed', 'Workshop time changed', false, 'creator', 'notification', () => 'The workshop time has changed', v => ({
    pre: 'New time for the workshop.', blocks: [hi(v), { t: 'strike', text: clean(v.old_time) }, { t: 'facts', rows: [['New time', clean(v.new_time)]] },
      p('Your link has not changed. Anyone who signed up has been told.')], button: btn('Open your portal', v.dashboard_url) })),
  C('creator.link_paused', 'Link paused', true, 'creator', 'notification', () => 'One of your links is paused', v => ({
    pre: 'A link is paused.', blocks: [hi(v), p(`Your link ${clean(v.link_name)} is paused.`), ...(v.reason ? [p(`Reason: ${clean(v.reason)}`)] : []),
      p('Clicks still go to the workshop page, but they do not credit you while the link is paused.'), p('Reply to this email to talk to us.')], button: btn('Open your portal', v.dashboard_url) })),
  C('creator.inactive_30', 'New posts ready', false, 'creator', 'notification', () => 'New posts ready for you', v => ({
    pre: 'Fresh posts in the content kit.', blocks: [hi(v), p('There are new posts in the content kit:'), { t: 'list', items: (v.posts || []).slice(0, 3).map(clean) }], button: btn('See posts', v.content_url) })),

  // ---- 4.2 Registrant emails (people who sign up for the workshop) ----
  C('registrant.confirmed', 'Registration confirmed', true, 'contact', 'workshop', v => `You're booked for ${clean(v.title)}`, v => ({
    pre: 'Your join link is below.', blocks: [hi(v), p(`You are booked for ${clean(v.title)}.`), { t: 'facts', rows: [['When', clean(v.when)], ...(v.times ? [['Other time zones', clean(v.times)]] : [])] },
      p('Add it to your calendar:'), { t: 'link', text: 'Google Calendar', url: v.google_url }, { t: 'link', text: 'Outlook', url: v.outlook_url }, { t: 'link', text: 'Apple Calendar and others (.ics file)', url: v.ics_url },
      p('Bring a notebook and any questions you have.')], button: btn('Join the workshop', v.join_url) })),
  C('registrant.reminder_24h', 'Reminder, 24 hours', true, 'contact', 'workshop', v => `Tomorrow: ${clean(v.title)}`, v => ({
    pre: 'Starting tomorrow.', blocks: [hi(v), { t: 'facts', rows: [['When', clean(v.when)]] }, p('You will see the AI agents working live and how partners get paid.')], button: btn('Join the workshop', v.join_url) })),
  C('registrant.reminder_1h', 'Reminder, 1 hour', true, 'contact', 'workshop', () => 'Starting in an hour', v => ({
    pre: 'Your join link.', blocks: [hi(v), p('The workshop starts in an hour.')], button: btn('Join the workshop', v.join_url) })),
  C('registrant.reminder_10m', 'Reminder, 10 minutes', true, 'contact', 'workshop', () => "We're starting soon", v => ({
    pre: 'Starting in 10 minutes.', blocks: [hi(v), p('The workshop starts in 10 minutes.')], button: btn('Join now', v.join_url) })),
  C('registrant.time_changed', 'Workshop time changed', true, 'contact', 'workshop', v => `New time for ${clean(v.title)}`, v => ({
    pre: 'The time has changed.', blocks: [hi(v), p('The workshop time has changed.'), { t: 'strike', text: clean(v.old_time) }, { t: 'facts', rows: [['New time', clean(v.new_time)]] },
      p('Your join link is the same. An updated calendar file is here:'), { t: 'link', text: clean(v.ics_url), url: v.ics_url }], button: btn('Join the workshop', v.join_url) })),
  C('registrant.cancelled', 'Workshop cancelled', true, 'contact', 'workshop', v => `${clean(v.title)} is cancelled`, v => ({
    pre: 'Sorry about this.', blocks: [hi(v), p('We are sorry. This workshop is cancelled.'), ...(v.next_date ? [p(`The next one runs on ${clean(v.next_date)}.`)] : [])],
    button: v.rebook_url ? btn('Book the next one', v.rebook_url) : null })),
  C('registrant.replay', 'Replay for no-shows', true, 'contact', 'workshop', () => 'Missed it? Watch the replay', v => ({
    pre: 'The replay is ready.', blocks: [hi(v), p('You missed the live session. The replay is ready.'), ...(v.expires ? [p(`The replay link works until ${clean(v.expires)}.`)] : [])], button: btn('Watch the replay', v.replay_url) })),

  // ---- 4.3 Owner alerts ----
  C('owner.new_application', 'New application', true, 'owner', 'owner', () => 'New creator application', v => ({
    pre: 'An application is waiting.', blocks: [p('A new creator application is waiting for review.')], button: btn('Open applications', v.admin_url) })),
  C('owner.commission_held', 'Commission held', true, 'owner', 'owner', () => 'A commission needs review', v => ({
    pre: 'A commission is held.', blocks: [p(`A commission of ${aud(v.amount_cents)} is held for review.`)], button: btn('Open payouts', v.admin_url) })),
  C('owner.link_health_failing', 'Link health failing', true, 'owner', 'owner', () => 'A creator link is failing', v => ({
    pre: 'A link destination is failing.', blocks: [p(`The destination ${clean(v.destination)} has failed two checks in a row.`)], button: btn('Open links', v.admin_url) })),
  C('owner.creator_stuck', 'Creator stuck in setup', true, 'owner', 'owner', () => 'A creator is stuck in setup', v => ({
    pre: 'A creator has not finished setup.', blocks: [p(`${clean(v.name)} was sent all three setup reminders and has not finished.`), ...(v.open_steps?.length ? [steps(v)] : [])], button: btn('Open the creator', v.admin_url) })),
  C('owner.zoom_registration_failed', 'Zoom registration failed', true, 'owner', 'owner', () => 'A Zoom registration failed', v => ({
    pre: 'A registrant could not be added to Zoom.', blocks: [p('A workshop registrant could not be added to Zoom. Open the workshop to retry it.')], button: btn('Open workshops', v.admin_url) }))
];
const BY_KEY = Object.fromEntries(T.map(t => [t.key, t]));

// Renders one template. business: { name, abn, address }. origin: the public site, for the logo.
function compose(key, vars, { business = {}, origin = '' } = {}) {
  const t = BY_KEY[key];
  if (!t) throw new Error('Unknown email template ' + key);
  const subject = t.subject(vars), r = t.build(vars);
  const out = layout({ subject, preheader: r.pre, blocks: r.blocks, button: r.button || null, business, account: t.locked, origin });
  return { key, subject, ...out, locked: t.locked, audience: t.audience, source: t.source };
}

// The interview invitation, the same for everyone. One button on the application sends it.
const INTERVIEW_MESSAGE = 'Thanks for applying to Creator Army. We have read your application and would like to meet you.\n\nPick a time that suits you.';

// Example values for the admin preview and the tests. Clearly fake: nothing here is a real person or amount.
const SAMPLE_ORIGIN = 'https://app.example.com';
const sample = (origin = SAMPLE_ORIGIN) => ({
  first_name: 'Maya', link: `${origin}/c/maya`, app_url: `${origin}/get-app`, onboarding_url: `${origin}/start/sample-token`, signin_url: `${origin}/start/sample-token?next=hub`, start_url: `${origin}/hub/start`, dashboard_url: `${origin}/hub`,
  content_url: `${origin}/hub/content`, results_url: `${origin}/hub/results`, earnings_url: `${origin}/hub/payouts`, payout_url: `${origin}/hub/start?step=payout`, agreement_url: `${origin}/hub/agreement`, admin_url: `${origin}/admin`,
  interview_url: 'https://cal.example.com/creator-interview', plan_count: 3, plan_title: 'Your first reel', plan_url: `${origin}/hub/plan`, kit_url: `${origin}/hub/kit`, draft_reason: 'Please add #ad at the start of the caption.',
  open_steps: ['Accept the creator agreement', 'Pass the rules check', 'Make or copy your link', 'Add payout and tax details'], review_days: '3', decline_reason: 'We are not taking on new creators in your area yet.',
  cv: { next_session_date: 'Thursday 17 December', next_session_time: '4:00 pm', next_session_timezone: 'PT' },
  who: 'S. from Brisbane', amount_cents: 34389, payable_date: '28 Dec 2026', hold_days: 14, has_payout_details: false, check_days: '3', old_cents: 34389, new_cents: 17194, owed_cents: 17195,
  paid_date: '15 Jan 2027', reference: 'PAY-0001', last3: '123', change_summary: 'We clarified how refunds reverse commission.', material: true, effective_date: '13 Jan 2027',
  old_time: 'Thursday 17 December, 4:00 pm PT', new_time: 'Friday 18 December, 4:00 pm PT', link_name: 'tiktok-bio', reason: 'It points to a page that moved.', posts: ['Three questions to ask a business owner', 'Reel: what an AI agent does all day', 'Carousel: the workshop in four slides'],
  title: 'Free live workshop', when: 'Thursday 17 December, 4:00 pm PT', times: '4:00 pm PT · 7:00 pm ET · Friday 11:00 am AEDT', join_url: `${origin}/join/sample`, google_url: 'https://calendar.google.com/calendar/render?action=TEMPLATE',
  outlook_url: 'https://outlook.live.com/calendar/0/deeplink/compose', ics_url: `${origin}/w/event/1.ics`, next_date: 'Thursday 7 January', rebook_url: `${origin}/w/`, replay_url: `${origin}/replay/sample`, expires: '31 Dec 2026',
  destination: 'https://example.com/workshop', name: 'Maya Reid'
});
module.exports = { TEMPLATES: T, BY_KEY, compose, sample, clean, aud, INTERVIEW_MESSAGE };
