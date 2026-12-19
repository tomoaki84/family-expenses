import 'server-only';

export function isLocalWebMode() {
  return process.env.LOCAL_WEB_MODE === 'true' && process.env.VERCEL !== '1';
}
