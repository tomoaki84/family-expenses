import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';

const LINE_ID_TOKEN_VERIFY_URL = 'https://api.line.me/oauth2/v2.1/verify';

export async function verifyLiffIdToken(
  idToken: string | null | undefined,
): Promise<string | null> {
  const channelId = process.env.LINE_CHANNEL_ID?.trim();
  const allowedUserIds = (process.env.ALLOWED_LINE_USER_IDS ?? '')
    .split(',')
    .map((userId) => userId.trim())
    .filter(Boolean);

  if (!idToken || !channelId || allowedUserIds.length === 0) {
    return null;
  }

  try {
    const response = await fetch(LINE_ID_TOKEN_VERIFY_URL, {
      method: 'POST',
      body: new URLSearchParams({ id_token: idToken, client_id: channelId }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return null;
    }

    const claims: unknown = await response.json();
    if (
      typeof claims !== 'object' || claims === null ||
      !('aud' in claims) || claims.aud !== channelId ||
      !('sub' in claims) || typeof claims.sub !== 'string' ||
      !allowedUserIds.includes(claims.sub)
    ) {
      return null;
    }

    return claims.sub;
  } catch {
    return null;
  }
}

export function readBearerToken(request: Request): string | undefined {
  return request.headers.get('authorization')?.match(/^Bearer +([^\s,]+)$/i)?.[1];
}

export function verifyRecipeAgentToken(token: string | null | undefined): boolean {
  const expectedToken = process.env.RECIPE_AGENT_TOKEN;
  if (!token || !expectedToken) {
    return false;
  }

  // 固定長のダイジェストにしてから比較する。
  const providedDigest = createHash('sha256').update(token, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expectedToken, 'utf8').digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}
