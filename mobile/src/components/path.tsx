import type { Me, PathStep } from '../lib/types';

export const STEP_ROUTE: Record<string, string> = {
  agreement: '/onboarding/agreement',
  rules: '/onboarding/rules',
  notifications: '/onboarding/notifications',
  links: '/links',
  review: '/submit?for=review',
};

/** The one blue button on the new creator Home, per step. */
export const STEP_ACTION: Record<string, string> = {
  agreement: 'Open the agreement',
  rules: 'Start the rules check',
  notifications: 'Turn on notifications',
  links: 'Make my links',
  review: 'Send a post for review',
};

export function nextStep(me: Me): PathStep | undefined {
  return me.path.steps.find((s) => !s.done);
}
