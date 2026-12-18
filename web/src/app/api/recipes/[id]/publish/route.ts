import { changeLiffRecipe } from '../../_server';

export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return changeLiffRecipe(request, (await params).id, true);
}
