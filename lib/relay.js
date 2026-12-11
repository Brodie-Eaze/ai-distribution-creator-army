async function relay(env, key, payload, label, log) {
  if (!env[key]) { log(`${label}: ${key} not set`); return; }
  try {
    const response = await fetch(env[key], { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(5000), redirect: 'error' });
    if (!response.ok) log(`${label}: relay HTTP ${response.status}`);
  } catch { log(`${label}: relay failed`); }
}
module.exports = { relay };
