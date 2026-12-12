// Google returns to the reversed iOS client ID. Expo registers it on the next native build/prebuild.
module.exports = ({ config }) => {
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (!clientId) return config;
  return { ...config, scheme: [config.scheme, clientId.split('.').reverse().join('.')] };
};
