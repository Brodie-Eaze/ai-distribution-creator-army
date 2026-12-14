// Visitor to person links (R-14 to R-16). Only a verified visitor id creates a link; a click ref in a URL never does.
const ledger = require('./ledger');
const { VID } = require('./ids');

// Returns true when the link is new. first_seen_at is kept; last_seen_at moves forward.
async function link(ctx, { vid, contactId = null, creatorId = null, source, at, key, quality }) {
  if (!VID.test(vid || '')) return false;
  const target = contactId ? ['contact_id', contactId] : ['creator_id', creatorId];
  const r = await ctx.db.query(`INSERT INTO attr_identity_links(vid,${target[0]},source,first_seen_at,last_seen_at) VALUES($1,$2,$3,$4,$4)
    ON CONFLICT (vid,${target[0]}) WHERE ${target[0]} IS NOT NULL DO UPDATE SET last_seen_at=GREATEST(attr_identity_links.last_seen_at,EXCLUDED.last_seen_at)
    RETURNING (xmax = 0) AS inserted`, [vid, target[1], source, at]);
  if (!r.rows[0].inserted) return false;
  await ledger.append(ctx.db, { key: `${key}:identity`, kind: 'identity.linked', mode: ctx.mode, at, actor: ctx.actor, contactId, creatorId,
    data: { source, quality: quality || 'cookie' } });
  return true;
}
// Visitors linked to a person no later than t.
const linked = async (db, contactId, t) => (await db.query('SELECT vid FROM attr_identity_links WHERE contact_id=$1 AND first_seen_at<=$2', [contactId, t])).rows.map(r => r.vid);
module.exports = { link, linked };
