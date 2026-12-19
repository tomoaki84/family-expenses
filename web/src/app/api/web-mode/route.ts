import { isLocalWebMode } from '../../../lib/localWebMode';

export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ localWebMode: isLocalWebMode() }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
