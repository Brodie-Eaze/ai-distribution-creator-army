import { Bell, BellRing, CalendarMinus, CalendarPlus, CircleStop, Clock, Flag, GitBranch, GitFork, Hash, Hourglass, Mail, MessageSquare, PencilLine, Send, Tag, TagsIcon, ArrowRight, ListPlus, ListMinus, Droplets, ListTodo, StickyNote, ShieldCheck, Ban, UserCheck } from 'lucide-react';

// AI Distribution wording for what the engine calls facts, filters and topics.
export const FACT = {
  'contact.tags': 'Contact tags', 'contact.registrations': 'Workshop registrations', 'contact.attended_any': 'Has attended a workshop',
  'contact.last_outcome': 'Last workshop outcome', 'contact.bought': 'Has bought a seat', 'contact.sms_consent': 'Agreed to SMS',
  'contact.first_source': 'First source', 'contact.last_source': 'Latest source', 'event.workshop_id': 'Workshop on this event',
  'event.utm_source': 'Source on this event', 'event.creator_code': 'Creator on this event', 'event.amount': 'Amount in cents',
  'creator.code': 'Creator', 'now.hour': 'Hour now', 'now.weekday': 'Day today', 'event.has_replay': 'Replay is ready'
};
export const FILTER = { creator: 'Creator', link_campaign: 'Link campaign', utm_source: 'Source', workshop: 'Workshop', funnel: 'Funnel', hook: 'Inbound hook', label: 'Label', tag: 'Tag', action: 'Tag change', first_only: 'First registration only' };
export const TOPIC = { welcome: 'Welcome', sale: 'Sale made', commission_reversed: 'Commission reversed', commission_available: 'Commission available', payout_paid: 'Payout paid', registration: 'Workshop registration', attendance: 'Workshop attendance' };
export const GROUP = { Logic: 'Logic', Contact: 'Reach the contact', Team: 'Creators and team', Connect: 'Connect to other tools' };
export const CHANNEL = [['in_app', 'In the app'], ['email', 'Email'], ['sms', 'SMS']];
export const UNIT = [['minutes', 'Minutes'], ['hours', 'Hours'], ['days', 'Days']];
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MERGE = [['first_name', 'First name'], ['creator_name', 'Creator name'], ['creator_link', 'Creator link'], ['workshop_title', 'Workshop'], ['workshop_start', 'Workshop start'], ['join_url', 'Join link'], ['replay_url', 'Replay link'], ['commission_amount', 'Commission'], ['hub_url', 'Hub link']];
export const SLACK_MERGE = [['creator_name', 'Creator name'], ['workflow_name', 'Workflow name'], ['workshop_title', 'Workshop'], ['workshop_start', 'Workshop start'], ['replay_url', 'Replay link']];

export const ICON = { if_else: GitBranch, wait: Clock, wait_event: Hourglass, split: GitFork, end: CircleStop, send_email: Mail, send_sms: MessageSquare, add_tag: Tag, remove_tag: TagsIcon, add_to_workshop: CalendarPlus, remove_from_workshop: CalendarMinus, notify_creator: Bell, notify_owner: BellRing, webhook: Send, update_custom_value: PencilLine, workflow_goal: Flag, goto: ArrowRight, add_workflow: ListPlus, remove_workflow: ListMinus, drip: Droplets, task: ListTodo, note: StickyNote, approval: ShieldCheck, slack: Send, team_email: Mail, update_field: PencilLine, opt_out: Ban, handover: UserCheck };
export const iconFor = t => ICON[t] || Hash;

// Values a condition can pick from, so the owner chooses rather than types ids.
export function valuesFor(field, cat) {
  const o = cat.options, yes = [['true', 'Yes'], ['false', 'No']];
  return {
    'contact.attended_any': yes, 'contact.bought': yes, 'contact.sms_consent': yes,
    'contact.last_outcome': [['showed', 'Attended'], ['noshow', 'Did not attend']],
    'event.workshop_id': o.workshops.map(w => [w.id, w.title]),
    'event.creator_code': o.creators.map(c => [c.code, c.code]), 'creator.code': o.creators.map(c => [c.code, c.code]),
    'now.weekday': DAYS.map((d, i) => [String(i), d]),
    'now.hour': Array.from({ length: 24 }, (_, h) => [String(h), `${h}:00`])
  }[field];
}
const nameOf = (list, id, key = 'name') => list.find(x => String(x.id) === String(id))?.[key] || '';
const unitWord = (n, u) => `${n ?? ''} ${+n === 1 ? String(u || '').replace(/s$/, '') : u || ''}`;

/** One line under a step, so the canvas reads without opening anything. */
export function summary(s, cat, stepName) {
  const c = s.config || {}, o = cat.options, event = k => cat.events.find(e => e[0] === k)?.[1] || '';
  switch (s.type) {
    case 'goto': return c.target_step ? `Go to ${stepName(c.target_step)}` : '';
    case 'add_workflow': case 'remove_workflow': return c.workflow_id === 'all' ? 'All other workflows' : nameOf(o.workflows, c.workflow_id);
    case 'drip': return `${c.batch || ''} runs every ${unitWord(c.amount, c.unit)}`;
    case 'task': return String(c.title || '');
    case 'note': case 'approval': case 'slack': return String(c.text || '');
    case 'team_email': return String(c.subject || '');
    case 'update_field': return `${c.field === 'last_name' ? 'Last name' : 'First name'}: ${c.value || ''}`;
    case 'opt_out': return (c.channels || []).map(x => x === 'sms' ? 'SMS' : 'Email').join(' and ');
    case 'handover': return 'Sales queue';
    case 'wait':
      if (c.kind === 'until_workshop') { const m = +c.offset_minutes || 0, n = Math.abs(m), [by, unit] = n % 1440 === 0 ? [1440, 'days'] : n % 60 === 0 ? [60, 'hours'] : [1, 'minutes']; return m === 0 ? 'At the workshop start' : `${unitWord(n / by, unit)} ${m < 0 ? 'before' : 'after'} the workshop`; }
      if (c.kind === 'until_date') return c.at ? `Until ${String(c.at).replace('T', ' at ')}` : '';
      return unitWord(c.amount, c.unit);
    case 'wait_event': { const t = c.timeout_amount ? `give up after ${unitWord(c.timeout_amount, c.timeout_unit)}` : ''; return c.event_type ? [event(c.event_type), t].filter(Boolean).join(', ') : t && t[0].toUpperCase() + t.slice(1); }
    case 'send_email': return c.template_id ? nameOf(o.templates, c.template_id) : String(c.subject || c.body || '');
    case 'send_sms': return c.template_id ? nameOf(o.templates, c.template_id) : String(c.body || '');
    case 'add_tag': case 'remove_tag': return String(c.tag || '');
    case 'add_to_workshop': return c.workshop === 'next_open' ? 'Next open session' : nameOf(o.workshops, c.workshop, 'title');
    case 'remove_from_workshop': return c.workshop === 'trigger' ? 'Trigger workshop' : nameOf(o.workshops, c.workshop, 'title');
    case 'notify_creator': return [TOPIC[c.topic], (c.channels || []).map(k => CHANNEL.find(x => x[0] === k)?.[1]).filter(Boolean).join(', ')].filter(Boolean).join(', ');
    case 'notify_owner': return String(c.text || '');
    case 'webhook': return nameOf(o.endpoints, c.endpoint_id);
    case 'update_custom_value': return nameOf(o.customValues, c.custom_value_id);
    case 'workflow_goal': return (c.event_types || []).map(event).join(', ');
    case 'if_else': return `${s.branches?.length || 0} branch${s.branches?.length === 1 ? '' : 'es'}`;
    case 'split': return `${s.paths?.length || 0} paths`;
  }
  return c.target_step ? `Then ${stepName(c.target_step)}` : '';
}
