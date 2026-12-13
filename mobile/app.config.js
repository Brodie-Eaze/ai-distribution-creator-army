// Google returns to the reversed iOS client ID. Expo registers it on the next native build/prebuild.
module.exports = ({ config }) => {
  if (process.env.CA_APP_WEB_BUILD === '1') config = { ...config, experiments: { ...config.experiments, baseUrl: '/app' } };
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (!clientId) return config;
  return { ...config, scheme: [config.scheme, clientId.split('.').reverse().join('.')] };
};
