// Production fx for workflows.pass (the hooks other packets own, see the header of lib/workflows.js). Tests inject their own.
const { first } = require('./store');
const workshops = require('./workshops');

const safe = msg => Object.assign(new Error(msg), { safe: msg });
const PROFILE_CTX = 'contacts.profile_enc';

function defaultFx(system) {
  return {
    async notifyInApp(db, {creatorId,topic,key}) {
      const titles = {welcome:'Welcome to Creator Army',sale:'Commission earned',commission_reversed:'Commission updated',commission_available:'Commission available',payout_paid:'Payout marked paid',registration:'Workshop sign-up',attendance:'Workshop attended'};
      await db.query(`INSERT INTO mobile_notifications(creator_id,source,key,title,body,deep_link) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(creator_id,source) DO NOTHING`,
        [creatorId,key,topic,titles[topic],'Open the hub for details.',['welcome','attendance','registration'].includes(topic) ? 'creatorarmy://home' : 'creatorarmy://earnings']);
    },
    // Title, start, status and this contact's own join link (decrypted only to fill the message being queued).
    async workshop(db, { workshopId, contactId }) {
      if (!/^\d{1,18}$/.test(String(workshopId ?? ''))) return null;
      const w = await first(db, 'SELECT id,title,starts_at,status,timezone,replay_url,replay_expires_at FROM workshops WHERE id=$1', [workshopId]);
      if (!w) return null;
      const g = contactId ? await first(db, "SELECT join_url_enc FROM workshop_registrants WHERE workshop_id=$1 AND contact_id=$2 AND status='registered'", [w.id, contactId]) : null;
      return { title: w.title, starts_at: w.starts_at, status: w.status, join_url: g?.join_url_enc ? system.privacy.decrypt(g.join_url_enc, workshops.JOIN_CTX) : '',
        replay_url: workshops.replayFor(w) };
    },
    // Registers the contact for a set workshop or the next open one, through the same path as a sign up.
    async addToWorkshop(db, { contactId, workshop }) {
      const id = workshop === 'next_open' ? (await workshops.open(system))[0]?.id : workshop;
      if (!id) throw safe(await first(db, 'SELECT 1 AS x FROM workshops LIMIT 1') ? 'There is no open workshop' : 'Workshops are not set up yet');
      const c = await first(db, 'SELECT profile_enc,forgotten_at FROM contacts WHERE id=$1', [contactId]);
      if (!c || c.forgotten_at) throw safe('Contact was forgotten');
      // A retry after the sign up committed (the step rolled back later) must not sign up again or resend the link.
      if (await first(db, "SELECT 1 AS x FROM workshop_registrants WHERE workshop_id=$1 AND contact_id=$2 AND status IN ('pending','registered')", [id, contactId]))
        return { status: 'already' };
      const p = JSON.parse(system.privacy.decrypt(c.profile_enc, PROFILE_CTX));
      return workshops.register(system, { workshopId: Number(id), email: p.email, first_name: p.first_name, last_name: p.last_name, phone: p.phone });
    },
    // Cancels the contact's registration in the step's own transaction, so it commits or rolls back with the step.
    removeFromWorkshop: (db, args) => workshops.cancelRegistration(db, args)
  };
}

module.exports = { defaultFx };
