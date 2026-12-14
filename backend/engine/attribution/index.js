// Attribution engine. See README.md for the pipeline and the runbook. platform_settings.attribution_mode decides who runs:
// 'legacy' (default) the engine does nothing; 'shadow' it runs after legacy at every call site and only records; 'engine' is phase F.
module.exports = {
  ids: require('./ids'),
  terms: require('./terms'),
  ledger: require('./ledger'),
  identity: require('./identity'),
  signup: require('./signup'),
  session: require('./session'),
  attendance: require('./attendance'),
  sale: require('./sale'),
  action: require('./action'),
  fraud: require('./fraud'),
  compat: require('./compat'),
  read: require('./read'),
  explain: require('./explain'),
  shadow: require('./shadow'),
  backfill: require('./backfill'),
  reconcile: require('./reconcile'),
};
