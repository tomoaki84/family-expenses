import { putRecipePhoto } from '../../../_photo';
import { withAgentRecipeDb } from '../../../_server';

export const runtime = 'nodejs';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withAgentRecipeDb(request, async (db) => putRecipePhoto(db, request, (await params).id, true));
}
