// Accept post permalinks and platform short links. The API checks the campaign and account.
export function postLink(text: string): string | null {
  try {
    const url = new URL(text.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.)/, '');
    const path = url.pathname;
    let valid = false;
    switch (host) {
      case 'instagram.com': valid = /^\/(p|reels?|tv)\/[\w-]+/.test(path); break;
      case 'tiktok.com': valid = /^\/(?:@[\w.-]+\/video\/\d+|t\/[\w-]+)/.test(path); break;
      case 'x.com': case 'twitter.com': valid = /^\/(?:\w+|i\/web)\/status\/\d+/.test(path); break;
      case 'youtube.com': valid = /^\/(?:shorts|live)\/[\w-]+/.test(path) || (path === '/watch' && !!url.searchParams.get('v')); break;
      case 'linkedin.com': valid = /^\/(?:posts|feed\/update|pulse)\/[^/]+/.test(path); break;
      case 'facebook.com': valid = /\/(?:posts|videos|reel|share)\/[^/]+/.test(path) || !!url.searchParams.get('story_fbid') || (path.startsWith('/watch') && !!url.searchParams.get('v')); break;
      case 'youtu.be': case 'vm.tiktok.com': case 'vt.tiktok.com': case 'fb.watch': valid = /^\/[\w-]+\/?$/.test(path); break;
    }
    return valid ? url.href : null;
  } catch {
    return null;
  }
}
