// The one branded email layout (affiliate spec section 4). Built for Gmail, Apple Mail and Outlook: nested tables, inline CSS only
// (emails are exempt from the page CSP), explicit background and text colours on every cell so dark mode cannot invert it into
// unreadable text, a PNG logo (Gmail and Outlook drop SVG), and a plain-text twin made from the same blocks.
//
// Blocks: { t:'p', text } | { t:'list', items } | { t:'facts', rows:[[label, value]] } | { t:'strike', text } | { t:'link', text, url } | { t:'quote', text }
// A button is { label, url }. There is only ever one, so the page has one thing to do.
const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PINK = '#ff3d77', INK = '#111111', MUTED = '#5b5b63', LINE = '#e6e6ea', FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const safeUrl = u => /^https?:\/\/[^\s"'<>]+$/.test(String(u)) ? String(u) : '#';

const block = b => {
  const p = `margin:0 0 16px 0;font:400 16px/1.55 ${FONT};color:${INK};`;
  if (b.t === 'p') return `<p style="${p}">${escape(b.text)}</p>`;
  if (b.t === 'strike') return `<p style="${p}color:${MUTED};"><s>${escape(b.text)}</s></p>`;
  if (b.t === 'quote') return `<p style="${p}padding:0 0 0 14px;border-left:3px solid ${PINK};">${escape(b.text)}</p>`;
  if (b.t === 'link') return `<p style="${p}word-break:break-all;"><a href="${escape(safeUrl(b.url))}" style="color:${INK};text-decoration:underline;">${escape(b.text)}</a></p>`;
  if (b.t === 'list') return `<ul style="margin:0 0 16px 0;padding:0 0 0 20px;font:400 16px/1.55 ${FONT};color:${INK};">${b.items.map(i => `<li style="margin:0 0 6px 0;color:${INK};">${escape(i)}</li>`).join('')}</ul>`;
  if (b.t === 'facts') return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;border-top:1px solid ${LINE};">${b.rows.map(([k, v]) =>
    `<tr><td style="padding:10px 0;border-bottom:1px solid ${LINE};font:400 14px/1.4 ${FONT};color:${MUTED};" bgcolor="#ffffff">${escape(k)}</td><td align="right" style="padding:10px 0;border-bottom:1px solid ${LINE};font:500 15px/1.4 ${FONT};color:${INK};" bgcolor="#ffffff">${escape(v)}</td></tr>`).join('')}</table>`;
  throw new Error('Unknown email block ' + b.t);
};
// Bulletproof button: the colour sits on the table cell so Outlook (which ignores padding and background on a link) still shows a pink block.
const button = b => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px 0;"><tr><td align="center" bgcolor="${PINK}" style="background-color:${PINK};border-radius:999px;">
<a href="${escape(safeUrl(b.url))}" style="display:inline-block;padding:14px 28px;font:600 15px/1 ${FONT};color:#ffffff;text-decoration:none;border-radius:999px;">${escape(b.label)}</a></td></tr></table>`;

// business: { name, abn, address }. account: true for emails the person cannot switch off (no unsubscribe line).
function layout({ subject, preheader = '', blocks, button: btn = null, business = {}, account = true, origin = '' }) {
  const logo = origin ? `<img src="${escape(origin)}/brand/apple-touch-icon.png" width="32" height="32" alt="" style="display:inline-block;vertical-align:middle;border:0;border-radius:8px;margin-right:12px;">` : '';
  const foot = [business.name, business.abn ? 'ABN ' + business.abn : '', business.address].filter(Boolean).join(' · ');
  const unsub = account ? '' : `<br><a href="{{unsubscribe_url}}" style="color:${MUTED};text-decoration:underline;">Unsubscribe from these reminders</a>`;
  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escape(subject)}</title>
<!--[if mso]><style>table,td,p,a,li{font-family:Arial,Helvetica,sans-serif!important;}</style><![endif]--></head>
<body style="margin:0;padding:0;background-color:#f4f4f6;" bgcolor="#f4f4f6">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f4f4f6;font-size:1px;line-height:1px;">${escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f4f6" style="background-color:#f4f4f6;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
<tr><td bgcolor="#000000" style="background-color:#000000;padding:22px 28px;border-radius:16px 16px 0 0;">${logo}<span style="font:600 16px/1 ${FONT};color:#ffffff;letter-spacing:-.01em;vertical-align:middle;">AI Distribution <span style="color:${PINK};">&middot;</span> Creator Army</span></td></tr>
<tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:32px 28px 12px 28px;">
<h1 style="margin:0 0 20px 0;font:600 24px/1.25 ${FONT};color:${INK};letter-spacing:-.02em;">${escape(subject)}</h1>
${blocks.map(block).join('\n')}${btn ? button(btn) : ''}</td></tr>
<tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:16px 28px 28px 28px;border-radius:0 0 16px 16px;border-top:1px solid ${LINE};">
<p style="margin:0;font:400 12px/1.6 ${FONT};color:${MUTED};">${escape(foot || 'AI Distribution · Creator Army')}${unsub}</p></td></tr>
</table></td></tr></table></body></html>`;
  const text = [subject, '', ...blocks.map(b => b.t === 'list' ? b.items.map(i => '- ' + i).join('\n') : b.t === 'facts' ? b.rows.map(([k, v]) => `${k}: ${v}`).join('\n')
    : b.t === 'link' ? `${b.text}: ${b.url}` : b.t === 'strike' ? `Was: ${b.text}` : b.text).flatMap(x => [x, '']),
  ...(btn ? [`${btn.label}: ${btn.url}`, ''] : []), '--', foot || 'AI Distribution · Creator Army', ...(account ? [] : ['Unsubscribe: {{unsubscribe_url}}'])].join('\n');
  return { html, text };
}
module.exports = { layout, escape };
