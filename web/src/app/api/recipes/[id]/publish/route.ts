import { changeDraft } from '../../_server';

export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return changeDraft(request, (await params).id, true);
}
