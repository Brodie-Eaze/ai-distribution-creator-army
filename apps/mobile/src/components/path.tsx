// Where each setup step (GET /me path, the same eight steps as the portal) is done in the app. A step with no screen here is not offered as "Next step".
export const STEP_ROUTE: Record<string, string> = {
  agreement: '/onboarding/agreement',
  rules: '/onboarding/rules',
  links: '/links',
  payout: '/me/payout',
  social: '/me/accounts',
  app: '/onboarding/notifications',
};
