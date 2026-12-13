export const PLATFORMS = ['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x', 'email', 'other'];
export const platformLabel = (p: string) =>
  ({ instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook', linkedin: 'LinkedIn', x: 'X', email: 'Email', other: 'Other', any: 'Any platform' })[p] ?? p;
