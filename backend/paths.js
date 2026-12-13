// Where the front end lives on disk. Browser URLs are flat (/base.css, /hub.css, /workflows/builder.js), so a request
// is looked up in each product's frontend folder in turn. File names are unique across them.
const path = require('node:path');
const repo = path.join(__dirname, '..');
const frontendRoots = ['shared/frontend', 'apps/creator-portal/frontend', 'apps/admin-portal/frontend', 'apps/landing'].map(d => path.join(repo, d));
// The Expo web build of the iPhone app, served under /app/.
const appWeb = path.join(repo, 'apps/landing/app-web');
// Startup-time lookup for asset cache hashes; request-time lookups stat each root asynchronously in server.js.
const frontendFile = rel => frontendRoots.map(dir => path.join(dir, rel)).find(file => require('node:fs').existsSync(file)) || path.join(frontendRoots[0], rel);
module.exports = { repo, frontendRoots, appWeb, frontendFile };
