// P2 stub. The Instagram Graph API returns insights only with the account owner's own OAuth grant.
module.exports = { id: 'instagram', label: 'Instagram official API', platforms: ['instagram'], kind: 'api', fields: [], status: 'needs_creator_oauth', async fetchViews() { return []; } };
