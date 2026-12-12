// P2 stub. TikTok's Display API returns view data only with the creator's own OAuth grant, and the Research API is for approved researchers.
module.exports = { id: 'tiktok', label: 'TikTok official API', platforms: ['tiktok'], kind: 'api', fields: [], status: 'needs_creator_oauth', async fetchViews() { return []; } };
