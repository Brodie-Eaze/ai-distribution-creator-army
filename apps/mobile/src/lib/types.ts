// Shapes from API.md. Only the fields the app reads are typed.

export type Money = { cents: number; currency: string; display: string };

export type PathStep = { key: string; title: string; why: string; done: boolean; optional?: boolean };

export type Me = {
  id: string;
  display_name: string;
  /** Profile photo, or null. The app shows a silhouette when null. Never initials. */
  photo_url?: string | null;
  code: string;
  status: string;
  /** Null while the owner keeps links locked until the agreement and the rules check are done. */
  main_link: string | null;
  leaderboard_visible: boolean;
  payout_details: { on_file: boolean; label: string | null };
  path: { done: number; of: number; steps: PathStep[] };
};

export type KitItem = {
  id: string;
  platform: string;
  type: string;
  title: string;
  body: string;
  /** The caption as it is copied, with #ad, without the link. */
  caption?: string;
  link?: string;
  /** What the caption is made of, in order. */
  parts?: { label: string; text: string }[];
  image_url: string | null;
  media_url?: string | null;
  media_kind?: 'image' | 'video' | null;
  niche?: string;
  copy_text: string;
  char_count: number;
  char_limit: number;
  over_limit: boolean;
  posted_count: number;
  /** Admin-pinned piece. Shown as the wide banner in the kit when the filter is All. */
  banner?: boolean;
};

export type Announcement = { id: string; title: string; body_markdown: string; pinned: boolean; created_at: string };

export type Earnings = {
  available: Money;
  pending: Money;
  paid: Money;
  owed: Money;
  can_request: boolean;
  why_not: string | null;
};

export type Home = {
  greeting_name: string;
  next_move: { title: string; why: string; action: string; /** Verb for the button, e.g. "Copy today's post". Falls back to title. */ label?: string } | null;
  earnings: Earnings;
  post_of_day: KitItem | null;
  open_tasks: { kind: string; id: string; title: string }[];
  month: { clicks: number; registrations: number; attended: number; partners: number; sentence: string };
  rank: { rank: number | null; of: number | null };
  announcements: Announcement[];
  next_workshop: { starts_at: string; label: string; display: string } | null;
  unread_notifications: number;
  /** Streak and last post day, counted by the server in Brisbane days. */
  posting?: { streak: number; week: number; last_posted_on: string | null; posted_today: boolean };
};

export type Notification = {
  sale_id?: string;
  id: string;
  key: string;
  title: string;
  body: string;
  deep_link: string;
  created_at: string;
  read_at: string | null;
};

export type Page<T> = { items: T[]; next_cursor: string | null };

export type Topic = { key: string; label: string; enabled: boolean; locked: boolean };
export type Prefs = { show_amounts: boolean; topics: Topic[] };

export type Link = {
  id: string;
  label: string;
  source: string;
  url: string;
  archived_at: string | null;
  clicks: number;
  registrations: number;
  attended: number;
  partners: number;
  conversion: number | null;
};
export type Links = {
  main: { url: string; label: string; clicks: number; registrations: number };
  items: Link[];
  active: number;
  limit: number;
};

export type CampaignRow = {
  id: string;
  title: string;
  payout_type: string;
  payout_label: string;
  rate_line: string;
  requirements: string[];
  more_requirements: number;
  platforms: string[];
  state: { label: string; enabled: boolean };
};

export type Account = { id: string; platform: string; handle: string; verified: boolean; used?: boolean };

export type PostRow = {
  kind: 'campaign' | 'review';
  id: string;
  campaign_title: string | null;
  platform: string;
  url: string;
  status: 'pending' | 'approved' | 'rejected';
  on_hold?: boolean;
  views?: number;
  earned?: Money;
  available_on?: string | null;
  reason?: string | null;
  note?: string | null;
  submitted_at: string;
};

export type CampaignDetail = {
  id: string;
  title: string;
  brief_markdown: string;
  terms: { label: string; value: string }[];
  cta: { kind: string; label: string; enabled: boolean; reason: string | null };
  can_leave: boolean;
  declined_reason: string | null;
  accounts: Account[];
  terms_doc: { version: string; markdown: string };
  posts: { id: string; platform: string; submitted_at: string; status: string; on_hold: boolean; views: number; earned: Money }[];
};

export type PostDetail = {
  id: string;
  campaign: { id: string; title: string };
  platform: string;
  url: string;
  status: string;
  on_hold: boolean;
  views: number;
  earned: Money;
  window_open: boolean;
  window_closes_at: string | null;
  timeline: { at: string; kind: string; text: string; source?: string; status?: string }[];
};

export type Counts = { clicks: number; registrations: number; attended: number; partners: number };
export type Results = {
  range: string;
  current: Counts;
  previous: Counts | null;
  sentence: string;
  daily: { day: string; clicks: number; registrations: number }[];
  by_link: (Counts & { label: string; conversion: number | null })[];
  by_platform: (Counts & { label: string; conversion: number | null })[];
  events: { ts: string; kind: string; text: string; amount: Money | null }[];
  milestones: { label: string; target: number; have: number; done: boolean; next: boolean }[];
};

export type PayoutRow = { id: string; requested_at: string; amount: Money; status: string; reference: string | null };

export type EarningsFull = Earnings & {
  summary: string;
  open_request: PayoutRow | null;
  destination_label: string | null;
  series: { day: string; earned: number }[];
  seat_sales: { id?: string; partner_ref?: string; available_on?: string; date: string; amount: Money; state: string; /** Optional dates of the referral's steps. Omitted when the server has none. */ journey?: { clicked_at?: string | null; workshop_at?: string | null } }[];
  campaign_earnings: { date: string; campaign: string; post_id: string; amount: Money; state: string; reversal: boolean }[];
  history: PayoutRow[];
};

export type Lessons = { done: number; of: number; items: { id: string; section: string; title: string; body_markdown: string; video: { provider: string; embed_url: string } | null; done: boolean }[] };
export type Drop = { items: { id: string; section: string; title: string; script: string; steps: string[] }[] };

/** GET /content/mine: the kit the team made for this creator (null until they share one) and the creator's plan. */
export type KitNote = { id: string; title: string; body: string; format: string; platform: string | null };
export type PlanItem = { id: string; title: string; brief: string; platform: string; due: string | null; state: string; label: string; /** The cover, and how many files the post has. */ file: PlanFile | null; count: number };
export type PlanFile = { name: string; kind: 'image' | 'video' };
/** GET /plan: whether this creator may send yet, the limits, and every piece. */
export type Plan = { ready: boolean; emails: boolean; most: number; next: string | null; platforms: { id: string; name: string }[]; items: PlanItem[] };
/** GET /plan/:id. copy_text and link are null until the team approves. */
export type PlanPiece = PlanItem & {
  ready: boolean;
  files: PlanFile[];
  version: number;
  caption: string;
  submitted: string;
  link: string | null;
  copy_text: string | null;
  changes: string[];
  reason: string | null;
  post_url: string | null;
  kit: { id: string; title: string } | null;
  earlier: { version: number; label: string; reason: string }[];
};
export type Mine = {
  kit: { persona: string; intro: string; ideas: KitNote[]; messages: KitNote[]; guidelines: KitNote[]; pieces: { note: string; item: KitItem }[] } | null;
  plan: PlanItem[];
};
