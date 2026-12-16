// Funnel block library (spec Packet 2.3): the fixed schema, `validate`, and a pure `render(content, ctx) -> html`.
// Rules: every string is HTML-escaped; class names come from the fixed CLASS map; no inline style, no <style>, no inline
// script. Owner strings reach attributes only as validated https href/src and as alt text.
const { cleanRegistration } = require('./input');

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const https = v => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && !/["'<>\s]/.test(v); } catch { return false; } };
const MAX_BLOCKS = 40; // engineering limit from the spec
const CONSENT_TEXT = cleanRegistration({}).consent_text;
const VIDEO_ID = { youtube: /^[\w-]{6,20}$/, loom: /^[a-f0-9]{32}$/, vimeo: /^\d{1,12}$/ };
const VIDEO_SRC = { youtube: id => `https://www.youtube-nocookie.com/embed/${id}`, loom: id => `https://www.loom.com/embed/${id}`, vimeo: id => `https://player.vimeo.com/video/${id}` };
const MERGE_FIELDS = new Set(['hero.heading', 'hero.subheading', 'text.body']);

// Field specs. t: str | enum | bool | int | url | strs (list of strings) | qa (list of {q,a})
const S = (max, required = true) => ({ t: 'str', max, required });
const E = (values, required = true) => ({ t: 'enum', values, required });
const IMAGE = { src: { t: 'url', max: 500, required: true }, alt: S(200), width: { t: 'int', min: 1, max: 4000, required: true }, height: { t: 'int', min: 1, max: 4000, required: true } };
const VIDEO = { provider: E(Object.keys(VIDEO_ID)), video_id: S(32) };
const BLOCKS = {
  hero: { eyebrow: S(60, false), heading: S(120), subheading: S(300, false), button_label: S(40, false), button_target: E(['form', 'next_step'], false),
    media: E(['none', 'image', 'video'], false), ...Object.fromEntries(Object.entries({ ...IMAGE, ...VIDEO }).map(([k, f]) => [k, { ...f, required: false }])) },
  text: { heading: S(120, false), body: S(4000) },
  list: { heading: S(120), items: { t: 'strs', min: 1, max: 12, each: 200, required: true } },
  video: VIDEO,
  image: IMAGE,
  faq: { items: { t: 'qa', min: 1, max: 20, required: true } },
  quote: { text: S(500), source: S(80) },
  countdown: { to: E(['next_workshop']) },
  form: { button_label: S(40), show_sessions: { t: 'bool', required: true }, success: E(['next_step']) },
  join_link: { heading: S(120) },
  footer: {}
};
const COMMON = { id: true, type: true, tone: E(['plain', 'muted'], false), align: E(['left', 'center'], false) };
const SEO = { title: S(70, false), description: S(200, false), share_image: { t: 'url', max: 500, required: false } };

function checkField(f, v) {
  if (v === undefined || v === null || v === '') return f.required ? 'is required' : null;
  switch (f.t) {
    case 'str': return typeof v !== 'string' ? 'must be text' : v.length > f.max ? `must be ${f.max} characters or fewer` : null;
    case 'enum': return f.values.includes(v) ? null : `must be one of ${f.values.join(', ')}`;
    case 'bool': return typeof v === 'boolean' ? null : 'must be true or false';
    case 'int': return Number.isInteger(v) && v >= f.min && v <= f.max ? null : `must be a whole number from ${f.min} to ${f.max}`;
    case 'url': return typeof v === 'string' && v.length <= f.max && https(v) ? null : 'must be an https link';
    case 'strs': return !Array.isArray(v) || v.length < f.min || v.length > f.max ? `needs ${f.min} to ${f.max} items`
      : v.some(s => typeof s !== 'string' || !s || s.length > f.each) ? `each item must be text of ${f.each} characters or fewer` : null;
    case 'qa': return !Array.isArray(v) || v.length < f.min || v.length > f.max ? `needs ${f.min} to ${f.max} questions`
      : v.some(x => !x || typeof x !== 'object' || Array.isArray(x) || Object.keys(x).some(k => !['q', 'a'].includes(k)) || checkField(S(200), x.q) || checkField(S(1000), x.a))
        ? 'each question needs q (200 characters or fewer) and a (1,000 characters or fewer)' : null;
  }
}
// Returns a list of { block, field, message }. Empty means valid. opts.kind is the step kind; opts.publish requires a page title.
function validate(content, { kind = 'page', publish = false } = {}) {
  const errors = [], err = (block, field, message) => errors.push({ block, field, message });
  if (!content || typeof content !== 'object' || Array.isArray(content)) return [{ block: null, field: null, message: 'Content must be an object.' }];
  for (const k of Object.keys(content)) if (!['seo', 'blocks'].includes(k)) err(null, k, 'Unknown field.');
  const seo = content.seo ?? {};
  if (typeof seo !== 'object' || Array.isArray(seo)) err(null, 'seo', 'Must be an object.');
  else {
    for (const k of Object.keys(seo)) if (!SEO[k]) err(null, `seo.${k}`, 'Unknown field.');
    for (const [k, f] of Object.entries(SEO)) { const m = checkField(f, seo[k]); if (m) err(null, `seo.${k}`, `Page ${k.replace('_', ' ')} ${m}.`); }
    if (publish && !seo.title) err(null, 'seo.title', 'Page title is required to publish.');
  }
  const blocks = content.blocks;
  if (!Array.isArray(blocks)) { err(null, 'blocks', 'Blocks must be a list.'); return errors; }
  if (blocks.length > MAX_BLOCKS) err(null, 'blocks', `A page can have at most ${MAX_BLOCKS} blocks.`);
  const ids = new Set();
  blocks.forEach((b, i) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return err(`#${i + 1}`, null, 'Block must be an object.');
    const id = typeof b.id === 'string' && /^[\w-]{1,40}$/.test(b.id) ? b.id : null;
    const name = id || `#${i + 1}`;
    if (!id) err(name, 'id', 'Block id must be 1 to 40 letters, numbers, dashes or underscores.');
    else if (ids.has(id)) err(name, 'id', 'Block id is used twice.'); else ids.add(id);
    const schema = BLOCKS[b.type];
    if (!schema) return err(name, 'type', 'Unknown block type.');
    if (b.type === 'join_link' && kind !== 'thank_you') err(name, 'type', 'A join link block is only allowed on a thank you step.');
    for (const k of Object.keys(b)) if (!COMMON[k] && !schema[k]) err(name, k, 'Unknown field.');
    for (const [k, f] of Object.entries({ tone: COMMON.tone, align: COMMON.align, ...schema })) { const m = checkField(f, b[k]); if (m) err(name, k, `${k.replace('_', ' ')} ${m}.`); }
    if (b.type === 'hero') {
      if (!!b.button_label !== !!b.button_target) err(name, 'button_target', 'A button needs both a label and a target.');
      const extra = b.media === 'image' ? IMAGE : b.media === 'video' ? VIDEO : {};
      for (const [k, f] of Object.entries(extra)) { const m = checkField(f, b[k]); if (m) err(name, k, `${k.replace('_', ' ')} ${m}.`); }
      for (const k of Object.keys({ ...IMAGE, ...VIDEO })) if (!extra[k] && b[k] !== undefined) err(name, k, 'Not used by this media choice.');
    }
    if (b.type === 'video' || (b.type === 'hero' && b.media === 'video')) {
      if (VIDEO_ID[b.provider] && !VIDEO_ID[b.provider].test(String(b.video_id ?? ''))) err(name, 'video_id', 'Video id is not valid for this provider.');
    }
  });
  return errors;
}

// ---------- Render ----------
const CLASS = {
  body: 'funnel bg-background text-foreground', main: 'funnel-page',
  section: t => `fn-section fn-${t}`, tone: { plain: 'bg-background', muted: 'bg-muted' }, align: { left: 'text-left', center: 'text-center' },
  eyebrow: 'fn-eyebrow text-muted-foreground', h1: 'fn-heading', h2: 'fn-subtitle', lead: 'fn-lead text-muted-foreground', p: 'fn-body',
  button: 'btn btn-primary', list: 'fn-list', faq: 'fn-faq', faqItem: 'fn-faq-item border-border', quote: 'fn-quote', source: 'fn-source text-muted-foreground',
  media: 'fn-media', video: 'fn-video', image: 'fn-image', form: 'fn-form', field: 'fn-field', label: 'label', input: 'input',
  sessions: 'fn-sessions', option: 'fn-option', consent: 'fn-consent', checkbox: 'checkbox', honeypot: 'fn-hp', error: 'fn-error text-destructive',
  note: 'fn-note text-muted-foreground', footer: 'fn-footer text-muted-foreground', links: 'fn-links', link: 'fn-link'
};
// {{creator_name}} renders only for a verified creator; otherwise the sentence holding it is dropped.
function merge(text, name) {
  if (!text.includes('{{creator_name}}')) return text;
  return text.split(/(?<=[.!?])\s+/).map(s => !s.includes('{{creator_name}}') ? s : name ? s.replaceAll('{{creator_name}}', name) : null).filter(Boolean).join(' ');
}
// Creator page tags (WORKSHOP-FUNNEL R-F14): {{creator.*}} and {{session.*}}, one pass, escaped on output like all text.
const tags = (text, t) => t ? text.replace(/\{\{\s*((?:creator|session)\.[a-z_.]+)\s*\}\}/g, (_, k) => Object.hasOwn(t, k) ? String(t[k] ?? '') : '') : text;
const field = (type, key, ctx, value) => MERGE_FIELDS.has(`${type}.${key}`) ? tags(merge(value || '', ctx.creatorName || null), ctx.tags) : value || '';
const paras = text => text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<p class="${CLASS.p}">${esc(p)}</p>`).join('');
const stepUrl = (ctx, slug) => `/f/${esc(ctx.funnel.slug)}${slug ? '/' + esc(slug) : ''}`;
const imageTag = b => `<img class="${CLASS.image}" src="${esc(b.src)}" alt="${esc(b.alt)}" width="${b.width}" height="${b.height}" loading="lazy">`;
const videoTag = b => VIDEO_ID[b.provider]?.test(b.video_id)
  ? `<div class="${CLASS.media}"><iframe class="${CLASS.video}" src="${VIDEO_SRC[b.provider](b.video_id)}" title="Video" loading="lazy" allow="fullscreen; picture-in-picture" allowfullscreen></iframe></div>` : '';
const formatTime = (date, tz) => new Intl.DateTimeFormat('en-AU', { timeZone: tz || 'UTC', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(date);

const RENDER = {
  hero: (b, ctx) => {
    const heading = field('hero', 'heading', ctx, b.heading), sub = field('hero', 'subheading', ctx, b.subheading);
    const href = b.button_target === 'form' ? '#form' : ctx.nextStep ? stepUrl(ctx, ctx.nextStep) : null;
    return (b.eyebrow ? `<p class="${CLASS.eyebrow}">${esc(b.eyebrow)}</p>` : '') + (heading ? `<h1 class="${CLASS.h1}">${esc(heading)}</h1>` : '')
      + (sub ? `<p class="${CLASS.lead}">${esc(sub)}</p>` : '') + (b.button_label && href ? `<a class="${CLASS.button}" href="${href}">${esc(b.button_label)}</a>` : '')
      + (b.media === 'image' ? `<div class="${CLASS.media}">${imageTag(b)}</div>` : b.media === 'video' ? videoTag(b) : '');
  },
  text: (b, ctx) => (b.heading ? `<h2 class="${CLASS.h2}">${esc(b.heading)}</h2>` : '') + paras(field('text', 'body', ctx, b.body)),
  list: b => `<h2 class="${CLASS.h2}">${esc(b.heading)}</h2><ol class="${CLASS.list}">${b.items.map(i => `<li>${esc(i)}</li>`).join('')}</ol>`,
  video: b => videoTag(b),
  image: b => `<div class="${CLASS.media}">${imageTag(b)}</div>`,
  faq: b => `<div class="${CLASS.faq}">${b.items.map(x => `<details class="${CLASS.faqItem}"><summary>${esc(x.q)}</summary>${paras(x.a)}</details>`).join('')}</div>`,
  quote: b => `<figure class="${CLASS.quote}"><blockquote>${paras(b.text)}</blockquote><figcaption class="${CLASS.source}">${esc(b.source)}</figcaption></figure>`,
  countdown: (b, ctx) => {
    const w = ctx.nextWorkshop, at = w && new Date(w.starts_at);
    if (!at || isNaN(at)) return null; // hidden when no workshop is open
    return `<p class="fn-countdown"><time datetime="${at.toISOString()}">${esc(formatTime(at, ctx.settings?.timezone))}</time></p>`;
  },
  form: (b, ctx) => {
    if (ctx.renderForm) return ctx.renderForm(b);
    const sessions = b.show_sessions ? (ctx.sessions || []) : [];
    if (b.show_sessions && !sessions.length) return `<p class="${CLASS.note}" id="form">No sessions are open right now. Check back soon.</p>`;
    const input = (name, label, type, auto, max) => `<div class="${CLASS.field}"><label class="${CLASS.label}" for="fn-${name}">${label}</label><input class="${CLASS.input}" id="fn-${name}" name="${name}" type="${type}" autocomplete="${auto}" maxlength="${max}" required></div>`;
    return `<form class="${CLASS.form}" id="form" method="post" action="${stepUrl(ctx, ctx.step.slug)}/register">`
      + (ctx.formError ? `<p class="${CLASS.error}" role="alert">${esc(typeof ctx.formError === 'string' ? ctx.formError : 'Please check your details and try again.')}</p>` : '')
      + `<input type="hidden" name="variant_id" value="${Number(ctx.variantId) || ''}">`
      + (ctx.visit ? `<input type="hidden" name="cid" value="${esc(ctx.visit.cid)}"><input type="hidden" name="creator_code" value="${esc(ctx.visit.creator)}">` : '')
      + input('first_name', 'First name', 'text', 'given-name', 80) + input('last_name', 'Last name', 'text', 'family-name', 80)
      + input('email', 'Email', 'email', 'email', 200) + input('phone', 'Phone', 'tel', 'tel', 40)
      + (sessions.length ? `<fieldset class="${CLASS.sessions}"><legend class="${CLASS.label}">Choose a session</legend>${sessions.map(s =>
        `<label class="${CLASS.option}"><input type="radio" name="workshop_id" value="${Number(s.id)}" required> ${esc(s.label)}</label>`).join('')}</fieldset>` : '')
      + `<label class="${CLASS.consent}"><input class="${CLASS.checkbox}" type="checkbox" name="consent" required> ${esc(CONSENT_TEXT)}</label>`
      + `<div class="${CLASS.honeypot}" aria-hidden="true"><label>Company <input name="company" tabindex="-1" autocomplete="off"></label></div>`
      + `<button class="${CLASS.button}" type="submit">${esc(b.button_label)}</button></form>`;
  },
  join_link: (b, ctx) => `<h2 class="${CLASS.h2}">${esc(b.heading)}</h2>` + (ctx.join?.url && https(ctx.join.url)
    ? `<a class="${CLASS.button}" href="${esc(ctx.join.url)}" rel="noopener noreferrer">Open your join link</a>`
    : `<p class="${CLASS.note}">Your join link is on its way by email.</p>`),
  footer: (b, ctx) => {
    const s = ctx.settings || {}, links = [['privacy_url', 'Privacy'], ['terms_url', 'Terms']].filter(([k]) => https(s[k] || ''));
    return `<footer class="${CLASS.footer}">${s.business_name ? `<p>${esc(s.business_name)}</p>` : ''}${links.length ? `<p class="${CLASS.links}">${links.map(([k, l]) => `<a class="${CLASS.link}" href="${esc(s[k])}">${l}</a>`).join('')}</p>` : ''}</footer>`;
  }
};
// ctx: { funnel:{slug}, step:{slug,kind}, nextStep, variantId, creatorName, settings, nextWorkshop:{starts_at}, sessions:[{id,label}], join:{url}, formError, noindex }
function render(content, ctx) {
  const seo = content.seo || {};
  const sections = (content.blocks || []).map(b => {
    const inner = RENDER[b.type]?.(b, ctx);
    if (!inner) return '';
    return `<section class="${CLASS.section(b.type)} ${CLASS.tone[b.tone] || CLASS.tone.plain} ${CLASS.align[b.align] || CLASS.align.left}">${inner}</section>`;
  }).join('');
  const meta = (k, v, attr = 'property') => v ? `<meta ${attr}="${k}" content="${esc(v)}">` : '';
  const noindex = ctx.step?.kind === 'thank_you' || ctx.noindex;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<title>${esc(seo.title || '')}</title>${meta('description', seo.description, 'name')}${noindex ? '<meta name="robots" content="noindex">' : ''}`
    + `${meta('og:title', seo.title)}${meta('og:description', seo.description)}${seo.share_image && https(seo.share_image) ? meta('og:image', seo.share_image) : ''}`
    + `<link rel="stylesheet" href="${require('./portal-views').HUB_CSS}"><link rel="stylesheet" href="${require('./portal-views').FUNNEL_CSS}"></head>`
    + `<body class="${CLASS.body}"><main class="${CLASS.main}">${sections}</main></body></html>`;
}

module.exports = { BLOCKS, COMMON, SEO, MAX_BLOCKS, VIDEO_ID, CLASS, CONSENT_TEXT, validate, render, merge, escape: esc };
