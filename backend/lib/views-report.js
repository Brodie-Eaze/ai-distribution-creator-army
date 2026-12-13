// Views next to clicks (spec 7.8). Views are reported, never paid on a referral link (decision D7); content campaigns keep their own cpmEarned.
// A post with no snapshot has "no data", which is not zero. A flagged post (view spike with no matching rise in likes) is left out of the per-1,000 figures.
const { first, rows } = require('./store');

// Latest verified snapshot per approved post, the same figure content campaigns pay on.
async function posts(db, creatorId) {
  return rows(db, `SELECT s.id,s.flagged_at,
      (SELECT v.verified_views FROM content_view_snapshots v WHERE v.submission_id=s.id AND v.status='verified' ORDER BY v.observed_at DESC,v.id DESC LIMIT 1) AS views
    FROM content_submissions s WHERE s.creator_id=$1 AND s.status='approved'`, [creatorId]);
}
// Counted clicks per 1,000 views, one decimal. Null when there is nothing to divide by.
const per1000 = (count, views) => views > 0 ? (Math.round(count * 10000 / views) / 10).toFixed(1) : null;

async function summary(db, creatorId, { since, until }) {
  const list = await posts(db, creatorId), known = list.filter(p => p.views != null), usable = known.filter(p => !p.flagged_at);
  const views = known.length ? known.reduce((n, p) => n + Number(p.views), 0) : null, counted = usable.reduce((n, p) => n + Number(p.views), 0);
  const clicks = Number((await first(db, 'SELECT count(*) AS n FROM counted_clicks WHERE creator_id=$1 AND ts>=$2 AND ts<$3', [creatorId, since, until])).n);
  return { views, no_data: list.length > 0 && !known.length, flagged: known.length - usable.length, clicks, clicks_per_1000: per1000(clicks, counted) };
}

module.exports = { summary, per1000 };
