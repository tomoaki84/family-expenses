import { changeRecipe } from '../../_server';

export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return changeRecipe(request, (await params).id, true);
}
