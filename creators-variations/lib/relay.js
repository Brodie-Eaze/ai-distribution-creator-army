async function relay(env, key, payload, label, log) {
  if (!env[key]) { log(`${label}: ${key} not set`); return `${key} not set`; }
  try {
    const response = await fetch(env[key], { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(5000), redirect: 'error' });
    if (!response.ok) { log(`${label}: relay HTTP ${response.status}`); return `HTTP ${response.status}`; }
    return null;
  } catch { log(`${label}: relay failed`); return 'relay failed'; }
}
module.exports = { relay };
