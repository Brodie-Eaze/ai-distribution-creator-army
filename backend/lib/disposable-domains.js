// Throwaway email domains. A sign-up from one is recorded and flagged, never refused (spec 7.4): the person is real, the address may not last.
// shortcut: a short list kept in the repo. Replace it with a maintained feed if flagged volume matters.
const DOMAINS = new Set(['mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'sharklasers.com', '10minutemail.com', '10minutemail.net', 'tempmail.com',
  'temp-mail.org', 'temp-mail.io', 'throwawaymail.com', 'yopmail.com', 'yopmail.net', 'getnada.com', 'trashmail.com', 'trashmail.net', 'dispostable.com', 'maildrop.cc',
  'fakeinbox.com', 'mintemail.com', 'mohmal.com', 'emailondeck.com', 'tempinbox.com', 'spamgourmet.com', 'mailnesia.com', 'burnermail.io', 'discard.email', 'moakt.com',
  'tmpmail.org', 'tmpmail.net', 'mytemp.email', 'inboxkitten.com', 'tempail.com', 'harakirimail.com', 'getairmail.com', 'mailcatch.com', 'spambox.us', 'grr.la']);
const has = email => {
  const at = String(email || '').lastIndexOf('@');
  return at > 0 && DOMAINS.has(String(email).slice(at + 1).trim().toLowerCase());
};
module.exports = { has, DOMAINS };
